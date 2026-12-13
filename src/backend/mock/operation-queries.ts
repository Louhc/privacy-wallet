import type {
  Action,
  Command,
  CommandResult,
  Id,
  Operation,
  Page,
  RequestByCommand,
  SafeError,
} from '../client'
import type { MockWalletRecord } from './fixtures/wallets'
import {
  getOperationScope,
  toOperationSnapshot,
  type MockOperationRecord,
} from './operations'
import type { WriteReceiptStore } from './receipts'
import type { MockPendingRequestRecord } from './recovery'

export interface OperationQueryStoreContext {
  readonly operations: Map<string, MockOperationRecord>
  readonly receipts: WriteReceiptStore
  findPendingRequestByRef(recoveryRef: Id): MockPendingRequestRecord | undefined
  enforceAutoLocks(): void
  assertWalletAccess(
    callerId: string,
    walletId: string,
    options?: { requireUnlocked?: boolean; requireAction?: Action; chainId?: string },
  ): MockWalletRecord | SafeError
  paginate<T>(
    items: readonly T[],
    page: Page,
    binding: {
      callerId: string
      command: Command
      scopeKey: string
      filterKey: string
      orderKey: string
    },
  ): { items: T[]; nextCursor?: string } | SafeError
}

function isSafeError(value: unknown): value is SafeError {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    Object.keys(record).length === 3 &&
    typeof record['code'] === 'string' &&
    typeof record['message'] === 'string' &&
    typeof record['retry'] === 'string'
  )
}

function isOperationLike(value: unknown): value is Operation {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record['operationId'] === 'string' &&
    typeof record['state'] === 'string' &&
    record['quote'] !== null &&
    typeof record['quote'] === 'object'
  )
}

/**
 * Implements `list_operations` for both paged browse (`filters.kind === "browse"`)
 * and scoped creation-key lookup (`filters.kind === "creationKey"`).
 *
 * Lookup invariants:
 * - Requires `page.limit === 1` and omitted `page.cursor`.
 * - Matches `filters.kind` to result branch (`page` vs `found | unresolved | notAccepted`).
 * - Returns `found` with the latest authoritative operation snapshot when a non-unresolved
 *   success receipt exists for `(callerId, scope, creationKey)`.
 * - Returns `notAccepted` ONLY when an existing definitive failure receipt prevents late acceptance.
 * - Returns `unresolved` when the receipt is pending, marked unresolved, unknownOutcome, or absent
 *   (empty history or missing receipt can never establish failure).
 */
