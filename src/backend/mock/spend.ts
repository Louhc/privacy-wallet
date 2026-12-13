import type {
  Id,
  Operation,
  Progress,
  RequestByCommand,
  SafeError,
  Scope,
  Transaction,
} from '../client'
import { checkExecution, type ExecutionStore } from './execution'
import {
  invalidateOperationAuthorization,
  toOperationSnapshot,
  updateOperationRecord,
  type MockOperationRecord,
  type OperationAuthorization,
} from './operations'
import { readOperationRecord } from './operation-access'
import {
  consumePrivateSpendReservationInStore,
  promoteChangeToEligibleInStore,
  releasePrivateReservationInStore,
  reserveWholePrivateInputsInStore,
  reversePrivateSpendSettlementInStore,
} from './private-balances'
import { conflict, guardOperation, mayHaveBroadcast, requireReview } from './quote-guards'
import { aggregateDebitsBySource } from './quotes'

const invalid: SafeError = { code: 'invalid', message: 'checkInput', retry: 'never' }
const spendAuthRequired: SafeError = { code: 'denied', message: 'review', retry: 'never' }

export type PrivateSpendSettlementState = Extract<
  Transaction['state'],
  'included' | 'confirmed' | 'reversed' | 'failed'
>

export interface SettlePrivateSpendOptions {
  changeEligible?: boolean
  changeBucket?: 'incoming' | 'ineligible'
}

/**
 * `start_proving` — private spending transition for Transfer and Unshield.
 *
 * - Requires granted `privateSpend` authorization before proof generation begins.
 * - Rechecks permissions, capabilities, quote expiry, deployment, method, fee terms,
 *   destination/scope, sync, PPOI eligibility, and all common + quote-specific resources.
 * - Atomically reserves complete invented eligible inputs across all private debit assets
 *   (payment asset plus any separate broadcaster fee asset) without leaking internal note IDs.
 * - Never performs real proving; transitions the operation to `proving` with whole-input holds
 *   and expected change kept unavailable until the service reports it eligible.
 */
export function handleStartProving(
  store: ExecutionStore,
  request: RequestByCommand<'start_proving'>,
  callerId: string,
  channelId?: string,
): Operation | SafeError {
  const op = readOperationRecord(store, request.args.operationId, callerId, 'prove')
  if ('code' in op) return op

  const { intent } = op.quote
  if (intent.kind === 'shield') return invalid

  const guard = guardOperation(store, op)
  if (guard) return guard

  // Spending authorization MUST precede private proof generation (FR-022).
  if (op.authorization.privateSpend !== 'granted') {
    return spendAuthRequired
  }

  if (op.state !== 'created' || !op.allowedNext.includes('prove') || op.reserved.length > 0) {
    return conflict
  }

  const funds = checkExecution(store, callerId, intent, op.quote, undefined, {
    requireQuoteResources: true,
  })
  if ('code' in funds) {
    if (funds.code === 'changed') requireReview(store, op)
    return funds
  }

  const privateDebits = aggregateDebitsBySource(op.quote)
    .filter(debit => debit.source.kind === 'privateBalance')
    .map(debit => ({
      assetId: debit.assetId,
      units: debit.units,
      maxUnits: debit.maxUnits,
    }))

  const held = reserveWholePrivateInputsInStore(
    store.privateStore,
    intent.scope,
    op.operationId,
    privateDebits,
  )
  if ('code' in held) return held

  const configuredSteps = store.getProvingProgressSteps(op.operationId)
  const initialProgress: Progress =
    configuredSteps && configuredSteps.length > 0
      ? structuredClone(configuredSteps[configuredSteps.length - 1]!)
      : { stage: 'proving', sequence: '0' }

  const nextAuth: OperationAuthorization = {
    privateSpend: 'granted',
    publicSign: intent.method === 'selfRelay' ? 'none' : 'notRequired',
  }

  const proving = updateOperationRecord(
    op,
    {
      state: 'proving',
      allowedNext: ['cancel', 'refresh'],
      authorization: nextAuth,
      reserved: held.reserved,
      ...(held.expectedChange.length > 0 ? { expectedChange: held.expectedChange } : {}),
      proofCount: String(Math.max(1, privateDebits.length)),
      progress: initialProgress,
    },
    store.nowUtc(),
  )

  store.operations.set(op.operationId, proving)

  if (channelId !== undefined) {
    const frames: Progress[] =
      configuredSteps && configuredSteps.length > 0
        ? configuredSteps
        : [{ stage: 'proving', sequence: '1' }]
    for (const frame of frames) {
      store.emitProgress(channelId, frame)
    }
  }

  store.emitRefresh('operations')
  store.emitRefresh('balances')
  return toOperationSnapshot(proving)
}

