import type {
  Action,
  Command,
  Id,
  Operation,
  Page,
  PendingRequest,
  RequestByCommand,
  ResultReference,
  SafeError,
  Scope,
} from '../client'
import { privateRecord, type ExecutionStore } from './execution'
import type { MockWalletRecord } from './fixtures/wallets'
import {
  invalidateOperationAuthorization,
  toOperationSnapshot,
  updateOperationRecord,
  type MockOperationRecord,
} from './operations'
import { readOperationRecord, type OperationAccessAction } from './operation-access'
import { releasePrivateReservationInStore } from './private-balances'
import { conflict, guardOperation, invalidateOutstandingEstimates, mayHaveBroadcast } from './quote-guards'
import { refreshApprovalStage } from './shield'

export interface MockPendingRequestRecord {
  callerId: string
  request: PendingRequest
  creationKey?: Id
  holdOperationId?: Id
}

export interface ResolvePendingRequestPatch {
  state: PendingRequest['state']
  nextAction?: PendingRequest['nextAction']
  resultRef?: ResultReference
  clearBlockedHolds?: boolean
}

export interface PendingRequestStoreContext {
  enforceAutoLocks(): void
  listAllPendingRequests(): readonly MockPendingRequestRecord[]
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

export function isPendingRequestActive(request: PendingRequest): boolean {
  return (
    request.state === 'pending' ||
    request.state === 'unresolved' ||
    request.state === 'interrupted'
  )
}

const PAYMENT_PENDING_COMMANDS = new Set<string>([
  'prepare_shield',
  'create_operation',
  'approve_operation_token',
  'start_proving',
  'authorize_operation',
  'submit_operation',
  'cancel_operation',
])

export function hasBlockingPendingRequest(
  records: Iterable<MockPendingRequestRecord>,
  callerId: string,
  scope: Scope,
  excludeCreationKey?: Id,
): boolean {
  for (const record of records) {
    if (record.callerId !== callerId || !isPendingRequestActive(record.request)) continue
    if (excludeCreationKey !== undefined && record.creationKey === excludeCreationKey) continue
    if (!PAYMENT_PENDING_COMMANDS.has(record.request.command)) continue
    const blocked = record.request.blockedScope
    if (blocked.kind === 'wallet' && blocked.walletId === scope.walletId) return true
    if (
      blocked.kind === 'network' &&
      blocked.scope.walletId === scope.walletId &&
      blocked.scope.chainId === scope.chainId
    ) {
      return true
    }
  }
  return false
}

function recordMatchesPendingContext(
  record: MockPendingRequestRecord,
  callerId: string,
  context: RequestByCommand<'list_pending_requests'>['args']['context'],
): boolean {
  if (record.callerId !== callerId) return false
  const blocked = record.request.blockedScope
  if (context.kind === 'onboarding') {
    return blocked.kind === 'onboarding'
  }
  if (blocked.kind === 'wallet') {
    return blocked.walletId === context.walletId
  }
  if (blocked.kind === 'network') {
    if (blocked.scope.walletId !== context.walletId) return false
    if (context.chainId !== undefined && blocked.scope.chainId !== context.chainId) return false
    return true
  }
  return false
}

export function handleListPendingRequests(
  store: PendingRequestStoreContext,
  request: RequestByCommand<'list_pending_requests'>,
  callerId: string,
): { items: PendingRequest[]; nextCursor?: Id } | SafeError {
  store.enforceAutoLocks()
  const { context, page } = request.args
  if (context.kind === 'wallet') {
    const access = store.assertWalletAccess(callerId, context.walletId, {
      requireUnlocked: true,
      requireAction: 'view',
      ...(context.chainId !== undefined ? { chainId: context.chainId } : {}),
    })
    if ('code' in access) return access
  }

  const allRecords = store.listAllPendingRequests()
  const scopeKey =
    context.kind === 'onboarding'
      ? `onboarding:${callerId}`
      : `wallet:${callerId}:${context.walletId}:${context.chainId ?? '*'}`

  if (context.recoveryRef !== undefined) {
    const found = allRecords.find(entry => entry.request.recoveryRef === context.recoveryRef)
    if (found) {
      if (!recordMatchesPendingContext(found, callerId, context)) {
        return { code: 'denied', message: 'refresh', retry: 'never' }
      }
      return store.paginate([structuredClone(found.request)], page, {
        callerId,
        command: 'list_pending_requests',
        scopeKey,
        filterKey: context.recoveryRef,
        orderKey: 'pending-request-order',
      })
    }
    return store.paginate([], page, {
      callerId,
      command: 'list_pending_requests',
      scopeKey,
      filterKey: context.recoveryRef,
      orderKey: 'pending-request-order',
    })
  }

  const matching: PendingRequest[] = []
  for (const entry of allRecords) {
    if (!isPendingRequestActive(entry.request)) continue
    if (!recordMatchesPendingContext(entry, callerId, context)) continue
    matching.push(structuredClone(entry.request))
  }

  return store.paginate(matching, page, {
    callerId,
    command: 'list_pending_requests',
    scopeKey,
    filterKey: '*',
    orderKey: 'pending-request-order',
  })
}

function areOperationStagesEqual(a: MockOperationRecord, b: MockOperationRecord): boolean {
  return a.state === b.state &&
    a.authorization.privateSpend === b.authorization.privateSpend &&
    a.authorization.publicSign === b.authorization.publicSign &&
    a.authorization.nextPurpose === b.authorization.nextPurpose &&
    a.authorization.interactionRef === b.authorization.interactionRef &&
    a.allowedNext.length === b.allowedNext.length &&
    a.allowedNext.every((action, index) => action === b.allowedNext[index])
}

function refreshRecord(store: ExecutionStore, op: MockOperationRecord): MockOperationRecord {
  const { scope } = op.quote.intent
  const payments = op.transactionIds.map(id => store.transactions.get(id))
    .filter(tx => tx && tx.operationId === op.operationId && tx.role !== 'approval' &&
      tx.scope.walletId === scope.walletId && tx.scope.chainId === scope.chainId)
  if (['completed', 'pending', 'uncertain', 'submitting'].includes(op.state) &&
      payments.some(tx => tx?.state === 'reversed')) {
    const reversed = updateOperationRecord(op, {
      state: 'reversed', broadcastAttempted: true, clearProgress: true,
    }, store.nowUtc())
    store.operations.set(op.operationId, reversed)
    store.emitRefresh('operations')
    store.emitRefresh('balances')
    return reversed
  }
  // Current terms, spender and expiry still gate every unbroadcast operation.
  const guard = guardOperation(store, op)
  const current = store.operations.get(op.operationId)!
  if (guard || current.state !== 'approving') return current
  // A Shield approval is its own effect. Its stage is re-derived from the recorded
  // approval transaction and the current refreshed allowance on every authoritative read.
  const staged = refreshApprovalStage(store, current)
  if (areOperationStagesEqual(staged, current)) return current
  store.operations.set(op.operationId, staged)
  store.emitRefresh('operations')
  return staged
}

export function refreshScope(store: ExecutionStore, scope: Scope, callerId: string): void {
  store.enforceAutoLocks()
  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    chainId: scope.chainId, requireUnlocked: true, requireAction: 'view',
  })
  if ('code' in wallet) return
  for (const op of store.operations.values()) {
    const target = op.quote.intent.scope
    if (target.walletId === scope.walletId && target.chainId === scope.chainId) refreshRecord(store, op)
  }
}

