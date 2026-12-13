import type {
  Id,
  Intent,
  Operation,
  Private,
  Progress,
  Quote,
  RequestByCommand,
  SafeError,
  Scope,
  ShieldPreparation,
  UInt,
  Value,
} from '../client'
import type {
  MockNetworkRecord,
  MockPublicBalancesRecord,
  MockPublicTokenBalanceEntry,
} from './fixtures/holdings'
import type { MockWalletRecord } from './fixtures/wallets'
import { createOperationRecord, toOperationSnapshot, type MockOperationRecord } from './operations'
import {
  normalizePrivateAssetRow,
  previewWholeInputSelectionInStore,
  privateBalancesKey,
  type PrivateBalancesStoreContext,
} from './private-balances'
import {
  assertLinkedPublicAccount,
  currentAllowance,
  publicBalancesKey,
  type PublicBalancesStoreContext,
} from './public-balances'
import { changed, checkQuote, conflict, conflictsWithOutstandingWork } from './quote-guards'
import {
  aggregateDebitsBySource,
  createQuoteRecord,
  doesWalletOwnPrivateAddress,
  isCanonicalUInt,
  validateIntent,
  type AggregatedSourceDebit,
  type MockBroadcasterConfig,
  type QuoteStoreContext,
} from './quotes'
import { isScopeReadyForPrivateSpend, type ReadinessStoreContext } from './readiness'
import type { TransactionStoreContext } from './transactions'

export interface PendingExternalShieldReceipt {
  targetWalletId: Id
  chainId: UInt
  attributionId: Id
  value: Value
  destination: Private
}

export interface ShieldPreparationOutcome {
  status: ShieldPreparation['status']
  interactionRef?: Id
}

export type AuthorizationOutcome = 'granted' | 'declined' | 'pending' | 'interrupted'

export interface ExecutionStore extends TransactionStoreContext, QuoteStoreContext {
  wallets: Map<Id, MockWalletRecord>
  networks: Map<string, MockNetworkRecord>
  publicStore: PublicBalancesStoreContext
  privateStore: PrivateBalancesStoreContext
  readiness: ReadinessStoreContext
  pendingBalanceReads: Map<string, Set<'private' | 'public'>>
  nowMs(): number
  nextId(prefix: 'quote' | 'operation' | 'tx'): string
  getBroadcaster(chainId: UInt): MockBroadcasterConfig
  takeSubmissionOutcome(): 'pending' | 'uncertain'
  takeApprovalOutcome(): 'pending' | 'declined' | 'uncertain'
  takeAuthorizationOutcome(): AuthorizationOutcome
  takeShieldPreparationOutcome(): ShieldPreparationOutcome
  getProvingProgressSteps(operationId: Id): Progress[] | undefined
  enqueueExternalShieldReceipt(receipt: PendingExternalShieldReceipt): void
  hasBlockingPendingRequest(callerId: string, scope: Scope, excludeCreationKey?: Id): boolean
  emitProgress(channelId: string, progress: NonNullable<Operation['progress']>): void
  emitRefresh(topic: 'operations' | 'balances' | 'wallet'): void
}

export const notReady: SafeError = { code: 'notReady', message: 'wait', retry: 'readAgain' }
const insufficient: SafeError = { code: 'insufficient', message: 'checkInput', retry: 'never' }
const unavailable: SafeError = { code: 'unavailable', message: 'refresh', retry: 'readAgain' }
const invalid: SafeError = { code: 'invalid', message: 'checkInput', retry: 'never' }
const unsupported: SafeError = { code: 'unsupported', message: 'checkInput', retry: 'never' }

export interface ExecutionFunds {
  account?: MockPublicBalancesRecord
  token?: MockPublicTokenBalanceEntry
  allowance?: string
  gas: bigint
  beneficiary?: 'self' | 'external'
}

export function privateRecord(store: ExecutionStore, scope: Scope) {
  return store.privateStore.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
}

export function isValidMockDestinationValue(kind: 'public' | 'private', value: string): boolean {
  return kind === 'private'
    ? /^(sample-priv-addr-\S+|0zk\S+)$/.test(value)
    : /^(sample-pub-addr-\S+|0x\S+)$/.test(value)
}