export function handleListOperations(
  store: OperationQueryStoreContext,
  request: RequestByCommand<'list_operations'>,
  callerId: string,
): CommandResult<'list_operations'> | SafeError {
  store.enforceAutoLocks()
  const { scope, filters, page } = request.args

  const access = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(access)) return access

  if (filters.kind === 'browse') {
    const matching: Operation[] = []
    for (const record of store.operations.values()) {
      const opScope = getOperationScope(record)
      if (opScope.walletId !== scope.walletId || opScope.chainId !== scope.chainId) {
        continue
      }
      if (filters.state !== undefined && record.state !== filters.state) {
        continue
      }
      matching.push(toOperationSnapshot(record))
    }

    const paged = store.paginate(matching, page, {
      callerId,
      command: 'list_operations',
      scopeKey: `${scope.walletId}:${scope.chainId}`,
      filterKey: `browse:${filters.state ?? '*'}`,
      orderKey: 'op-order',
    })
    if (isSafeError(paged)) return paged

    return {
      kind: 'page',
      page: paged,
    }
  }

  // filters.kind === 'creationKey' | 'recoveryRef'
  if (page.limit !== 1 || page.cursor !== undefined) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  if (filters.kind === 'recoveryRef') {
    const record = store.findPendingRequestByRef(filters.recoveryRef)
    if (!record) {
      return { kind: 'unresolved' }
    }
    if (record.callerId !== callerId) {
      return { code: 'denied', message: 'refresh', retry: 'never' }
    }
    const blocked = record.request.blockedScope
    if (blocked.kind === 'onboarding') {
      return { code: 'denied', message: 'refresh', retry: 'never' }
    }
    if (blocked.kind === 'wallet' && blocked.walletId !== scope.walletId) {
      return { code: 'denied', message: 'refresh', retry: 'never' }
    }
    if (
      blocked.kind === 'network' &&
      (blocked.scope.walletId !== scope.walletId || blocked.scope.chainId !== scope.chainId)
    ) {
      return { code: 'denied', message: 'refresh', retry: 'never' }
    }

    if (record.request.state === 'notAccepted') {
      return { kind: 'notAccepted' }
    }

    if (record.request.state === 'resolved' && record.request.resultRef?.kind === 'operation') {
      const ref = record.request.resultRef
      if (ref.scope.walletId !== scope.walletId || ref.scope.chainId !== scope.chainId) {
        return { code: 'denied', message: 'refresh', retry: 'never' }
      }
      const latest = store.operations.get(ref.operationId)
      if (latest) {
        const latestScope = getOperationScope(latest)
        if (latestScope.walletId !== scope.walletId || latestScope.chainId !== scope.chainId) {
          return { code: 'denied', message: 'refresh', retry: 'never' }
        }
        return { kind: 'found', operation: toOperationSnapshot(latest) }
      }
      return { kind: 'unresolved' }
    }

    if (record.creationKey !== undefined) {
      const receipt = store.receipts.findByCreationKey(callerId, scope, record.creationKey)
      if (!receipt || receipt.unresolved || receipt.outcome.kind === 'pending') {
        return { kind: 'unresolved' }
      }
      if (receipt.outcome.kind === 'failure') {
        return receipt.outcome.error.code === 'unknownOutcome'
          ? { kind: 'unresolved' }
          : { kind: 'notAccepted' }
      }
      if (receipt.outcome.kind === 'success' && isOperationLike(receipt.outcome.result)) {
        const receiptOp = receipt.outcome.result
        const storedLatest = store.operations.get(receiptOp.operationId)
        if (storedLatest) {
          const latestScope = getOperationScope(storedLatest)
          if (latestScope.walletId !== scope.walletId || latestScope.chainId !== scope.chainId) {
            return { code: 'denied', message: 'refresh', retry: 'never' }
          }
          return { kind: 'found', operation: toOperationSnapshot(storedLatest) }
        }
        const receiptScope = getOperationScope(receiptOp)
        if (receiptScope.walletId !== scope.walletId || receiptScope.chainId !== scope.chainId) {
          return { code: 'denied', message: 'refresh', retry: 'never' }
        }
        return { kind: 'found', operation: structuredClone(receiptOp) }
      }
    }

    return { kind: 'unresolved' }
  }

  const receipt = store.receipts.findByCreationKey(callerId, scope, filters.key)
  if (!receipt) {
    return { kind: 'unresolved' }
  }

  if (receipt.unresolved || receipt.outcome.kind === 'pending') {
    return { kind: 'unresolved' }
  }

  if (receipt.outcome.kind === 'failure') {
    if (receipt.outcome.error.code === 'unknownOutcome') {
      return { kind: 'unresolved' }
    }
    return { kind: 'notAccepted' }
  }

  if (receipt.outcome.kind === 'success' && isOperationLike(receipt.outcome.result)) {
    const receiptOp = receipt.outcome.result
    const latest = store.operations.get(receiptOp.operationId)
    if (latest) {
      const latestScope = getOperationScope(latest)
      if (latestScope.walletId !== scope.walletId || latestScope.chainId !== scope.chainId) {
        return { kind: 'unresolved' }
      }
      return { kind: 'found', operation: toOperationSnapshot(latest) }
    }

    const receiptScope = getOperationScope(receiptOp)
    if (receiptScope.walletId !== scope.walletId || receiptScope.chainId !== scope.chainId) {
      return { kind: 'unresolved' }
    }
    return { kind: 'found', operation: structuredClone(receiptOp) }
  }

  return { kind: 'unresolved' }
}
