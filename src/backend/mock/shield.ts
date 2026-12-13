import type {
  Approval,
  Operation,
  RequestByCommand,
  SafeError,
  ShieldPreparation,
  Transaction,
} from '../client'
import { checkExecution, type ExecutionStore } from './execution'
import {
  toOperationSnapshot,
  updateOperationRecord,
  type MockOperationRecord,
} from './operations'
import { readOperationRecord } from './operation-access'
import {
  assertLinkedPublicAccount,
  currentAllowance,
  publicBalancesKey,
} from './public-balances'
import { changed, conflict, guardOperation, requireReview } from './quote-guards'
import { isCanonicalUInt } from './quotes'
import { recordTransactionInStore } from './transactions'

export type ApprovalOutcome = 'pending' | 'declined' | 'uncertain'

const declined: SafeError = { code: 'declined', message: 'review', retry: 'newReview' }

/**
 * `prepare_shield` — explicit account preparation required before quoting Shield
 * when `Account.shieldPreparation === "required"`.
 *
 * - Enforces `capabilities.shieldPreparation`, `prepareShield` action/permission,
 *   and strict mode matching (`protected` vs `sample`).
 * - Never exposes a Shield secret, approves a token spend, or creates an operation.
 * - Refusal (`declined`) or interruption (`pending`/`interrupted`) keeps `shieldPreparation`
 *   in `"required"` so Shield quoting stays blocked until preparation succeeds.
 */
export function handlePrepareShield(
  store: ExecutionStore,
  request: RequestByCommand<'prepare_shield'>,
  callerId: string,
): ShieldPreparation | SafeError {
  store.enforceAutoLocks()
  const caps = store.readiness.getCapabilities()
  if (!caps.shieldPreparation) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }

  const { scope, accountId, interaction } = request.args
  if (interaction.purpose !== 'shieldPreparation') {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  const mode = caps.interactions
  if (
    (interaction.kind === 'protected' && (mode !== 'protected' || caps.publicSigning !== 'protected')) ||
    (interaction.kind === 'sample' && (mode !== 'simulated' || caps.publicSigning !== 'simulated'))
  ) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }

  const network = store.networks.get(scope.chainId)
  if (!network) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  if (!network.status.available) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const linked = assertLinkedPublicAccount(store.publicStore, callerId, scope, accountId, {
    requireAction: 'prepareShield',
    requireSigner: true,
  })
  if ('code' in linked) return linked

  const wallet = store.wallets.get(scope.walletId)
  if (!wallet) {
    return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
  }

  const outcome = store.takeShieldPreparationOutcome()
  const interactionRef =
    outcome.interactionRef ??
    (interaction.kind === 'protected' ? interaction.interactionRef : undefined)

  if (outcome.status === 'declined') {
    return {
      scope: structuredClone(scope),
      accountId,
      purpose: 'shieldPreparation',
      status: 'declined',
      ...(interactionRef !== undefined ? { interactionRef } : {}),
      revision: wallet.revision.toString(),
    }
  }

  if (outcome.status === 'pending' || outcome.status === 'interrupted') {
    return {
      scope: structuredClone(scope),
      accountId,
      purpose: 'shieldPreparation',
      status: outcome.status,
      interactionRef: interactionRef ?? `iref-shield-prep-${wallet.revision.toString()}`,
      revision: wallet.revision.toString(),
    }
  }

  linked.shieldPreparation = 'ready'
  wallet.revision += 1n
  store.emitRefresh('wallet')
  return {
    scope: structuredClone(scope),
    accountId,
    purpose: 'shieldPreparation',
    status: 'ready',
    ...(interactionRef !== undefined ? { interactionRef } : {}),
    revision: wallet.revision.toString(),
  }
}

/** Consent must repeat the reviewed account, spender, asset and exact amount. */
function matchesReviewedApproval(reviewed: Approval, consent: Approval): boolean {
  return (
    reviewed.accountId === consent.accountId &&
    reviewed.assetId === consent.assetId &&
    reviewed.units === consent.units &&
    reviewed.spender.kind === consent.spender.kind &&
    reviewed.spender.chainId === consent.spender.chainId &&
    reviewed.spender.value === consent.spender.value
  )
}

export function approvalTransactionOf(store: ExecutionStore, op: MockOperationRecord) {
  for (const id of op.transactionIds) {
    const tx = store.transactions.get(id)
    if (
      tx?.role === 'approval' &&
      tx.operationId === op.operationId &&
      tx.scope.walletId === op.quote.intent.scope.walletId &&
      tx.scope.chainId === op.quote.intent.scope.chainId
    ) {
      return tx
    }
  }
  return undefined
}

