import { useCallback, useEffect, useRef, useState } from 'react'
import type { BackendClient, Operation, Progress, Scope } from '../../backend/client'
import {
  canonicalValueEqual,
  compareRevisions,
  createObservationLifecycle,
  createProgressChannelTracker,
  type ObservationLifecycle,
} from '../../session/records'

export interface UseOperationProgressOptions {
  readonly client: BackendClient
  readonly operation: Operation | null
  readonly scope: Scope
  readonly generation: number
  readonly locked: boolean
  readonly lifecycle?: ObservationLifecycle
  readonly onOperationUpdated?: (operation: Operation) => void
}

export interface UseOperationProgressResult {
  readonly progress: Progress | null
  readonly dismissed: boolean
  readonly channelEpoch: number
  readonly handleProgress: (progress: Progress, expectedEpoch?: number) => boolean
  readonly resetChannel: () => number
  readonly observeChannel: (subscribe: () => (() => void) | Promise<() => void>) => () => void
  readonly dismiss: () => void
  readonly resume: () => Promise<Operation | null>
}

/**
 * Observes progress for a single operation within its current session generation.
 * - Orders sequence numbers strictly within the current channel only.
 * - Ignores stale, duplicate, invalid, or previous-channel notices.
 * - Disposes late async listener registrations on dismiss, lock, scope change, or unmount.
 * - Detaches observation without ever cancelling backend work, and re-reads via `get_operation` on return.
 */