/**
 * Completes simulated proof generation for a `proving` Transfer or Unshield operation.
 *
 * - Rechecks quote expiry, deployment, method, fee terms, destination/scope, permissions,
 *   PPOI eligibility, sync, verified resources, and whole-input reservations.
 * - On expiry or material change during proving, transitions to `reviewRequired`, invalidates
 *   authorization, stops before submission, and retains whole-input holds until confirmed stop.
 * - Separates submission methods: `broadcaster` advances directly to `ready` (`publicSign`
 *   stays `notRequired`); `selfRelay` advances to `awaitingAuthorization` (`nextPurpose: 'publicSign'`).
 */
export function completeProvingInStore(
  store: ExecutionStore,
  operationId: Id,
  callerId?: string,
): Operation | SafeError {
  store.enforceAutoLocks()
  const op = store.operations.get(operationId)
  if (!op || op.state !== 'proving' || op.quote.intent.kind === 'shield') {
    return conflict
  }

  const { intent } = op.quote
  const effectiveCallerId = callerId ?? store.wallets.get(intent.scope.walletId)?.ownerCallerId ?? ''

  const guard = guardOperation(store, op)
  if (guard) return guard

  if (op.authorization.privateSpend !== 'granted') {
    return spendAuthRequired
  }

  const funds = checkExecution(store, effectiveCallerId, intent, op.quote, op, {
    requireQuoteResources: true,
  })
  if ('code' in funds) {
    if (funds.code === 'changed') requireReview(store, op)
    return funds
  }

  const completed: MockOperationRecord =
    intent.method === 'broadcaster'
      ? updateOperationRecord(
          op,
          {
            state: 'ready',
            allowedNext: ['submit', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'granted',
              publicSign: 'notRequired',
            },
            clearProgress: true,
          },
          store.nowUtc(),
        )
      : updateOperationRecord(
          op,
          {
            state: 'awaitingAuthorization',
            allowedNext: ['authorize', 'cancel', 'refresh'],
            authorization: {
              privateSpend: 'granted',
              publicSign: 'pending',
              nextPurpose: 'publicSign',
            },
            clearProgress: true,
          },
          store.nowUtc(),
        )

  store.operations.set(op.operationId, completed)
  store.emitRefresh('operations')
  return toOperationSnapshot(completed)
}

/**
 * Stops an unbroadcast `proving` operation as `failed`, releasing whole-input holds only
 * when confirmed stopped without broadcast (`releaseHolds: true`).
 */
export function failProvingInStore(
  store: ExecutionStore,
  operationId: Id,
  options?: { releaseHolds?: boolean },
): Operation | SafeError {
  const op = store.operations.get(operationId)
  if (!op || op.state !== 'proving' || mayHaveBroadcast(store, op)) {
    return conflict
  }
  const releaseHolds = options?.releaseHolds === true
  const failed = updateOperationRecord(
    op,
    {
      state: 'failed',
      allowedNext: ['refresh'],
      authorization: invalidateOperationAuthorization(op.quote),
      clearProgress: true,
      ...(releaseHolds ? { reserved: [], clearExpectedChange: true } : {}),
    },
    store.nowUtc(),
  )
  store.operations.set(op.operationId, failed)
  if (releaseHolds) {
    releasePrivateReservationInStore(store.privateStore, op.quote.intent.scope, op.operationId)
    store.emitRefresh('balances')
  }
  store.emitRefresh('operations')
  return toOperationSnapshot(failed)
}

/**
 * Applies authoritative settlement to a submitted Transfer or Unshield operation.
 * Consumes spent whole-input holds and keeps expected change unavailable in `incoming`
 * or `ineligible` until `changeEligible: true` or `markChangeEligibleInStore`.
 */
