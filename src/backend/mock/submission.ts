import type {
  Operation,
  OperationAuthPurpose,
  RequestByCommand,
  SafeError,
  Transaction,
} from '../client'
import { checkExecution, notReady, privateRecord, type ExecutionStore } from './execution'
import { spenderAllowanceKey } from './fixtures/holdings'
import {
  toOperationSnapshot,
  updateOperationRecord,
  type MockOperationRecord,
  type OperationAuthorization,
} from './operations'
import { applyReceiptAttributionInStore, shieldAttributionId } from './private-balances'
import { conflict, guardOperation, requireReview } from './quote-guards'
import { doesWalletOwnPrivateAddress } from './quotes'
import { readOperation } from './recovery'
import { recordTransactionInStore } from './transactions'

function resolveExpectedAuthPurpose(op: MockOperationRecord): OperationAuthPurpose | undefined {
  if (op.authorization.nextPurpose !== undefined) {
    return op.authorization.nextPurpose
  }
  const { intent } = op.quote
  if (intent.kind === 'shield') {
    return op.authorization.publicSign !== 'granted' ? 'publicSign' : undefined
  }
  if (op.authorization.privateSpend !== 'granted') {
    return 'privateSpend'
  }
  if (intent.method === 'selfRelay' && op.authorization.publicSign !== 'granted') {
    return 'publicSign'
  }
  return undefined
}

function hasAllRequiredAuthorizations(op: MockOperationRecord): boolean {
  const { intent } = op.quote
  if (intent.kind === 'shield') {
    return op.authorization.publicSign === 'granted'
  }
  if (intent.method === 'broadcaster') {
    return op.authorization.privateSpend === 'granted'
  }
  return (
    op.authorization.privateSpend === 'granted' &&
    op.authorization.publicSign === 'granted'
  )
}

const declinedError: SafeError = { code: 'declined', message: 'review', retry: 'newReview' }

function checkAdvancement(
  store: ExecutionStore,
  callerId: string,
  op: MockOperationRecord,
  action: 'authorize' | 'submit',
  purpose?: OperationAuthPurpose,
) {
  const error = guardOperation(store, op)
  if (error) return error
  if (!op.allowedNext.includes(action)) return conflict
  const { intent, approval } = op.quote

  if (action === 'authorize') {
    if (!purpose) return conflict
    const status = op.authorization[purpose]
    const directShield = intent.kind === 'shield' && !approval && op.state === 'created'
    const preProvePrivateSpend =
      intent.kind !== 'shield' && purpose === 'privateSpend' && op.state === 'created'
    if (
      (!directShield && !preProvePrivateSpend && op.state !== 'awaitingAuthorization') ||
      (status !== 'none' && status !== 'pending' && status !== 'interrupted')
    ) {
      return conflict
    }
    if (
      intent.kind !== 'shield' &&
      purpose === 'publicSign' &&
      (intent.method !== 'selfRelay' ||
        op.authorization.privateSpend !== 'granted' ||
        op.reserved.length === 0)
    ) {
      return { code: 'denied', message: 'checkInput', retry: 'never' } as const
    }
  } else if (op.state !== 'ready' || !hasAllRequiredAuthorizations(op)) {
    return conflict
  }

  if (approval) {
    if (
      intent.kind !== 'shield' ||
      approval.accountId !== intent.accountId ||
      approval.assetId !== intent.assetId ||
      approval.units !== intent.units ||
      approval.spender.chainId !== intent.scope.chainId ||
      approval.spender.value !== intent.spender.value ||
      !op.transactionIds.some(id => {
        const tx = store.transactions.get(id)
        return (
          tx?.role === 'approval' &&
          tx.operationId === op.operationId &&
          tx.scope.chainId === intent.scope.chainId &&
          tx.scope.walletId === intent.scope.walletId &&
          tx.state === 'confirmed'
        )
      })
    ) {
      return notReady
    }
  }

  // Pre-proving `privateSpend` authorization precedes whole-input reservation;
  // check spendable balances rather than pre-existing holds. Post-proving `publicSign`
  // and `submit` require consistent whole-input reservations in both stores.
  const requireHeldOp =
    action === 'authorize' &&
    intent.kind !== 'shield' &&
    purpose === 'privateSpend' &&
    op.reserved.length === 0
      ? undefined
      : op
  const funds = checkExecution(store, callerId, intent, op.quote, requireHeldOp)
  if ('code' in funds && funds.code === 'changed') requireReview(store, op)
  return funds
}

