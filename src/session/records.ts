import type { Progress, UInt } from '../backend/client'

const UINT_PATTERN = /^(0|[1-9][0-9]*)$/

export function parseCanonicalUInt(value: UInt): bigint | null {
  if (typeof value !== 'string' || !UINT_PATTERN.test(value)) {
    return null
  }
  return BigInt(value)
}

export function compareRevisions(a: UInt, b: UInt): -1 | 0 | 1 {
  const left = parseCanonicalUInt(a)
  const right = parseCanonicalUInt(b)
  if (left === null || right === null) {
    throw new Error('Revision values must be canonical unsigned decimal integers.')
  }
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key]
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry)
      }
    }
    return sorted
  }
  return value
}

export function canonicalValueEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b))
}

export interface VersionedRecord<T> {
  readonly sessionGeneration: number
  readonly revision: UInt
  readonly value: T
  readonly needsRefetch: boolean
}

export type SnapshotMergeOutcome =
  | 'accepted'
  | 'duplicate'
  | 'stale'
  | 'staleGeneration'
  | 'conflictRefetch'
  | 'invalidRevision'

export interface SnapshotMergeResult<T> {
  readonly outcome: SnapshotMergeOutcome
  readonly record: VersionedRecord<T> | null
  readonly shouldRefetch: boolean
}

export function applyVersionedSnapshot<T>(
  current: VersionedRecord<T> | null,
  incoming: {
    sessionGeneration: number
    currentGeneration: number
    revision: UInt
    value: T
  },
): SnapshotMergeResult<T> {
  if (incoming.sessionGeneration !== incoming.currentGeneration) {
    return { outcome: 'staleGeneration', record: current, shouldRefetch: false }
  }

  if (parseCanonicalUInt(incoming.revision) === null) {
    return { outcome: 'invalidRevision', record: current, shouldRefetch: false }
  }

  if (!current || current.sessionGeneration !== incoming.currentGeneration) {
    return {
      outcome: 'accepted',
      record: {
        sessionGeneration: incoming.currentGeneration,
        revision: incoming.revision,
        value: structuredClone(incoming.value),
        needsRefetch: false,
      },
      shouldRefetch: false,
    }
  }

  const cmp = compareRevisions(incoming.revision, current.revision)
  if (cmp < 0) {
    return { outcome: 'stale', record: current, shouldRefetch: false }
  }

  if (cmp > 0) {
    return {
      outcome: 'accepted',
      record: {
        sessionGeneration: incoming.currentGeneration,
        revision: incoming.revision,
        value: structuredClone(incoming.value),
        needsRefetch: false,
      },
      shouldRefetch: false,
    }
  }

  // Equal numeric revision: ignore exact duplicate; request authoritative refetch on conflict.
  if (canonicalValueEqual(current.value, incoming.value)) {
    return { outcome: 'duplicate', record: current, shouldRefetch: false }
  }

  return {
    outcome: 'conflictRefetch',
    record: {
      ...current,
      needsRefetch: true,
    },
    shouldRefetch: true,
  }
}

export interface QueryGenerationTracker {
  begin(queryKey: string): number
  isCurrent(queryKey: string, token: number): boolean
  invalidate(queryKey?: string): void
  current(queryKey: string): number
}

export function createQueryGenerationTracker(): QueryGenerationTracker {
  const generations = new Map<string, number>()

  return {
    begin(queryKey) {
      const next = (generations.get(queryKey) ?? 0) + 1
      generations.set(queryKey, next)
      return next
    },
    isCurrent(queryKey, token) {
      return generations.get(queryKey) === token
    },
    invalidate(queryKey) {
      if (queryKey !== undefined) {
        generations.set(queryKey, (generations.get(queryKey) ?? 0) + 1)
        return
      }
      for (const [key, value] of generations.entries()) {
        generations.set(key, value + 1)
      }
    },
    current(queryKey) {
      return generations.get(queryKey) ?? 0
    },
  }
}

export interface ProgressDisplay {
  readonly stage: Progress['stage']
  readonly sequence: UInt
  readonly percent?: number
  readonly hasMeasuredPercent: boolean
}

export interface ProgressAcceptResult {
  readonly accepted: boolean
  readonly reason?: 'staleSequence' | 'invalidSequence' | 'invalidPercent'
  readonly display: ProgressDisplay | null
}

export interface ProgressChannelTracker {
  reset(): number
  accept(progress: Progress): ProgressAcceptResult
  latest(): ProgressDisplay | null
  channelEpoch(): number
}