export function useOperationProgress({
  client,
  operation,
  scope,
  generation,
  locked,
  lifecycle: externalLifecycle,
  onOperationUpdated,
}: UseOperationProgressOptions): UseOperationProgressResult {
  const internalLifecycleRef = useRef<ObservationLifecycle | null>(null)
  if (!internalLifecycleRef.current) {
    internalLifecycleRef.current = createObservationLifecycle()
  }
  const lifecycle = externalLifecycle ?? internalLifecycleRef.current

  const trackerRef = useRef(createProgressChannelTracker())
  const dismissedRef = useRef(false)
  const mountedRef = useRef(true)
  const activeContextRef = useRef({
    operationId: operation?.operationId ?? null,
    scope,
    generation,
    locked,
    lastRevision: operation?.revision ?? null,
  })
  const onUpdatedRef = useRef(onOperationUpdated)
  onUpdatedRef.current = onOperationUpdated

  const [dismissed, setDismissed] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(() =>
    !locked && operation?.progress ? structuredClone(operation.progress) : null,
  )
  const [channelEpoch, setChannelEpoch] = useState(() => trackerRef.current.channelEpoch())

  const operationId = operation?.operationId ?? null
  const operationRevision = operation?.revision ?? null
  const operationProgress = operation?.progress

  // Sync context and reset channel whenever operation identity, scope, generation, or lock changes.
  useEffect(() => {
    const prev = activeContextRef.current
    const identityChanged =
      prev.operationId !== operationId ||
      prev.scope.walletId !== scope.walletId ||
      prev.scope.chainId !== scope.chainId ||
      prev.generation !== generation ||
      prev.locked !== locked

    activeContextRef.current = {
      operationId,
      scope,
      generation,
      locked,
      lastRevision: identityChanged ? operationRevision : prev.lastRevision,
    }

    if (locked || operationId === null) {
      lifecycle.detachAll()
      const epoch = trackerRef.current.reset()
      dismissedRef.current = false
      setDismissed(false)
      setProgress(null)
      setChannelEpoch(epoch)
      return
    }

    if (identityChanged) {
      lifecycle.detachAll()
      const epoch = trackerRef.current.reset()
      dismissedRef.current = false
      setDismissed(false)
      setChannelEpoch(epoch)
      if (operationProgress) {
        trackerRef.current.accept(operationProgress)
        setProgress(structuredClone(operationProgress))
      } else {
        setProgress(null)
      }
      return
    }

    if (
      operationRevision !== null &&
      (prev.lastRevision === null || compareRevisions(operationRevision, prev.lastRevision) > 0)
    ) {
      activeContextRef.current.lastRevision = operationRevision
      if (operationProgress && !dismissedRef.current) {
        // Authoritative newer operation snapshot may come from a new backend channel/step.
        const accepted = trackerRef.current.accept(operationProgress)
        if (accepted.accepted && accepted.display) {
          setProgress(
            accepted.display.percent !== undefined
              ? {
                  stage: accepted.display.stage,
                  sequence: accepted.display.sequence,
                  percent: accepted.display.percent,
                }
              : {
                  stage: accepted.display.stage,
                  sequence: accepted.display.sequence,
                },
          )
        } else {
          setProgress(structuredClone(operationProgress))
        }
      } else if (!operationProgress) {
        setProgress(null)
      }
    }
  }, [
    operationId,
    operationRevision,
    operationProgress,
    scope.walletId,
    scope.chainId,
    generation,
    locked,
    lifecycle,
  ])

  // Detach all registered observers on unmount without cancelling backend work.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      lifecycle.detachAll()
    }
  }, [lifecycle])

  const resetChannel = useCallback(() => {
    const nextEpoch = trackerRef.current.reset()
    setChannelEpoch(nextEpoch)
    return nextEpoch
  }, [])

  const handleProgress = useCallback(
    (incoming: Progress, expectedEpoch?: number): boolean => {
      const ctx = activeContextRef.current
      if (!mountedRef.current || ctx.locked || ctx.operationId === null || dismissedRef.current) {
        return false
      }
      if (expectedEpoch !== undefined && expectedEpoch !== trackerRef.current.channelEpoch()) {
        return false
      }
      const outcome = trackerRef.current.accept(incoming)
      if (!outcome.accepted || !outcome.display) {
        return false
      }
      const next: Progress =
        outcome.display.percent !== undefined
          ? {
              stage: outcome.display.stage,
              sequence: outcome.display.sequence,
              percent: outcome.display.percent,
            }
          : {
              stage: outcome.display.stage,
              sequence: outcome.display.sequence,
            }
      setProgress(next)
      return true
    },
    [],
  )

  const observeChannel = useCallback(
    (subscribe: () => (() => void) | Promise<() => void>): (() => void) => {
      const ctx = activeContextRef.current
      if (!mountedRef.current || ctx.locked || ctx.operationId === null || dismissedRef.current) {
        // Still dispose immediately if a caller passes a subscription after exit/dismiss.
        try {
          const maybeUnsub = subscribe()
          if (typeof maybeUnsub === 'function') {
            maybeUnsub()
          } else {
            void maybeUnsub.then(unsub => unsub()).catch(() => {})
          }
        } catch {
          // Ignore disposal errors.
        }
        return () => {}
      }
      const result = subscribe()
      if (typeof result === 'function') {
        return lifecycle.register(result)
      }
      return lifecycle.registerAsync(result)
    },
    [lifecycle],
  )

  const dismiss = useCallback(() => {
    dismissedRef.current = true
    setDismissed(true)
    // Detach UI listeners only; never cancel backend work.
    lifecycle.detachAll()
  }, [lifecycle])

  const resume = useCallback(async (): Promise<Operation | null> => {
    const ctx = activeContextRef.current
    if (!mountedRef.current || ctx.locked || ctx.operationId === null) {
      return null
    }
    const capturedOperationId = ctx.operationId
    const capturedGeneration = ctx.generation
    const capturedScope = ctx.scope

    dismissedRef.current = false
    setDismissed(false)
    const nextEpoch = trackerRef.current.reset()
    setChannelEpoch(nextEpoch)

    const reply = await client.getOperation({ operationId: capturedOperationId })
    const latestCtx = activeContextRef.current
    if (
      !mountedRef.current ||
      !reply.ok ||
      latestCtx.locked ||
      latestCtx.generation !== capturedGeneration ||
      latestCtx.operationId !== capturedOperationId ||
      !canonicalValueEqual(reply.result.quote.intent.scope, capturedScope)
    ) {
      return null
    }

    const freshOp = reply.result
    if (
      latestCtx.lastRevision !== null &&
      compareRevisions(freshOp.revision, latestCtx.lastRevision) < 0
    ) {
      return null
    }

    activeContextRef.current.lastRevision = freshOp.revision
    if (freshOp.progress) {
      trackerRef.current.accept(freshOp.progress)
      setProgress(structuredClone(freshOp.progress))
    } else {
      setProgress(null)
    }
    onUpdatedRef.current?.(freshOp)
    return freshOp
  }, [client])

  return {
    progress,
    dismissed,
    channelEpoch,
    handleProgress,
    resetChannel,
    observeChannel,
    dismiss,
    resume,
  }
}