function defaultDebitsForIntent(intent: Intent): AggregatedSourceDebit[] {
  const units = BigInt(intent.units)
  return [
    {
      source:
        intent.kind === 'shield'
          ? { kind: 'publicAccount', accountId: intent.accountId }
          : { kind: 'privateBalance' },
      chainId: intent.scope.chainId,
      assetId: intent.assetId,
      units,
      maxUnits: units,
      hasCeiling: false,
    },
  ]
}

// Read the backing stores synchronously. No asynchronous gap may separate the final
// checks from accepting an operation or consuming funds.
export function checkExecution(
  store: ExecutionStore,
  callerId: string,
  intent: Intent,
  quote?: Quote,
  op?: MockOperationRecord,
  options?: { requireQuoteResources?: boolean },
): ExecutionFunds | SafeError {
  store.enforceAutoLocks()
  const { scope, assetId, destination } = intent
  const { chainId, walletId } = scope
  const wallet = store.assertWalletAccess(callerId, walletId, {
    chainId,
    requireUnlocked: true,
    requireAction: intent.kind,
  })
  if ('code' in wallet) return wallet
  const caps = store.readiness.getCapabilities()
  const network = store.networks.get(chainId)
  if (!network?.status.available || network.status.chainId !== chainId) return unavailable
  const gasAssetId = network.status.gasAsset.assetId
  const gasAssetValid =
    network.status.gasAsset.chainId === chainId &&
    isCanonicalUInt(network.status.gasAsset.decimals) &&
    BigInt(network.status.gasAsset.decimals) <= 18n
  const asset = network.assets.find(a => a.chainId === chainId && a.assetId === assetId)
  if (
    !asset ||
    !isCanonicalUInt(asset.decimals) ||
    BigInt(asset.decimals) > 18n ||
    assetId === gasAssetId
  ) {
    return unsupported
  }
  if (validateIntent(intent) || !isValidMockDestinationValue(destination.kind, destination.value)) {
    return invalid
  }

  if (network.status.limits) {
    const units = BigInt(intent.units)
    if (intent.kind === 'shield') {
      if (
        network.status.limits.minShieldUnits !== undefined &&
        units < BigInt(network.status.limits.minShieldUnits)
      ) {
        return invalid
      }
      if (
        network.status.limits.maxShieldUnits !== undefined &&
        units > BigInt(network.status.limits.maxShieldUnits)
      ) {
        return invalid
      }
    } else if (
      network.status.limits.maxPaymentUnits !== undefined &&
      units > BigInt(network.status.limits.maxPaymentUnits)
    ) {
      return invalid
    }
  }

  // Enforce independent simulated vs protected authority per flow and submission method.
  const mode = caps.interactions
  if (mode !== 'simulated' && mode !== 'protected') return unavailable
  if (intent.kind === 'shield') {
    if (caps.publicSigning !== mode) return unavailable
  } else {
    if (caps.privateSpending !== mode) return unavailable
    if (intent.method === 'selfRelay' && caps.publicSigning !== mode) return unavailable
  }

  const funds: ExecutionFunds = { gas: 0n }
  if (intent.kind === 'shield') {
    funds.beneficiary = doesWalletOwnPrivateAddress(wallet.addresses, intent.destination, chainId)
      ? 'self'
      : 'external'
  }

  if (intent.kind !== 'shield') {
    if (!caps.methods.includes(intent.method) || !network.status.methods.includes(intent.method)) {
      return unsupported
    }
    if (intent.kind === 'transfer') {
      if (
        intent.senderVisibility !== undefined &&
        (network.status.senderVisibility === undefined ||
          !network.status.senderVisibility.includes(intent.senderVisibility))
      ) {
        return unsupported
      }
      if (
        quote?.senderVisibility !== undefined &&
        network.status.senderVisibility !== undefined &&
        !network.status.senderVisibility.includes(quote.senderVisibility)
      ) {
        return changed
      }
      if (
        intent.senderVisibility !== undefined &&
        quote !== undefined &&
        quote.senderVisibility !== intent.senderVisibility
      ) {
        return changed
      }
    }
    if (intent.feeAssetId !== undefined) {
      if (intent.method !== 'broadcaster') return invalid
      if (!network.status.feeAssets.includes(intent.feeAssetId)) return unsupported
      const feeAsset = network.assets.find(
        a => a.chainId === chainId && a.assetId === intent.feeAssetId,
      )
      if (
        !feeAsset ||
        !isCanonicalUInt(feeAsset.decimals) ||
        BigInt(feeAsset.decimals) > 18n ||
        feeAsset.assetId === gasAssetId
      ) {
        return unsupported
      }
    }
    const extraResources = options?.requireQuoteResources === false ? undefined : quote?.resources
    if (!isScopeReadyForPrivateSpend(store.readiness, scope, extraResources)) return notReady
  }

  const debits = quote
    ? aggregateDebitsBySource(quote, { excludeApprovalGas: op !== undefined })
    : defaultDebitsForIntent(intent)
  const privateDebits = debits.filter(d => d.source.kind === 'privateBalance')
  const publicDebits = debits.filter(
    (d): d is AggregatedSourceDebit & { source: { kind: 'publicAccount'; accountId: Id } } =>
      d.source.kind === 'publicAccount',
  )

  if (privateDebits.length > 0) {
    const balances = privateRecord(store, scope)
    if (!balances || balances.unavailable || (balances.eligibilityStatus ?? 'ready') !== 'ready') {
      return unavailable
    }
    for (const debit of privateDebits) {
      if (debit.chainId !== chainId) return changed
      const row = balances.assets.find(a => a.assetId === debit.assetId)
      if (!row) return insufficient
      if (op) {
        // Proving reserves complete eligible inputs (including separate fee inputs) atomically.
        // Whole-input holds may exceed the exact debit; require consistent, sufficient holds per asset.
        let heldInStore = 0n
        for (const res of balances.reservations) {
          if (
            res.operationId === op.operationId &&
            res.walletId === walletId &&
            res.chainId === chainId &&
            res.assetId === debit.assetId
          ) {
            heldInStore += BigInt(res.units)
          }
        }
        let heldInOp = 0n
        for (const res of op.reserved) {
          if (res.chainId === chainId && res.assetId === debit.assetId) {
            heldInOp += BigInt(res.units)
          }
        }
        if (heldInStore === 0n || heldInStore !== heldInOp || heldInStore < debit.maxUnits) {
          return notReady
        }
      } else if (BigInt(normalizePrivateAssetRow(row, []).spendable) < debit.maxUnits) {
        return insufficient
      }
    }
  }

  const needsPublicAccount =
    intent.kind === 'shield' ||
    intent.method === 'selfRelay' ||
    publicDebits.length > 0
  if (!needsPublicAccount) return funds
  if (!gasAssetValid) return unsupported

  const accountId =
    intent.kind === 'shield'
      ? intent.accountId
      : intent.accountId ?? quote?.gasTerms?.accountId ?? publicDebits[0]?.source.accountId ?? wallet.accountId
  if (!accountId) return unavailable
  const linked = assertLinkedPublicAccount(store.publicStore, callerId, scope, accountId, {
    requireAction: intent.kind,
    requireSigner: true,
  })
  if ('code' in linked) return linked
  if (intent.kind === 'shield' && linked.shieldPreparation === 'required') {
    return notReady
  }

  const account = store.publicStore.publicBalances.get(publicBalancesKey(walletId, chainId, accountId))
  if (
    !account ||
    account.unavailable ||
    account.gas.chainId !== chainId ||
    account.gas.assetId !== gasAssetId ||
    !isCanonicalUInt(account.gas.units)
  ) {
    return unavailable
  }
  funds.account = account

  if (intent.kind === 'shield') {
    const spender = network.status.shieldSpender
    if (spender?.chainId !== chainId || spender.value !== intent.spender.value) return changed
    const token = account.tokens.find(
      t => t.balance.assetId === assetId && t.balance.chainId === chainId,
    )
    if (!token || !isCanonicalUInt(token.balance.units)) return unavailable
    const allowance = currentAllowance(token, spender)
    if (!isCanonicalUInt(allowance)) return unavailable
    funds.token = token
    funds.allowance = allowance
    const needsApproval = BigInt(allowance) < BigInt(intent.units)
    if (quote && !op && !!quote.approval !== needsApproval) return changed
    if (op && needsApproval) return changed
  }

  // Verify every public account debit separately by asset, enforcing gas/fee ceilings.
  for (const debit of publicDebits) {
    if (debit.chainId !== chainId || debit.source.accountId !== account.accountId) return changed
    if (debit.assetId === gasAssetId) {
      if (BigInt(account.gas.units) < debit.maxUnits) return insufficient
      funds.gas += debit.units
    } else {
      const token = account.tokens.find(
        t => t.balance.assetId === debit.assetId && t.balance.chainId === chainId,
      )
      if (!token || !isCanonicalUInt(token.balance.units)) return unavailable
      if (BigInt(token.balance.units) < debit.maxUnits) return insufficient
    }
  }

  return funds
}