export function readOperation(
  store: ExecutionStore, operationId: string, callerId: string, action: OperationAccessAction,
): MockOperationRecord | SafeError {
  return readOperationRecord(store, operationId, callerId, action)
}

export function handleGetOperation(
  store: ExecutionStore, request: RequestByCommand<'get_operation'>, callerId: string,
): Operation | SafeError {
  const op = readOperation(store, request.args.operationId, callerId, 'view')
  if ('code' in op) return op
  return toOperationSnapshot(refreshRecord(store, op))
}

export function handleCancelOperation(
  store: ExecutionStore, request: RequestByCommand<'cancel_operation'>, callerId: string,
): Operation | SafeError {
  const op = readOperation(store, request.args.operationId, callerId, 'cancel')
  if ('code' in op) return op
  if (!op.allowedNext.includes('cancel') || mayHaveBroadcast(store, op) ||
      ['cancelled', 'cancelling', 'failed'].includes(op.state)) return conflict

  const { intent } = op.quote
  const balances = privateRecord(store, intent.scope)
  const held = balances?.reservations.filter(r => r.operationId === op.operationId &&
    r.walletId === intent.scope.walletId && r.chainId === intent.scope.chainId) ?? []
  const heldSums = new Map<string, bigint>()
  for (const res of held) {
    if (!balances?.assets.some(a => a.assetId === res.assetId)) return conflict
    heldSums.set(res.assetId, (heldSums.get(res.assetId) ?? 0n) + BigInt(res.units))
  }
  const opSums = new Map<string, bigint>()
  for (const value of op.reserved) {
    if (value.chainId !== intent.scope.chainId) return conflict
    opSums.set(value.assetId, (opSums.get(value.assetId) ?? 0n) + BigInt(value.units))
  }
  if (heldSums.size !== opSums.size) return conflict
  for (const [assetId, sum] of heldSums) {
    if (opSums.get(assetId) !== sum) return conflict
  }

  // The mock stops unbroadcast work synchronously inside the receipt's critical section.
  // No notification, clock advance or request for cancellation can release funds by itself.
  const stopping = updateOperationRecord(op, {
    state: 'cancelling',
    authorization: invalidateOperationAuthorization(op.quote),
    clearProgress: true,
  }, store.nowUtc())
  const stopped = updateOperationRecord(stopping, {
    state: 'cancelled',
    reserved: [],
    clearExpectedChange: true,
  }, store.nowUtc())
  store.operations.set(op.operationId, stopped)
  releasePrivateReservationInStore(store.privateStore, intent.scope, op.operationId)
  invalidateOutstandingEstimates(store, intent)
  store.pendingBalanceReads.set(op.operationId, new Set(
    intent.kind === 'shield' ? ['private', 'public'] : ['private'],
  ))
  store.emitRefresh('operations')
  store.emitRefresh('balances')
  return toOperationSnapshot(stopped)
}

export function acknowledgeBalanceRead(
  store: ExecutionStore, scope: Scope, kind: 'private' | 'public',
): void {
  for (const [id, pending] of store.pendingBalanceReads) {
    const target = store.operations.get(id)?.quote.intent.scope
    if (target?.walletId !== scope.walletId || target.chainId !== scope.chainId) continue
    pending.delete(kind)
    if (!pending.size) store.pendingBalanceReads.delete(id)
  }
}