/** True only for a `confirmed` approval. Inclusion, pending and unknown never count. */
export function hasConfirmedApproval(store: ExecutionStore, op: MockOperationRecord): boolean {
  return approvalTransactionOf(store, op)?.state === 'confirmed'
}

/**
 * Re-reads the spender-specific allowance for the reviewed account, asset and chain.
 * Returns `null` when the current service configuration no longer matches the review.
 */
export function refreshedAllowance(store: ExecutionStore, op: MockOperationRecord): string | null {
  const { intent } = op.quote
  if (intent.kind !== 'shield') return null
  const network = store.networks.get(intent.scope.chainId)
  const status = network?.status
  if (!status?.available) return null
  const spender = status.shieldSpender
  if (
    spender?.kind !== 'public' ||
    spender.chainId !== intent.scope.chainId ||
    spender.value !== intent.spender.value
  ) {
    return null
  }
  const record = store.publicStore.publicBalances.get(
    publicBalancesKey(intent.scope.walletId, intent.scope.chainId, intent.accountId),
  )
  if (!record || record.unavailable) return null
  const token = record.tokens.find(
    entry =>
      entry.balance.assetId === intent.assetId && entry.balance.chainId === intent.scope.chainId,
  )
  if (!token) return null
  const allowance = currentAllowance(token, spender)
  return isCanonicalUInt(allowance) ? allowance : null
}

/**
 * Derives the authoritative Shield stage from the recorded approval transaction and the
 * current refreshed allowance. A deposit is never enabled before a confirmed approval
 * and a sufficient allowance for the same account, asset and spender.
 */
export function refreshApprovalStage(
  store: ExecutionStore,
  op: MockOperationRecord,
): MockOperationRecord {
  const { intent, approval } = op.quote
  if (intent.kind !== 'shield' || !approval || op.state !== 'approving') return op
  const tx = approvalTransactionOf(store, op)
  if (!tx) return op

  if (tx.state === 'unknown') {
    // An unconfirmed broadcast possibility blocks every other action until reconciliation.
    return updateOperationRecord(op, {
      state: 'approving',
      allowedNext: ['refresh'],
      clearProgress: true,
    }, store.nowUtc())
  }

  if (tx.state === 'failed' || tx.state === 'dropped' || tx.state === 'reversed') {
    return updateOperationRecord(op, {
      state: 'failed',
      authorization: { privateSpend: 'notRequired', publicSign: 'invalidated' },
      clearProgress: true,
    }, store.nowUtc())
  }

  if (tx.state !== 'confirmed') {
    return updateOperationRecord(op, {
      state: 'approving',
      allowedNext: ['cancel', 'refresh'],
      clearProgress: true,
    }, store.nowUtc())
  }

  const current = refreshedAllowance(store, op)
  if (current === null || BigInt(current) < BigInt(intent.units)) {
    // A confirmed approval without a sufficient refreshed allowance still blocks the deposit.
    return updateOperationRecord(op, {
      state: 'approving',
      allowedNext: ['cancel', 'refresh'],
      clearProgress: true,
    }, store.nowUtc())
  }

  return updateOperationRecord(op, {
    state: 'awaitingAuthorization',
    allowedNext: ['authorize', 'cancel', 'refresh'],
    authorization: {
      privateSpend: 'notRequired',
      publicSign: 'pending',
      nextPurpose: 'publicSign',
    },
    clearProgress: true,
  }, store.nowUtc())
}

/**
 * Applies one authoritative approval settlement to a prepared Shield operation.
 * Only `confirmed` applies the service-owned allowance effect for the reviewed spender;
 * an unknown outcome never applies an allowance and never enables a deposit.
 */
export function settleApprovalInStore(
  store: ExecutionStore,
  operationId: string,
  state: Extract<Transaction['state'], 'included' | 'confirmed' | 'failed' | 'dropped'>,
  options?: { allowanceUnits?: string },
): boolean {
  const op = store.operations.get(operationId)
  if (!op) return false
  const { intent, approval } = op.quote
  if (intent.kind !== 'shield' || !approval) return false
  const tx = approvalTransactionOf(store, op)
  if (!tx) return false

  if (state === 'confirmed') {
    const units = options?.allowanceUnits ?? approval.units
    if (!isCanonicalUInt(units)) return false
    const record = store.publicStore.publicBalances.get(
      publicBalancesKey(intent.scope.walletId, intent.scope.chainId, intent.accountId),
    )
    const token = record?.tokens.find(
      entry =>
        entry.balance.assetId === intent.assetId && entry.balance.chainId === intent.scope.chainId,
    )
    if (!record || record.unavailable || !token) return false
    token.allowancesBySpender ??= {}
    token.allowancesBySpender[`${intent.spender.chainId}:${intent.spender.value}`] = units
    record.revision += 1n
    store.emitRefresh('balances')
  }

  store.transactions.set(tx.transactionId, {
    ...tx,
    state,
    revision: (BigInt(tx.revision) + 1n).toString(),
  })
  store.operations.set(operationId, refreshApprovalStage(store, op))
  store.emitRefresh('operations')
  return true
}