export function handleAuthorizeOperation(
  store: ExecutionStore,
  request: RequestByCommand<'authorize_operation'>,
  callerId: string,
): Operation | SafeError {
  const op = readOperation(store, request.args.operationId, callerId, 'authorize')
  if ('code' in op) return op

  const expectedPurpose = resolveExpectedAuthPurpose(op)
  const interaction = request.args.authorizationInteraction
  if (!expectedPurpose) return conflict
  if (interaction.purpose !== expectedPurpose) {
    return { code: 'denied', message: 'checkInput', retry: 'never' }
  }

  const caps = store.readiness.getCapabilities()
  const purposeAuthority =
    expectedPurpose === 'publicSign' ? caps.publicSigning : caps.privateSpending
  if (
    (interaction.kind === 'sample' &&
      (caps.interactions !== 'simulated' || purposeAuthority !== 'simulated')) ||
    (interaction.kind === 'protected' &&
      (caps.interactions !== 'protected' || purposeAuthority !== 'protected'))
  ) {
    return { code: 'denied', message: 'checkInput', retry: 'never' }
  }

  const funds = checkAdvancement(store, callerId, op, 'authorize', expectedPurpose)
  if ('code' in funds) return funds

  const outcome = store.takeAuthorizationOutcome()
  if (outcome === 'declined') {
    const declinedAuth: OperationAuthorization = {
      privateSpend: expectedPurpose === 'privateSpend' ? 'declined' : op.authorization.privateSpend,
      publicSign: expectedPurpose === 'publicSign' ? 'declined' : op.authorization.publicSign,
    }
    const declinedOp = updateOperationRecord(
      op,
      {
        allowedNext: ['cancel', 'refresh'],
        authorization: declinedAuth,
        clearProgress: true,
      },
      store.nowUtc(),
    )
    store.operations.set(op.operationId, declinedOp)
    store.emitRefresh('operations')
    return declinedError
  }

  if (outcome === 'pending' || outcome === 'interrupted') {
    const interactionRef =
      (interaction.kind === 'protected' ? interaction.interactionRef : undefined) ??
      op.authorization.interactionRef ??
      `iref-auth-${op.operationId}-${expectedPurpose}`
    const pendingAuth: OperationAuthorization = {
      privateSpend: expectedPurpose === 'privateSpend' ? outcome : op.authorization.privateSpend,
      publicSign: expectedPurpose === 'publicSign' ? outcome : op.authorization.publicSign,
      nextPurpose: expectedPurpose,
      interactionRef,
    }
    const waitingOp = updateOperationRecord(
      op,
      {
        state: 'awaitingAuthorization',
        allowedNext: ['authorize', 'cancel', 'refresh'],
        authorization: pendingAuth,
        clearProgress: true,
      },
      store.nowUtc(),
    )
    store.operations.set(op.operationId, waitingOp)
    store.emitRefresh('operations')
    return toOperationSnapshot(waitingOp)
  }

  const { intent } = op.quote
  const awaiting =
    op.state === 'created'
      ? updateOperationRecord(
          op,
          {
            state: 'awaitingAuthorization',
            authorization: {
              ...op.authorization,
              [expectedPurpose]: 'pending',
              nextPurpose: expectedPurpose,
            },
          },
          store.nowUtc(),
        )
      : op

  let nextAuth: OperationAuthorization
  let nextState: Operation['state']
  let nextAllowed: Operation['allowedNext']

  if (intent.kind === 'shield') {
    nextAuth = { privateSpend: 'notRequired', publicSign: 'granted' }
    nextState = 'ready'
    nextAllowed = ['submit', 'cancel', 'refresh']
  } else if (intent.method === 'broadcaster') {
    nextAuth = { privateSpend: 'granted', publicSign: 'notRequired' }
    if (awaiting.reserved.length > 0) {
      nextState = 'ready'
      nextAllowed = ['submit', 'cancel', 'refresh']
    } else {
      nextState = 'created'
      nextAllowed = ['prove', 'cancel', 'refresh']
    }
  } else if (expectedPurpose === 'privateSpend') {
    if (awaiting.authorization.publicSign === 'granted' && awaiting.reserved.length > 0) {
      nextAuth = { privateSpend: 'granted', publicSign: 'granted' }
      nextState = 'ready'
      nextAllowed = ['submit', 'cancel', 'refresh']
    } else if (awaiting.reserved.length > 0) {
      nextAuth = {
        privateSpend: 'granted',
        publicSign: 'pending',
        nextPurpose: 'publicSign',
      }
      nextState = 'awaitingAuthorization'
      nextAllowed = ['authorize', 'cancel', 'refresh']
    } else {
      nextAuth = { privateSpend: 'granted', publicSign: 'none' }
      nextState = 'created'
      nextAllowed = ['prove', 'cancel', 'refresh']
    }
  } else {
    nextAuth = { privateSpend: 'granted', publicSign: 'granted' }
    nextState = 'ready'
    nextAllowed = ['submit', 'cancel', 'refresh']
  }

  const updated = updateOperationRecord(
    awaiting,
    {
      state: nextState,
      allowedNext: nextAllowed,
      authorization: nextAuth,
      clearProgress: true,
    },
    store.nowUtc(),
  )
  store.operations.set(op.operationId, updated)
  store.emitRefresh('operations')
  return toOperationSnapshot(updated)
}

