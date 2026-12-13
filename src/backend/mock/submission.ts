import type { Operation, RequestByCommand, SafeError, Transaction } from '../client'
import { checkExecution, notReady, privateRecord, type ExecutionStore } from './execution'
import { spenderAllowanceKey } from './fixtures/holdings'
import { toOperationSnapshot, updateOperationRecord, type MockOperationRecord } from './operations'
import { conflict, guardOperation, requireReview } from './quote-guards'
import { readOperation } from './recovery'
import { recordTransactionInStore } from './transactions'

function checkAdvancement(
  store: ExecutionStore, callerId: string, op: MockOperationRecord, action: 'authorize' | 'submit',
) {
  const error = guardOperation(store, op)
  if (error) return error
  if (!op.allowedNext.includes(action)) return conflict
  const { intent, approval } = op.quote
  if (action === 'authorize') {
    const directShield = intent.kind === 'shield' && !approval && op.state === 'created'
    if ((!directShield && op.state !== 'awaitingAuthorization') ||
        (op.authorization !== 'none' && op.authorization !== 'pending')) return conflict
  } else if (op.state !== 'ready' || op.authorization !== 'granted') return conflict

  if (approval) {
    if (intent.kind !== 'shield' || approval.accountId !== intent.accountId ||
        approval.assetId !== intent.assetId || approval.units !== intent.units ||
        approval.spender.chainId !== intent.scope.chainId || approval.spender.value !== intent.spender.value ||
        !op.transactionIds.some(id => {
          const tx = store.transactions.get(id)
          return tx?.role === 'approval' && tx.operationId === op.operationId &&
            tx.scope.chainId === intent.scope.chainId && tx.scope.walletId === intent.scope.walletId &&
            tx.state === 'confirmed'
        })) return notReady
  }
  const funds = checkExecution(store, callerId, intent, op.quote, op)
  if ('code' in funds && funds.code === 'changed') requireReview(store, op)
  return funds
}

export function handleAuthorizeOperation(
  store: ExecutionStore, request: RequestByCommand<'authorize_operation'>, callerId: string,
): Operation | SafeError {
  const op = readOperation(store, request.args.operationId, callerId, 'authorize')
  if ('code' in op) return op
  if (request.args.authorizationInteraction !== 'sample') {
    return { code: 'denied', message: 'checkInput', retry: 'never' }
  }
  const funds = checkAdvancement(store, callerId, op, 'authorize')
  if ('code' in funds) return funds
  const awaiting = op.state === 'created'
    ? updateOperationRecord(op, { state: 'awaitingAuthorization', authorization: 'pending' }, store.nowUtc())
    : op
  const ready = updateOperationRecord(awaiting, {
    state: 'ready', authorization: 'granted', clearProgress: true,
  }, store.nowUtc())
  store.operations.set(op.operationId, ready)
  store.emitRefresh('operations')
  return toOperationSnapshot(ready)
}

export function handleSubmitOperation(
  store: ExecutionStore, request: RequestByCommand<'submit_operation'>, callerId: string, channelId?: string,
): Operation | SafeError {
  const op = readOperation(store, request.args.operationId, callerId, 'submit')
  if ('code' in op) return op
  const funds = checkAdvancement(store, callerId, op, 'submit')
  if ('code' in funds) return funds
  const { intent, net } = op.quote
  const { scope } = intent
  const balances = privateRecord(store, scope)
  const row = balances?.assets.find(a => a.assetId === intent.assetId)
  if (intent.kind === 'shield' && (!row || !balances || balances.unavailable)) return notReady

  const outcome = store.takeSubmissionOutcome()
  const tx: Transaction = {
    transactionId: store.nextId('tx'), operationId: op.operationId,
    scope: structuredClone(scope), role: intent.kind === 'shield' ? 'deposit' : intent.kind,
    state: outcome === 'pending' ? 'pending' : 'unknown', revision: '1',
  }
  const submitting = updateOperationRecord(op, {
    state: 'submitting', broadcastAttempted: true, clearProgress: true,
  }, store.nowUtc())
  const submitted = updateOperationRecord(submitting, {
    state: outcome, transactionIds: [...op.transactionIds, tx.transactionId],
  }, store.nowUtc())

  // A pending deposit is unavailable for private spending. An unknown broadcast
  // carries no assumed deposit or finality. Private reservations survive both.
  if (outcome === 'pending' && funds.account) {
    const { account, token, allowance } = funds
    if (intent.kind === 'shield' && row && balances && token && allowance !== undefined) {
      const units = BigInt(intent.units)
      row.pendingDeposit = (BigInt(row.pendingDeposit) + BigInt(net.units)).toString()
      balances.revision += 1n
      token.balance.units = (BigInt(token.balance.units) - units).toString()
      token.allowancesBySpender ??= {}
      token.allowancesBySpender[spenderAllowanceKey(intent.spender)] = (BigInt(allowance) - units).toString()
    }
    account.gas.units = (BigInt(account.gas.units) - funds.gas).toString()
    account.revision += 1n
  }
  recordTransactionInStore(store, tx, { attachToOperation: false })
  store.operations.set(op.operationId, submitted)
  if (channelId) store.emitProgress(channelId, { stage: 'submitting', sequence: '1' })
  store.emitRefresh('operations')
  store.emitRefresh('balances')
  return toOperationSnapshot(submitted)
}
