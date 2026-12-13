import type {
  BackendClient,
  CommandArgs,
  CommandResult,
  Id,
  PendingRequest,
  ProgressCommand,
  ProgressObserver,
  ProgressWriteCallOptions,
  SafeError,
  Scope,
  Unsubscribe,
  WriteCallOptions,
  WriteCommand,
} from './client'
import { isProgressCommand, mapTransportError, nextRequestId } from './validation'

export function paymentConflictKey(scope: Scope): string {
  return JSON.stringify(['payments', scope.walletId, scope.chainId])
}

export function walletPaymentBlockKey(walletId: Id): string {
  return `payments-wallet:${walletId}`
}

export interface ServicePendingBlock {
  readonly recoveryRef: Id
  readonly command: WriteCommand
  readonly conflictKeys: readonly string[]
  readonly walletId?: Id
}

export type TrackedWriteStatus = 'inFlight' | 'unresolved'

export interface TrackedWrite {
  readonly idempotencyKey: Id
  readonly requestId: Id
  readonly command: WriteCommand
  readonly actionKey: string
  readonly conflictKeys: readonly string[]
  readonly status: TrackedWriteStatus
}

export interface CoordinatedWriteOptions {
  actionKey: string
  /** Keep the scope blocked while payment results and balances are reread. */
  holdForReconciliation?: boolean
  conflictKeys?: readonly string[]
  idempotencyKey?: Id
  requestId?: Id
  onProgress?: ProgressObserver
}

export type CoordinatedWriteResult<C extends WriteCommand> =
  | {
      readonly status: 'completed'
      readonly command: C
      readonly idempotencyKey: Id
      readonly requestId: Id
      readonly result: CommandResult<C>
    }
  | {
      readonly status: 'rejected'
      readonly command: C
      readonly idempotencyKey: Id
      readonly requestId: Id
      readonly error: SafeError
    }
  | {
      readonly status: 'unresolved'
      readonly command: C
      readonly idempotencyKey: Id
      readonly requestId: Id
      readonly error: SafeError
    }
  | {
      readonly status: 'suppressed'
      readonly command: C
      readonly reason: TrackedWriteStatus
      readonly idempotencyKey: Id
    }
  | {
      readonly status: 'blocked'
      readonly command: C
      readonly reason: 'conflictingWriteInFlight' | 'conflictingWriteUnresolved'
      readonly blockingKey: Id
      readonly blockingCommand: WriteCommand
    }
  | {
      readonly status: 'masked'
      readonly command: C
    }

export interface WriteCoordinator {
  generateIdempotencyKey(prefix?: string): Id
  execute<C extends WriteCommand>(
    command: C,
    args: CommandArgs<C>,
    options: CoordinatedWriteOptions,
  ): Promise<CoordinatedWriteResult<C>>
  markReconciled(idempotencyKey: Id): boolean
  syncServicePendingRequests(scopeKey: string, requests: readonly PendingRequest[]): void
  setDiscoveryHold(holdKey: string, blockedConflictKeys: readonly string[] | null): void
  maskOnLock(): void
  isActionPending(actionKey: string): boolean
  isBlocked(conflictKeys: readonly string[]): boolean
  listTrackedWrites(): readonly TrackedWrite[]
  subscribe(listener: () => void): Unsubscribe
}

let fallbackKeyCounter = 0

