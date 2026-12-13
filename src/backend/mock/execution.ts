import type { Intent, Operation, Quote, RequestByCommand, SafeError, Scope } from '../client'
import {
  SAMPLE_GAS_ASSET_ID, type MockNetworkRecord,
  type MockPublicBalancesRecord, type MockPublicTokenBalanceEntry,
} from './fixtures/holdings'
import { createOperationRecord, toOperationSnapshot, type MockOperationRecord } from './operations'
import {
  normalizePrivateAssetRow, privateBalancesKey, type PrivateBalancesStoreContext,
} from './private-balances'
import {
  assertLinkedPublicAccount, currentAllowance, publicBalancesKey, type PublicBalancesStoreContext,
} from './public-balances'
import { changed, checkQuote, conflict, conflictsWithOutstandingWork } from './quote-guards'
import {
  createQuoteRecord, isCanonicalUInt, validateIntent, type QuoteStoreContext,
} from './quotes'
import { isScopeReadyForPrivateSpend, type ReadinessStoreContext } from './readiness'
import type { TransactionStoreContext } from './transactions'

export interface ExecutionStore extends TransactionStoreContext, QuoteStoreContext {
  networks: Map<string, MockNetworkRecord>
  publicStore: PublicBalancesStoreContext
  privateStore: PrivateBalancesStoreContext
  readiness: ReadinessStoreContext
  pendingBalanceReads: Map<string, Set<'private' | 'public'>>
  nowMs(): number
  nextId(prefix: 'quote' | 'operation' | 'tx'): string
  takeSubmissionOutcome(): 'pending' | 'uncertain'
  takeApprovalOutcome(): 'pending' | 'declined' | 'uncertain'
  emitProgress(channelId: string, progress: NonNullable<Operation['progress']>): void
  emitRefresh(topic: 'operations' | 'balances'): void
}

export const notReady: SafeError = { code: 'notReady', message: 'wait', retry: 'readAgain' }
const insufficient: SafeError = { code: 'insufficient', message: 'checkInput', retry: 'never' }
const unavailable: SafeError = { code: 'unavailable', message: 'refresh', retry: 'readAgain' }
const invalid: SafeError = { code: 'invalid', message: 'checkInput', retry: 'never' }

export interface ExecutionFunds {
  account?: MockPublicBalancesRecord
  token?: MockPublicTokenBalanceEntry
  allowance?: string
  gas: bigint
}

export function privateRecord(store: ExecutionStore, scope: Scope) {
  return store.privateStore.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
}

