import type {
  Action,
  Command,
  Id,
  Page,
  RequestByCommand,
  SafeError,
  Scope,
  Transaction,
  UInt,
} from '../client'
import type { MockWalletRecord } from './fixtures/wallets'
import {
  attachTransactionToOperation,
  getOperationScope,
  type MockOperationRecord,
} from './operations'
import { isCanonicalUInt } from './quotes'

export interface TransactionStoreContext {
  readonly transactions: Map<Id, Transaction>
  readonly operations: Map<Id, MockOperationRecord>
  enforceAutoLocks(): void
  nowUtc(): string
  emitRefresh(topic: 'operations'): void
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

export interface UpdateTransactionStatePatch {
  state?: Transaction['state']
  hash?: Id
  confirmations?: UInt
  replacementId?: Id
  revision?: UInt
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

export function normalizeTransaction(tx: Transaction): Transaction {
  return {
    transactionId: tx.transactionId,
    ...(tx.operationId !== undefined ? { operationId: tx.operationId } : {}),
    ...(tx.attributionId !== undefined ? { attributionId: tx.attributionId } : {}),
    scope: { walletId: tx.scope.walletId, chainId: tx.scope.chainId },
    role: tx.role,
    source: tx.source,
    value: structuredClone(tx.value),
    ...(tx.fee !== undefined ? { fee: structuredClone(tx.fee) } : {}),
    ...(tx.change !== undefined ? { change: structuredClone(tx.change) } : {}),
    state: tx.state,
    ...(tx.hash !== undefined ? { hash: tx.hash } : {}),
    ...(tx.confirmations !== undefined ? { confirmations: tx.confirmations } : {}),
    ...(tx.replacementId !== undefined ? { replacementId: tx.replacementId } : {}),
    ...(tx.updatedAt !== undefined ? { updatedAt: tx.updatedAt } : {}),
    revision: tx.revision,
  }
}

export function handleListTransactions(
  store: TransactionStoreContext,
  request: RequestByCommand<'list_transactions'>,
  callerId: string,
): { items: Transaction[]; nextCursor?: Id } | SafeError {
  store.enforceAutoLocks()
  const { scope, operationId, page } = request.args

  const access = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(access)) return access

  if (operationId !== undefined) {
    const parentOp = store.operations.get(operationId)
    if (parentOp) {
      const parentScope = getOperationScope(parentOp)
      if (parentScope.walletId !== scope.walletId || parentScope.chainId !== scope.chainId) {
        return { code: 'denied', message: 'refresh', retry: 'never' }
      }
    }
  }

  const matching: Transaction[] = []
  for (const tx of store.transactions.values()) {
    if (tx.scope.walletId !== scope.walletId || tx.scope.chainId !== scope.chainId) {
      continue
    }
    if (operationId !== undefined && tx.operationId !== operationId) {
      continue
    }
    matching.push(normalizeTransaction(tx))
  }

  return store.paginate(matching, page, {
    callerId,
    command: 'list_transactions',
    scopeKey: `${scope.walletId}:${scope.chainId}`,
    filterKey: operationId ?? '*',
    orderKey: 'tx-order',
  })
}

export function handleGetTransaction(
  store: TransactionStoreContext,
  request: RequestByCommand<'get_transaction'>,
  callerId: string,
): Transaction | SafeError {
  store.enforceAutoLocks()
  const tx = store.transactions.get(request.args.transactionId)
  if (!tx) {
    return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
  }

  const access = store.assertWalletAccess(callerId, tx.scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: tx.scope.chainId,
  })
  if (isSafeError(access)) return access

  return normalizeTransaction(tx)
}

const SCANNED_RECEIPT_STATE_RANK: Record<Transaction['state'], number> = {
  unknown: 0,
  pending: 1,
  included: 2,
  confirmed: 3,
  failed: 4,
  dropped: 4,
  replaced: 4,
  reversed: 5,
}