export function handleSubmitOperation(
  store: ExecutionStore,
  request: RequestByCommand<'submit_operation'>,
  callerId: string,
  channelId?: string,
): Operation | SafeError {
  const op = readOperation(store, request.args.operationId, callerId, 'submit')
  if ('code' in op) return op
  const funds = checkAdvancement(store, callerId, op, 'submit')
  if ('code' in funds) return funds
  const { intent, net } = op.quote
  const { scope } = intent

  const beneficiary =
    intent.kind === 'shield' ? op.quote.beneficiary ?? funds.beneficiary ?? 'self' : undefined
  const selfShield = intent.kind === 'shield' && beneficiary === 'self'
  const balances = selfShield ? privateRecord(store, scope) : undefined
  const row = balances?.assets.find(a => a.assetId === intent.assetId)
  if (selfShield && (!row || !balances || balances.unavailable)) return notReady

  const outcome = store.takeSubmissionOutcome()
  const attributionId = intent.kind === 'shield' ? shieldAttributionId(op.operationId) : undefined
  const singleFee = op.quote.fees.length === 1 ? op.quote.fees[0]?.value : undefined
  const singleChange = op.expectedChange?.length === 1 ? op.expectedChange[0] : undefined
  const tx: Transaction = {
    transactionId: store.nextId('tx'),
    operationId: op.operationId,
    ...(attributionId !== undefined ? { attributionId } : {}),
    scope: structuredClone(scope),
    role: intent.kind === 'shield' ? 'deposit' : intent.kind,
    source: 'local',
    value: structuredClone(net),
    ...(singleFee !== undefined ? { fee: structuredClone(singleFee) } : {}),
    ...(singleChange !== undefined ? { change: structuredClone(singleChange) } : {}),
    state: outcome === 'pending' ? 'pending' : 'unknown',
    revision: '1',
  }
  const submitting = updateOperationRecord(
    op,
    {
      state: 'submitting',
      broadcastAttempted: true,
      clearProgress: true,
    },
    store.nowUtc(),
  )
  const submitted = updateOperationRecord(
    submitting,
    {
      state: outcome,
      transactionIds: [...op.transactionIds, tx.transactionId],
    },
    store.nowUtc(),
  )

  // A pending deposit is unavailable for private spending. Self-deposits are credited
  // once via `attributionId`; external third-party Shields never credit the payer's
  // private balances and leak no recipient balance or eligibility.
  if (outcome === 'pending' && funds.account) {
    const { account, token, allowance } = funds
    if (intent.kind === 'shield' && token && allowance !== undefined) {
      const units = BigInt(intent.units)
      token.balance.units = (BigInt(token.balance.units) - units).toString()
      token.allowancesBySpender ??= {}
      token.allowancesBySpender[spenderAllowanceKey(intent.spender)] = (
        BigInt(allowance) - units
      ).toString()
      if (selfShield && attributionId !== undefined) {
        applyReceiptAttributionInStore(store.privateStore, scope, {
          attributionId,
          assetId: intent.assetId,
          units: net.units,
          bucket: 'pendingDeposit',
          revision: 1n,
        })
      } else if (beneficiary === 'external' && attributionId !== undefined) {
        for (const candidateWallet of store.wallets.values()) {
          if (candidateWallet.walletId === scope.walletId) continue
          if (
            doesWalletOwnPrivateAddress(
              candidateWallet.addresses,
              intent.destination,
              scope.chainId,
            )
          ) {
            store.enqueueExternalShieldReceipt({
              targetWalletId: candidateWallet.walletId,
              chainId: scope.chainId,
              attributionId,
              value: structuredClone(net),
              destination: structuredClone(intent.destination),
            })
          }
        }
      }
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