// Read the backing stores synchronously. No asynchronous gap may separate the final
// checks from accepting an operation or consuming funds.
export function checkExecution(
  store: ExecutionStore, callerId: string, intent: Intent, quote?: Quote, op?: MockOperationRecord,
): ExecutionFunds | SafeError {
  store.enforceAutoLocks()
  const { scope, assetId, destination } = intent
  const { chainId, walletId } = scope
  const wallet = store.assertWalletAccess(callerId, walletId, {
    chainId, requireUnlocked: true, requireAction: intent.kind,
  })
  if ('code' in wallet) return wallet
  const caps = store.readiness.getCapabilities()
  const network = store.networks.get(chainId)
  if (!network?.status.available || network.status.chainId !== chainId) return unavailable
  const asset = network.assets.find(a => a.chainId === chainId && a.assetId === assetId)
  if (!asset || !isCanonicalUInt(asset.decimals) || BigInt(asset.decimals) > 18n ||
      assetId === SAMPLE_GAS_ASSET_ID) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  if (validateIntent(intent) || !(destination.kind === 'private'
    ? /^sample-priv-addr-\S+$/
    : /^sample-pub-addr-\S+$/).test(destination.value)) return invalid
  if (caps.signing !== 'simulated') return unavailable
  const funds: ExecutionFunds = { gas: 0n }
  if (intent.kind !== 'shield') {
    if (!caps.methods.includes(intent.method)) {
      return { code: 'unsupported', message: 'checkInput', retry: 'never' }
    }
    if (!isScopeReadyForPrivateSpend(store.readiness, scope, quote?.resources)) return notReady
    const balances = privateRecord(store, scope)
    const row = balances?.assets.find(a => a.assetId === assetId)
    if (!balances || balances.unavailable || !row) return unavailable
    if (op) {
      // Proving has already removed these units from spendable. Only this operation's
      // exact reservation can fund submission, never another operation's bucket.
      const held = balances.reservations.find(r => r.operationId === op.operationId &&
        r.walletId === walletId && r.chainId === chainId && r.assetId === assetId)
      if (held?.units !== intent.units || !op.reserved.some(r => r.chainId === chainId &&
          r.assetId === assetId && r.units === intent.units)) return notReady
    } else if (BigInt(normalizePrivateAssetRow(row, []).spendable) < BigInt(intent.units)) {
      return insufficient
    }
    if (intent.method === 'broadcaster') return funds
  }

  const accountId = intent.kind === 'shield' ? intent.accountId : wallet.accountId
  if (!accountId) return unavailable
  const linked = assertLinkedPublicAccount(store.publicStore, callerId, scope, accountId, {
    requireAction: intent.kind, requireSigner: true,
  })
  if ('code' in linked) return linked
  const account = store.publicStore.publicBalances.get(publicBalancesKey(walletId, chainId, accountId))
  if (!account || account.unavailable || account.gas.chainId !== chainId ||
      account.gas.assetId !== SAMPLE_GAS_ASSET_ID || !isCanonicalUInt(account.gas.units)) return unavailable
  funds.account = account
  if (intent.kind === 'shield') {
    const spender = network.status.shieldSpender
    if (spender?.chainId !== chainId || spender.value !== intent.spender.value) return changed
    const token = account.tokens.find(t => t.balance.assetId === assetId && t.balance.chainId === chainId)
    if (!token || !isCanonicalUInt(token.balance.units)) return unavailable
    if (BigInt(token.balance.units) < BigInt(intent.units)) return insufficient
    const allowance = currentAllowance(token, spender)
    if (!isCanonicalUInt(allowance)) return unavailable
    funds.token = token
    funds.allowance = allowance
    const needsApproval = BigInt(allowance) < BigInt(intent.units)
    if (quote && !op && !!quote.approval !== needsApproval) return changed
    if (op && needsApproval) return changed
  }
  if (quote) {
    for (const fee of quote.fees) {
      if (fee.category === 'approval' && op) continue
      if (fee.value.assetId !== account.gas.assetId || fee.value.chainId !== chainId) return changed
      funds.gas += BigInt(fee.value.units)
    }
    if (BigInt(account.gas.units) < funds.gas) return insufficient
  }
  return funds
}

export function handleEstimateOperation(
  store: ExecutionStore, request: RequestByCommand<'estimate_operation'>, callerId: string,
): Quote | SafeError {
  const { intent } = request.args
  const funds = checkExecution(store, callerId, intent)
  if ('code' in funds) return funds
  if (conflictsWithOutstandingWork(store, intent)) return conflict
  const network = store.networks.get(intent.scope.chainId)!
  if (!network.status.available) return unavailable
  const record = createQuoteRecord({
    quoteId: store.nextId('quote'), intent, nowMs: store.nowMs(),
    // Leave time for review and cancellation before the demo's five-minute auto-lock.
    ttlSeconds: 60,
    commonProofResources: network.status.proofResources,
    ...(funds.allowance !== undefined ? { currentAllowance: funds.allowance } : {}),
  })
  if ('code' in record) return record
  if (funds.account) {
    const gas = record.quote.fees.reduce((sum, fee) => sum + BigInt(fee.value.units), 0n)
    if (gas > BigInt(funds.account.gas.units)) return insufficient
  }
  record.assetDecimals = network.assets.find(a => a.assetId === intent.assetId &&
    a.chainId === intent.scope.chainId)!.decimals
  store.quotes.set(record.quoteId, record)
  return structuredClone(record.quote)
}

export function handleCreateOperation(
  store: ExecutionStore, request: RequestByCommand<'create_operation'>, callerId: string,
): Operation | SafeError {
  const { intent, confirmedQuote } = request.args
  const error = checkQuote(store, intent, confirmedQuote)
  if (error) return error
  const funds = checkExecution(store, callerId, intent, confirmedQuote)
  if ('code' in funds) return funds
  if (conflictsWithOutstandingWork(store, intent)) return conflict
  for (const existing of store.operations.values()) {
    if (existing.quote.quoteId === confirmedQuote.quoteId) return conflict
  }
  const op = createOperationRecord({
    operationId: store.nextId('operation'), quote: confirmedQuote,
    nowUtc: store.nowUtc(), creationKey: request.idempotencyKey, broadcastAttempted: false,
  })
  store.operations.set(op.operationId, op)
  store.emitRefresh('operations')
  return toOperationSnapshot(op)
}