export function settlePrivateSpendInStore(
  store: ExecutionStore,
  operationId: Id,
  state: PrivateSpendSettlementState,
  options?: SettlePrivateSpendOptions,
): Operation | SafeError {
  const op = store.operations.get(operationId)
  if (!op || op.quote.intent.kind === 'shield') return conflict
  const { scope } = op.quote.intent
  const paymentTx = op.transactionIds
    .map(id => store.transactions.get(id))
    .find(
      tx =>
        tx !== undefined &&
        tx.operationId === op.operationId &&
        tx.role === op.quote.intent.kind &&
        tx.scope.walletId === scope.walletId &&
        tx.scope.chainId === scope.chainId,
    )
  if (!paymentTx) return conflict

  store.transactions.set(paymentTx.transactionId, {
    ...paymentTx,
    state,
    updatedAt: store.nowUtc(),
    revision: (BigInt(paymentTx.revision) + 1n).toString(),
  })

  if (state === 'included') {
    consumePrivateSpendReservationInStore(
      store.privateStore,
      scope,
      op.operationId,
      op.expectedChange ?? [],
      {
        changeEligible: false,
        changeBucket: options?.changeBucket ?? 'incoming',
      },
    )
    const updated = updateOperationRecord(
      op,
      {
        state: 'pending',
        allowedNext: ['refresh'],
        reserved: [],
      },
      store.nowUtc(),
    )
    store.operations.set(op.operationId, updated)
    store.emitRefresh('operations')
    store.emitRefresh('balances')
    return toOperationSnapshot(updated)
  }

  if (state === 'confirmed') {
    const changeEligible = options?.changeEligible === true
    consumePrivateSpendReservationInStore(
      store.privateStore,
      scope,
      op.operationId,
      op.expectedChange ?? [],
      {
        changeEligible,
        changeBucket: options?.changeBucket ?? 'ineligible',
      },
    )
    const updated = updateOperationRecord(
      op,
      {
        state: 'completed',
        allowedNext: ['refresh'],
        reserved: [],
        ...(changeEligible ? { clearExpectedChange: true } : {}),
      },
      store.nowUtc(),
    )
    store.operations.set(op.operationId, updated)
    store.emitRefresh('operations')
    store.emitRefresh('balances')
    return toOperationSnapshot(updated)
  }

  if (state === 'reversed') {
    if (paymentTx.state === 'included' || paymentTx.state === 'confirmed') {
      const restored = reversePrivateSpendSettlementInStore(store.privateStore, scope, op.operationId)
      if (!restored) {
        store.transactions.set(paymentTx.transactionId, paymentTx)
        return conflict
      }
    }
    const updated = updateOperationRecord(
      op,
      {
        state: 'reversed',
        allowedNext: ['refresh'],
        broadcastAttempted: true,
        reserved: [],
        clearExpectedChange: true,
        clearProgress: true,
      },
      store.nowUtc(),
    )
    store.operations.set(op.operationId, updated)
    store.emitRefresh('operations')
    store.emitRefresh('balances')
    return toOperationSnapshot(updated)
  }

  // Confirmed failed without spend: release holds back to spendable.
  releasePrivateReservationInStore(store.privateStore, scope, op.operationId)
  const failed = updateOperationRecord(
    op,
    {
      state: 'failed',
      allowedNext: ['refresh'],
      reserved: [],
      clearExpectedChange: true,
    },
    store.nowUtc(),
  )
  store.operations.set(op.operationId, failed)
  store.emitRefresh('operations')
  store.emitRefresh('balances')
  return toOperationSnapshot(failed)
}

/**
 * Promotes previously unavailable change for `operationId` into `spendable` once the service
 * reports it eligible.
 */
export function markChangeEligibleInStore(
  store: ExecutionStore,
  scope: Scope,
  operationId: Id,
): boolean {
  const promoted = promoteChangeToEligibleInStore(store.privateStore, scope, operationId, {
    emitRefresh: true,
  })
  if (!promoted) return false
  const op = store.operations.get(operationId)
  if (op && op.expectedChange !== undefined) {
    const updated = updateOperationRecord(op, { clearExpectedChange: true }, store.nowUtc())
    store.operations.set(operationId, updated)
    store.emitRefresh('operations')
  }
  return true
}