export function handleEstimateOperation(
  store: ExecutionStore,
  request: RequestByCommand<'estimate_operation'>,
  callerId: string,
): Quote | SafeError {
  const { intent } = request.args
  const precheck = checkExecution(store, callerId, intent)
  if ('code' in precheck) return precheck
  if (
    conflictsWithOutstandingWork(store, intent) ||
    store.hasBlockingPendingRequest(callerId, intent.scope)
  ) {
    return conflict
  }
  const network = store.networks.get(intent.scope.chainId)!
  if (!network.status.available) return unavailable

  const record = createQuoteRecord({
    quoteId: store.nextId('quote'),
    intent,
    nowMs: store.nowMs(),
    // Leave time for review and cancellation before the demo's five-minute auto-lock.
    ttlSeconds: 60,
    deploymentId: network.status.deploymentId,
    gasAssetId: network.status.gasAsset.assetId,
    ...(precheck.account !== undefined ? { gasAccountId: precheck.account.accountId } : {}),
    ...(precheck.beneficiary !== undefined ? { beneficiary: precheck.beneficiary } : {}),
    broadcasterConfig: store.getBroadcaster(intent.scope.chainId),
    commonProofResources: network.status.proofResources,
    ...(precheck.allowance !== undefined ? { currentAllowance: precheck.allowance } : {}),
  })
  if ('code' in record) return record

  // Verify ALL per-source, per-asset debits (including mixed fee assets and gas ceilings),
  // without requiring quote-specific artifacts to already be verified before returning the quote.
  const fullCheck = checkExecution(store, callerId, intent, record.quote, undefined, {
    requireQuoteResources: false,
  })
  if ('code' in fullCheck) return fullCheck

  if (intent.kind !== 'shield') {
    const privateDebits = aggregateDebitsBySource(record.quote)
      .filter(d => d.source.kind === 'privateBalance')
      .map(d => ({ assetId: d.assetId, units: d.units, maxUnits: d.maxUnits }))
    const preview = previewWholeInputSelectionInStore(
      store.privateStore,
      intent.scope,
      privateDebits,
    )
    if ('code' in preview) return preview
    if (preview.hasDiscreteInputs) {
      record.quote.estimatedHolds = preview.estimatedHolds
      if (preview.expectedChange.length > 0) {
        record.quote.expectedChange = preview.expectedChange
      }
    }
  }

  const primaryAsset = network.assets.find(
    a => a.assetId === intent.assetId && a.chainId === intent.scope.chainId,
  )!
  record.assetDecimals = primaryAsset.decimals
  record.assetContract = structuredClone(primaryAsset.contract)
  if (record.quote.broadcaster) {
    const feeAsset = network.assets.find(
      a => a.assetId === record.quote.broadcaster!.feeAssetId && a.chainId === intent.scope.chainId,
    )
    if (feeAsset) record.feeAssetDecimals = feeAsset.decimals
  }
  store.quotes.set(record.quoteId, record)
  return structuredClone(record.quote)
}

export function handleCreateOperation(
  store: ExecutionStore,
  request: RequestByCommand<'create_operation'>,
  callerId: string,
): Operation | SafeError {
  const { intent, confirmedQuote } = request.args
  const error = checkQuote(store, intent, confirmedQuote)
  if (error) return error
  const funds = checkExecution(store, callerId, intent, confirmedQuote)
  if ('code' in funds) return funds
  if (
    conflictsWithOutstandingWork(store, intent) ||
    store.hasBlockingPendingRequest(callerId, intent.scope, request.idempotencyKey)
  ) {
    return conflict
  }
  for (const existing of store.operations.values()) {
    if (existing.quote.quoteId === confirmedQuote.quoteId) return conflict
  }
  const op = createOperationRecord({
    operationId: store.nextId('operation'),
    quote: confirmedQuote,
    nowUtc: store.nowUtc(),
    creationKey: request.idempotencyKey,
    broadcastAttempted: false,
  })
  store.operations.set(op.operationId, op)
  store.emitRefresh('operations')
  return toOperationSnapshot(op)
}