function createOpaqueKey(prefix = 'idem'): Id {
  fallbackKeyCounter += 1
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${fallbackKeyCounter}`
}

/**
 * Client-only in-memory write coordinator.
 * - Generates opaque idempotency keys and correlates request IDs in memory only.
 * - Suppresses duplicate clicks while a write is in flight or unresolved.
 * - Blocks conflicting actions until authoritative reconciliation completes.
 * - Masks and clears client state immediately on lock.
 * - Never performs automatic retries and never establishes authoritative outcomes.
 */
export function createWriteCoordinator(client: BackendClient): WriteCoordinator {
  const trackedByKey = new Map<Id, TrackedWrite>()
  const serviceBlocksByScope = new Map<string, readonly ServicePendingBlock[]>()
  const discoveryHolds = new Map<string, readonly string[]>()
  const listeners = new Set<() => void>()
  let lockEpoch = 0

  function notify(): void {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  function expandRequestedConflictKeys(conflictKeys: readonly string[]): Set<string> {
    const requested = new Set(conflictKeys)
    for (const key of conflictKeys) {
      if (key.startsWith('["payments","')) {
        try {
          const parsed = JSON.parse(key) as unknown
          if (Array.isArray(parsed) && parsed[0] === 'payments' && typeof parsed[1] === 'string') {
            requested.add(walletPaymentBlockKey(parsed[1]))
          }
        } catch {
          // Ignore malformed non-JSON conflict keys.
        }
      }
    }
    return requested
  }

  function findByAction(actionKey: string, explicitKey?: Id): TrackedWrite | undefined {
    if (explicitKey !== undefined) {
      const byKey = trackedByKey.get(explicitKey)
      if (byKey) return byKey
    }
    for (const entry of trackedByKey.values()) {
      if (entry.actionKey === actionKey) {
        return entry
      }
    }
    return undefined
  }

  function findConflict(
    conflictKeys: readonly string[],
  ): { status: TrackedWriteStatus; idempotencyKey: Id; command: WriteCommand } | undefined {
    if (conflictKeys.length === 0) return undefined
    const requested = expandRequestedConflictKeys(conflictKeys)
    for (const entry of trackedByKey.values()) {
      for (const key of entry.conflictKeys) {
        if (requested.has(key)) {
          return entry
        }
      }
    }
    for (const blocks of serviceBlocksByScope.values()) {
      for (const block of blocks) {
        for (const key of block.conflictKeys) {
          if (requested.has(key)) {
            return {
              status: 'unresolved',
              idempotencyKey: block.recoveryRef,
              command: block.command,
            }
          }
        }
      }
    }
    for (const [holdKey, heldKeys] of discoveryHolds.entries()) {
      for (const key of heldKeys) {
        if (requested.has(key)) {
          return {
            status: 'unresolved',
            idempotencyKey: holdKey,
            command: 'create_operation',
          }
        }
      }
    }
    return undefined
  }

  return {
    generateIdempotencyKey(prefix = 'idem') {
      return createOpaqueKey(prefix)
    },

    async execute<C extends WriteCommand>(
      command: C,
      args: CommandArgs<C>,
      options: CoordinatedWriteOptions,
    ): Promise<CoordinatedWriteResult<C>> {
      const duplicate = findByAction(options.actionKey, options.idempotencyKey)
      if (duplicate) {
        return {
          status: 'suppressed',
          command,
          reason: duplicate.status,
          idempotencyKey: duplicate.idempotencyKey,
        }
      }

      const conflictKeys =
        options.conflictKeys && options.conflictKeys.length > 0
          ? [...new Set(options.conflictKeys)]
          : [options.actionKey]

      const conflicting = findConflict(conflictKeys)
      if (conflicting) {
        return {
          status: 'blocked',
          command,
          reason:
            conflicting.status === 'inFlight'
              ? 'conflictingWriteInFlight'
              : 'conflictingWriteUnresolved',
          blockingKey: conflicting.idempotencyKey,
          blockingCommand: conflicting.command,
        }
      }

      const idempotencyKey = options.idempotencyKey ?? createOpaqueKey('idem')
      const requestId = options.requestId ?? nextRequestId('write')
      const capturedEpoch = lockEpoch

      const entry: TrackedWrite = {
        idempotencyKey,
        requestId,
        command,
        actionKey: options.actionKey,
        conflictKeys,
        status: 'inFlight',
      }
      trackedByKey.set(idempotencyKey, entry)
      notify()

      try {
        const writeOptions: WriteCallOptions | ProgressWriteCallOptions =
          isProgressCommand(command) && options.onProgress
            ? {
                idempotencyKey,
                requestId,
                onProgress: progress => {
                  if (capturedEpoch === lockEpoch) {
                    options.onProgress?.(progress)
                  }
                },
              }
            : { idempotencyKey, requestId }

        const response = await client.write(
          command,
          args,
          writeOptions as C extends ProgressCommand ? ProgressWriteCallOptions : WriteCallOptions,
        )

        if (capturedEpoch !== lockEpoch) {
          return { status: 'masked', command }
        }

        if (response.ok) {
          if (options.holdForReconciliation) {
            trackedByKey.set(idempotencyKey, { ...entry, status: 'unresolved' })
          } else {
            trackedByKey.delete(idempotencyKey)
          }
          notify()
          return {
            status: 'completed',
            command,
            idempotencyKey,
            requestId: response.requestId,
            result: response.result,
          }
        }

        if (response.error.code === 'unknownOutcome') {
          trackedByKey.set(idempotencyKey, { ...entry, status: 'unresolved' })
          notify()
          return {
            status: 'unresolved',
            command,
            idempotencyKey,
            requestId: response.requestId,
            error: response.error,
          }
        }

        trackedByKey.delete(idempotencyKey)
        notify()
        return {
          status: 'rejected',
          command,
          idempotencyKey,
          requestId: response.requestId,
          error: response.error,
        }
      } catch {
        if (capturedEpoch !== lockEpoch) {
          return { status: 'masked', command }
        }
        const safeError = mapTransportError(command, 'transport')
        trackedByKey.set(idempotencyKey, { ...entry, status: 'unresolved' })
        notify()
        return {
          status: 'unresolved',
          command,
          idempotencyKey,
          requestId,
          error: safeError,
        }
      }
    },

    markReconciled(idempotencyKey) {
      const removed = trackedByKey.delete(idempotencyKey)
      if (removed) {
        notify()
      }
      return removed
    },

    syncServicePendingRequests(scopeKey, requests) {
      const activeBlocks: ServicePendingBlock[] = []
      for (const req of requests) {
        if (
          req.state !== 'pending' &&
          req.state !== 'unresolved' &&
          req.state !== 'interrupted'
        ) {
          continue
        }
        const blocked = req.blockedScope
        const isPaymentCommand =
          req.command === 'prepare_shield' ||
          req.command === 'create_operation' ||
          req.command === 'approve_operation_token' ||
          req.command === 'start_proving' ||
          req.command === 'authorize_operation' ||
          req.command === 'submit_operation' ||
          req.command === 'cancel_operation'
        if (blocked.kind === 'network') {
          const networkConflict = isPaymentCommand
            ? paymentConflictKey(blocked.scope)
            : `${req.command}:${blocked.scope.walletId}:${blocked.scope.chainId}`
          activeBlocks.push({
            recoveryRef: req.recoveryRef,
            command: req.command,
            walletId: blocked.scope.walletId,
            conflictKeys: [networkConflict, `pending:${req.recoveryRef}`],
          })
        } else if (blocked.kind === 'wallet') {
          activeBlocks.push({
            recoveryRef: req.recoveryRef,
            command: req.command,
            walletId: blocked.walletId,
            conflictKeys: [
              `wallet:${blocked.walletId}`,
              ...(isPaymentCommand ? [walletPaymentBlockKey(blocked.walletId)] : []),
              `pending:${req.recoveryRef}`,
            ],
          })
        } else {
          activeBlocks.push({
            recoveryRef: req.recoveryRef,
            command: req.command,
            conflictKeys: ['onboarding', `pending:${req.recoveryRef}`],
          })
        }
      }
      if (activeBlocks.length === 0) {
        serviceBlocksByScope.delete(scopeKey)
      } else {
        serviceBlocksByScope.set(scopeKey, activeBlocks)
      }
      notify()
    },

    setDiscoveryHold(holdKey, blockedConflictKeys) {
      if (blockedConflictKeys === null || blockedConflictKeys.length === 0) {
        discoveryHolds.delete(holdKey)
      } else {
        discoveryHolds.set(holdKey, [...new Set(blockedConflictKeys)])
      }
      notify()
    },

    maskOnLock() {
      lockEpoch += 1
      trackedByKey.clear()
      serviceBlocksByScope.clear()
      discoveryHolds.clear()
      notify()
    },

    isActionPending(actionKey) {
      return findByAction(actionKey) !== undefined
    },

    isBlocked(conflictKeys) {
      return findConflict(conflictKeys) !== undefined
    },

    listTrackedWrites() {
      return [...trackedByKey.values()].map(entry => ({
        ...entry,
        conflictKeys: [...entry.conflictKeys],
      }))
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