export function createProgressChannelTracker(): ProgressChannelTracker {
  let epoch = 1
  let lastSequence: bigint | null = null
  let currentDisplay: ProgressDisplay | null = null

  return {
    reset() {
      epoch += 1
      lastSequence = null
      currentDisplay = null
      return epoch
    },
    accept(progress) {
      const seq = parseCanonicalUInt(progress.sequence)
      if (seq === null) {
        return { accepted: false, reason: 'invalidSequence', display: currentDisplay }
      }
      if (lastSequence !== null && seq <= lastSequence) {
        return { accepted: false, reason: 'staleSequence', display: currentDisplay }
      }
      if (progress.percent !== undefined) {
        if (
          typeof progress.percent !== 'number' ||
          !Number.isInteger(progress.percent) ||
          progress.percent < 0 ||
          progress.percent > 100
        ) {
          return { accepted: false, reason: 'invalidPercent', display: currentDisplay }
        }
      }

      lastSequence = seq
      currentDisplay =
        progress.percent !== undefined
          ? {
              stage: progress.stage,
              sequence: progress.sequence,
              percent: progress.percent,
              hasMeasuredPercent: true,
            }
          : {
              stage: progress.stage,
              sequence: progress.sequence,
              hasMeasuredPercent: false,
            }

      return { accepted: true, display: currentDisplay }
    },
    latest() {
      return currentDisplay
    },
    channelEpoch() {
      return epoch
    },
  }
}

export type ReturnRefreshOutcome =
  | 'refreshed'
  | 'blockedCompatibility'
  | 'blockedLockOrScope'
  | 'superseded'

export interface ReturnRefreshSteps {
  checkCompatibility(): Promise<boolean>
  checkLockAndScope(): Promise<boolean>
  refreshScopedRecords(): Promise<void>
}

export interface ObservationLifecycle {
  register(detach: () => void): () => void
  registerAsync(subscribe: Promise<() => void>): () => void
  detachAll(): void
  suspend(): void
  isSuspended(): boolean
  activeCount(): number
  resumeAndRefresh(steps: ReturnRefreshSteps): Promise<ReturnRefreshOutcome>
}

/**
 * Manages UI observation lifetimes (progress/refresh listeners) without ever
 * cancelling backend work on suspend, navigation, or unmount.
 */
export function createObservationLifecycle(): ObservationLifecycle {
  const activeDetachers = new Set<() => void>()
  let suspended = false
  let generation = 0
  let resumeEpoch = 0

  function safeDetach(fn: () => void): void {
    try {
      fn()
    } catch {
      // Never propagate observer disposal errors.
    }
  }

  function detachAll(): void {
    generation += 1
    const pending = [...activeDetachers]
    activeDetachers.clear()
    for (const detach of pending) {
      safeDetach(detach)
    }
  }

  return {
    register(detach) {
      if (suspended) {
        safeDetach(detach)
        return () => {}
      }
      activeDetachers.add(detach)
      let removed = false
      return () => {
        if (removed) return
        removed = true
        if (activeDetachers.delete(detach)) {
          safeDetach(detach)
        }
      }
    },

    registerAsync(subscribe) {
      const capturedGeneration = generation
      let disposed = false
      let registeredDetach: (() => void) | null = null

      void subscribe
        .then(detach => {
          if (disposed || suspended || capturedGeneration !== generation) {
            safeDetach(detach)
            return
          }
          registeredDetach = detach
          activeDetachers.add(detach)
        })
        .catch(() => {
          // Subscription setup failure leaves no active listener.
        })

      return () => {
        if (disposed) return
        disposed = true
        if (registeredDetach && activeDetachers.delete(registeredDetach)) {
          const fn = registeredDetach
          registeredDetach = null
          safeDetach(fn)
        }
      }
    },

    detachAll,

    suspend() {
      suspended = true
      detachAll()
    },

    isSuspended() {
      return suspended
    },

    activeCount() {
      return activeDetachers.size
    },

    async resumeAndRefresh(steps) {
      suspended = false
      resumeEpoch += 1
      const currentEpoch = resumeEpoch

      const compatible = await steps.checkCompatibility()
      if (currentEpoch !== resumeEpoch || suspended) {
        return 'superseded'
      }
      if (!compatible) {
        return 'blockedCompatibility'
      }

      const scopeReady = await steps.checkLockAndScope()
      if (currentEpoch !== resumeEpoch || suspended) {
        return 'superseded'
      }
      if (!scopeReady) {
        return 'blockedLockOrScope'
      }

      await steps.refreshScopedRecords()
      if (currentEpoch !== resumeEpoch || suspended) {
        return 'superseded'
      }
      return 'refreshed'
    },
  }
}