export function recordTransactionInStore(
  store: TransactionStoreContext,
  tx: Transaction,
  options?: { attachToOperation?: boolean; emitRefresh?: boolean },
): Transaction {
  const normalized = normalizeTransaction(tx)

  // Deduplicate scanned receive receipts by (scope, attributionId) or same transactionId
  // so duplicate or out-of-order scans never create multiple receipt rows or regress newer states.
  if (normalized.source === 'scanned' && normalized.role === 'receive') {
    let existing: Transaction | undefined
    if (normalized.attributionId !== undefined) {
      for (const candidate of store.transactions.values()) {
        if (
          candidate.source === 'scanned' &&
          candidate.role === 'receive' &&
          candidate.attributionId === normalized.attributionId &&
          candidate.scope.walletId === normalized.scope.walletId &&
          candidate.scope.chainId === normalized.scope.chainId
        ) {
          existing = candidate
          break
        }
      }
    } else {
      const byId = store.transactions.get(normalized.transactionId)
      if (
        byId &&
        byId.source === 'scanned' &&
        byId.role === 'receive' &&
        byId.scope.walletId === normalized.scope.walletId &&
        byId.scope.chainId === normalized.scope.chainId
      ) {
        existing = byId
      }
    }
    if (existing) {
      const existingRank = SCANNED_RECEIPT_STATE_RANK[existing.state]
      const nextRank = SCANNED_RECEIPT_STATE_RANK[normalized.state]
      const existingRev = isCanonicalUInt(existing.revision) ? BigInt(existing.revision) : 0n
      const nextRev = isCanonicalUInt(normalized.revision) ? BigInt(normalized.revision) : 0n
      const shouldAdvance =
        nextRank > existingRank ||
        (nextRank === existingRank && nextRev > existingRev)
      if (!shouldAdvance) {
        return normalizeTransaction(existing)
      }
      const merged: Transaction = normalizeTransaction({
        ...existing,
        state: normalized.state,
        ...(normalized.hash !== undefined ? { hash: normalized.hash } : {}),
        ...(normalized.confirmations !== undefined ? { confirmations: normalized.confirmations } : {}),
        ...(normalized.replacementId !== undefined ? { replacementId: normalized.replacementId } : {}),
        ...(normalized.updatedAt !== undefined ? { updatedAt: normalized.updatedAt } : {}),
        revision: (nextRev > existingRev ? nextRev : existingRev + 1n).toString(),
      })
      store.transactions.set(existing.transactionId, merged)
      if (options?.emitRefresh) {
        store.emitRefresh('operations')
      }
      return normalizeTransaction(merged)
    }
  }

  store.transactions.set(normalized.transactionId, normalized)

  if (options?.attachToOperation !== false && normalized.operationId !== undefined) {
    const parentOp = store.operations.get(normalized.operationId)
    if (parentOp) {
      const updatedOp = attachTransactionToOperation(
        parentOp,
        normalized.transactionId,
        store.nowUtc(),
      )
      store.operations.set(updatedOp.operationId, updatedOp)
    }
  }

  if (options?.emitRefresh) {
    store.emitRefresh('operations')
  }
  return normalizeTransaction(normalized)
}

export function updateTransactionStateInStore(
  store: TransactionStoreContext,
  transactionId: Id,
  patch: UpdateTransactionStatePatch,
  options?: { emitRefresh?: boolean },
): Transaction | undefined {
  const existing = store.transactions.get(transactionId)
  if (!existing) return undefined

  const currentRev = isCanonicalUInt(existing.revision) ? BigInt(existing.revision) : 0n
  const requestedRev =
    patch.revision !== undefined && isCanonicalUInt(patch.revision)
      ? BigInt(patch.revision)
      : undefined
  const nextRev =
    requestedRev !== undefined && requestedRev > currentRev ? requestedRev : currentRev + 1n

  const updated: Transaction = normalizeTransaction({
    ...existing,
    state: patch.state ?? existing.state,
    ...(patch.hash !== undefined ? { hash: patch.hash } : {}),
    ...(patch.confirmations !== undefined ? { confirmations: patch.confirmations } : {}),
    ...(patch.replacementId !== undefined ? { replacementId: patch.replacementId } : {}),
    ...(existing.updatedAt !== undefined ? { updatedAt: store.nowUtc() } : {}),
    revision: nextRev.toString(),
  })

  store.transactions.set(transactionId, updated)
  if (options?.emitRefresh) {
    store.emitRefresh('operations')
  }
  return normalizeTransaction(updated)
}

/**
 * Records a replacement transaction while preserving the original transaction intact
 * with `state: "replaced"`, linked via `replacementId`, and bumping its numeric revision.
 */
export function replaceTransactionInStore(
  store: TransactionStoreContext,
  originalTransactionId: Id,
  replacement: Omit<Transaction, 'operationId' | 'scope' | 'role'> & {
    operationId?: Id
    scope?: Scope
    role?: Transaction['role']
  },
  options?: { emitRefresh?: boolean },
): { original: Transaction; replacement: Transaction } | undefined {
  const original = store.transactions.get(originalTransactionId)
  if (!original) return undefined

  const updatedOriginal = updateTransactionStateInStore(
    store,
    originalTransactionId,
    {
      state: 'replaced',
      replacementId: replacement.transactionId,
    },
    { emitRefresh: false },
  )
  if (!updatedOriginal) return undefined

  const operationId = replacement.operationId ?? original.operationId
  const successor: Transaction = normalizeTransaction({
    transactionId: replacement.transactionId,
    ...(operationId !== undefined ? { operationId } : {}),
    scope: replacement.scope ?? original.scope,
    role: replacement.role ?? original.role,
    source: replacement.source ?? original.source,
    value: structuredClone(replacement.value ?? original.value),
    state: replacement.state,
    ...(replacement.hash !== undefined ? { hash: replacement.hash } : {}),
    ...(replacement.confirmations !== undefined
      ? { confirmations: replacement.confirmations }
      : {}),
    ...(replacement.replacementId !== undefined
      ? { replacementId: replacement.replacementId }
      : {}),
    revision: replacement.revision,
  })

  const recordedSuccessor = recordTransactionInStore(store, successor, {
    attachToOperation: true,
    emitRefresh: options?.emitRefresh ?? false,
  })

  return {
    original: updatedOriginal,
    replacement: recordedSuccessor,
  }
}

/**
 * Transitions a transaction to `state: "reversed"` at a strictly newer numeric revision,
 * superseding even prior `"confirmed"` state while preserving the original transaction record.
 */
export function reverseTransactionInStore(
  store: TransactionStoreContext,
  transactionId: Id,
  options?: { emitRefresh?: boolean },
): Transaction | undefined {
  return updateTransactionStateInStore(
    store,
    transactionId,
    { state: 'reversed' },
    options,
  )
}
