import type { Intent, Quote, SafeError } from '../client'
import type { ExecutionStore } from './execution'
import { updateOperationRecord, type MockOperationRecord } from './operations'
import { currentAllowance, publicBalancesKey } from './public-balances'
import {
  additionalProofResourcesForIntent, areIntentsEqual, areQuotesEqual, buildScopedResources,
  isCanonicalUInt, isQuoteExpired,
} from './quotes'

export const changed: SafeError = { code: 'changed', message: 'review', retry: 'newReview' }
export const conflict: SafeError = { code: 'conflict', message: 'refresh', retry: 'reconcile' }

export function checkQuote(
  store: ExecutionStore, intent: Intent, quote: Quote,
): SafeError | null {
  const saved = store.quotes.get(quote.quoteId)
  if (!saved || !areIntentsEqual(intent, quote.intent) || !areQuotesEqual(saved.quote, quote)) {
    return changed
  }
  if (isQuoteExpired(quote, store.nowMs()) || saved.expiresAtMs <= store.nowMs()) {
    return { code: 'expired', message: 'review', retry: 'newReview' }
  }
  const network = store.networks.get(intent.scope.chainId)
  const status = network?.status
  if (!network || !status?.available) return { code: 'unavailable', message: 'refresh', retry: 'readAgain' }
  const asset = network.assets.find(a => a.assetId === intent.assetId && a.chainId === status.chainId)
  if (!asset || (saved.assetDecimals !== undefined && asset.decimals !== saved.assetDecimals)) return changed
  if (intent.kind === 'shield') {
    const spender = status.shieldSpender
    if (spender?.chainId !== intent.scope.chainId || spender.value !== intent.spender.value) return changed
    if (!quote.approval) {
      const balances = store.publicStore.publicBalances.get(publicBalancesKey(
        intent.scope.walletId, intent.scope.chainId, intent.accountId,
      ))
      const token = balances?.tokens.find(t => t.balance.assetId === intent.assetId &&
        t.balance.chainId === intent.scope.chainId)
      if (token && !balances?.unavailable) {
        const allowance = currentAllowance(token, spender)
        if (!isCanonicalUInt(allowance) || BigInt(allowance) < BigInt(intent.units)) return changed
      }
    }
  } else {
    if (!store.readiness.getCapabilities().methods.includes(intent.method)) return changed
    const current = buildScopedResources(
      intent.scope, status.proofResources, additionalProofResourcesForIntent(intent),
    )
    if (quote.resources.length !== current.length || !current.every(req =>
      quote.resources.some(ref => ref.resourceId === req.resourceId && ref.version === req.version &&
        ref.scope.chainId === intent.scope.chainId && ref.scope.walletId === intent.scope.walletId),
    )) return changed
  }
  return null
}

// An approval is a separate effect. An absent transaction cannot establish a safe stop.
export function mayHaveBroadcast(store: ExecutionStore, op: MockOperationRecord): boolean {
  return op.broadcastAttempted === true ||
    ['submitting', 'pending', 'uncertain', 'completed', 'reversed'].includes(op.state) ||
    op.transactionIds.some(id => {
      const tx = store.transactions.get(id)
      return tx?.role !== 'approval' || tx.operationId !== op.operationId ||
        tx.scope.walletId !== op.quote.intent.scope.walletId ||
        tx.scope.chainId !== op.quote.intent.scope.chainId
    })
}

export function guardOperation(store: ExecutionStore, op: MockOperationRecord): SafeError | null {
  if (mayHaveBroadcast(store, op) ||
    ['cancelled', 'cancelling', 'failed', 'reviewRequired'].includes(op.state)) return conflict
  const error = checkQuote(store, op.quote.intent, op.quote)
  if (error?.code === 'expired' || error?.code === 'changed') {
    requireReview(store, op)
  }
  return error
}

export function requireReview(store: ExecutionStore, op: MockOperationRecord): void {
  if (op.state === 'reviewRequired' || mayHaveBroadcast(store, op)) return
  store.operations.set(op.operationId, updateOperationRecord(op, {
    state: 'reviewRequired', authorization: 'invalidated', clearProgress: true,
  }, store.nowUtc()))
  store.emitRefresh('operations')
}

// There is no replacement ID on the wire. Scope conflicts to a payment kind
// and asset within the same wallet and chain.
function samePaymentScope(a: Intent, b: Intent): boolean {
  return a.scope.walletId === b.scope.walletId && a.scope.chainId === b.scope.chainId &&
    a.assetId === b.assetId && a.kind === b.kind
}

export function invalidateOutstandingEstimates(store: ExecutionStore, intent: Intent) {
  const accepted = new Set(Array.from(store.operations.values(), op => op.quote.quoteId))
  for (const [id, record] of store.quotes) {
    if (!accepted.has(id) && samePaymentScope(intent, record.quote.intent)) store.quotes.delete(id)
  }
}

export function conflictsWithOutstandingWork(store: ExecutionStore, intent: Intent): boolean {
  for (const op of store.operations.values()) {
    const other = op.quote.intent
    if (!samePaymentScope(other, intent)) continue
    if (['reviewRequired', 'cancelling', 'submitting', 'uncertain'].includes(op.state) ||
        store.pendingBalanceReads.has(op.operationId)) return true
    if (!mayHaveBroadcast(store, op) && !['cancelled', 'failed'].includes(op.state) &&
        checkQuote(store, other, op.quote)) return true
  }
  return false
}