/**
 * `approve_operation_token` — the separate authorization effect of a Shield operation.
 *
 * - Requires the operation to offer `approve` and to carry reviewed approval terms.
 * - Requires explicit consent identical to the reviewed account, spender, asset and amount.
 * - Rechecks the current service spender, the exact amount and the quote expiry.
 * - Refuses an approval that the current refreshed allowance no longer requires.
 * - Records one distinct approval transaction and never creates a deposit, never touches
 *   private balances and never spends an allowance.
 * - A declined request records no transaction. An uncertain request records an `unknown`
 *   approval transaction that blocks every conflicting write until reconciliation.
 */
export function handleApproveOperationToken(
  store: ExecutionStore,
  request: RequestByCommand<'approve_operation_token'>,
  callerId: string,
): Operation | SafeError {
  const op = readOperationRecord(store, request.args.operationId, callerId, 'approve')
  if ('code' in op) return op

  const { intent, approval } = op.quote
  if (intent.kind !== 'shield' || !approval) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  const { approvalConsent } = request.args
  if (!isCanonicalUInt(approvalConsent.units) || approvalConsent.units === '0') {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  // Current service terms, spender and quote expiry are rechecked before any effect.
  const guard = guardOperation(store, op)
  if (guard) return guard

  // One approval per operation. A recorded approval is never duplicated.
  if (approvalTransactionOf(store, op) || op.state !== 'approvalRequired' ||
      !op.allowedNext.includes('approve')) {
    return conflict
  }

  if (!matchesReviewedApproval(approval, approvalConsent)) {
    // Consent that differs from the reviewed terms never records an effect. The stored
    // record is kept so the operation can be cancelled or the same consent replayed.
    return changed
  }

  // Current funds, gas, account, signer, spender and permission are rechecked. The
  // approval is required precisely because the allowance is short, so this path validates
  // the reviewed intent rather than treating the operation as already funded.
  const funds = checkExecution(store, callerId, intent, op.quote)
  if ('code' in funds) {
    if (funds.code === 'changed') requireReview(store, op)
    return funds
  }

  // An approval the current refreshed allowance no longer requires is refused.
  const current = refreshedAllowance(store, op)
  if (current === null || BigInt(current) >= BigInt(intent.units)) {
    requireReview(store, op)
    return changed
  }

  const outcome = store.takeApprovalOutcome()
  if (outcome === 'declined') {
    const refused = updateOperationRecord(op, {
      state: 'approvalRequired',
      allowedNext: ['cancel', 'refresh'],
      authorization: { privateSpend: 'notRequired', publicSign: 'declined' },
      clearProgress: true,
    }, store.nowUtc())
    store.operations.set(op.operationId, refused)
    store.emitRefresh('operations')
    return declined
  }

  const tx: Transaction = {
    transactionId: store.nextId('tx'),
    operationId: op.operationId,
    scope: { walletId: intent.scope.walletId, chainId: intent.scope.chainId },
    role: 'approval',
    source: 'local',
    value: {
      chainId: intent.scope.chainId,
      assetId: approval.assetId,
      units: approval.units,
    },
    state: outcome === 'pending' ? 'pending' : 'unknown',
    revision: '1',
  }

  const accepting = updateOperationRecord(op, {
    state: 'approving',
    allowedNext: outcome === 'uncertain' ? ['refresh'] : ['cancel', 'refresh'],
    authorization: { privateSpend: 'notRequired', publicSign: 'none' },
    clearProgress: true,
  }, store.nowUtc())
  recordTransactionInStore(store, tx, { attachToOperation: false })
  const approving = updateOperationRecord(accepting, {
    transactionIds: [...accepting.transactionIds, tx.transactionId],
  }, store.nowUtc())
  store.operations.set(op.operationId, approving)
  store.emitRefresh('operations')
  return toOperationSnapshot(approving)
}
