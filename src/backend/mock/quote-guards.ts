import type { Intent, Quote, SafeError } from '../client'
import type { ExecutionStore } from './execution'
import {
  invalidateOperationAuthorization,
  updateOperationRecord,
  type MockOperationRecord,
} from './operations'
import { currentAllowance, publicAccountKey, publicBalancesKey } from './public-balances'
import {
  additionalProofResourcesForIntent,
  areIntentsEqual,
  areQuotesEqual,
  buildScopedResources,
  doesWalletOwnPrivateAddress,
  isCanonicalUInt,
  isQuoteExpired,
} from './quotes'

export const changed: SafeError = { code: 'changed', message: 'review', retry: 'newReview' }
export const conflict: SafeError = { code: 'conflict', message: 'refresh', retry: 'reconcile' }

function areDestinationsEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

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
  if (quote.deploymentId !== status.deploymentId) return changed
  if (
    (intent.kind === 'shield' || intent.method === 'selfRelay' || quote.gasTerms !== undefined) &&
    (status.gasAsset.chainId !== status.chainId ||
      !isCanonicalUInt(status.gasAsset.decimals) ||
      BigInt(status.gasAsset.decimals) > 18n)
  ) {
    return changed
  }

  const asset = network.assets.find(a => a.assetId === intent.assetId && a.chainId === status.chainId)
  if (
    !asset ||
    (saved.assetDecimals !== undefined && asset.decimals !== saved.assetDecimals) ||
    (saved.assetContract !== undefined &&
      (asset.contract.chainId !== saved.assetContract.chainId ||
        asset.contract.value !== saved.assetContract.value))
  ) {
    return changed
  }

  if (status.limits) {
    const units = BigInt(intent.units)
    if (intent.kind === 'shield') {
      if (status.limits.minShieldUnits !== undefined && units < BigInt(status.limits.minShieldUnits)) {
        return changed
      }
      if (status.limits.maxShieldUnits !== undefined && units > BigInt(status.limits.maxShieldUnits)) {
        return changed
      }
    } else if (
      status.limits.maxPaymentUnits !== undefined &&
      units > BigInt(status.limits.maxPaymentUnits)
    ) {
      return changed
    }
  }

  const linkedAccount = store.publicStore.publicAccounts.get(
    publicAccountKey(intent.scope.walletId, intent.scope.chainId),
  )

  if (quote.gasTerms) {
    if (
      quote.gasTerms.estimatedGas.chainId !== status.chainId ||
      quote.gasTerms.estimatedGas.assetId !== status.gasAsset.assetId ||
      quote.gasTerms.maxGasCeiling.chainId !== status.chainId ||
      quote.gasTerms.maxGasCeiling.assetId !== status.gasAsset.assetId ||
      BigInt(quote.gasTerms.maxGasCeiling.units) < BigInt(quote.gasTerms.estimatedGas.units)
    ) {
      return changed
    }
    if (
      linkedAccount?.kind !== 'linked' ||
      linkedAccount.accountId !== quote.gasTerms.accountId
    ) {
      return changed
    }
  }

  for (const fee of quote.fees) {
    if (
      (fee.category === 'gas' || fee.category === 'approval') &&
      (fee.value.chainId !== status.chainId || fee.value.assetId !== status.gasAsset.assetId)
    ) {
      return changed
    }
  }

  if (intent.kind === 'shield') {
    const spender = status.shieldSpender
    if (spender?.chainId !== intent.scope.chainId || spender.value !== intent.spender.value) return changed
    if (linkedAccount?.kind !== 'linked' || linkedAccount.accountId !== intent.accountId) return changed
    if (linkedAccount.shieldPreparation === 'required') return changed
    const wallet = store.wallets.get(intent.scope.walletId)
    if (wallet && quote.beneficiary !== undefined) {
      const expectedBeneficiary = doesWalletOwnPrivateAddress(
        wallet.addresses,
        intent.destination,
        intent.scope.chainId,
      )
        ? 'self'
        : 'external'
      if (quote.beneficiary !== expectedBeneficiary) return changed
    }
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
    if (
      !store.readiness.getCapabilities().methods.includes(intent.method) ||
      !status.methods.includes(intent.method)
    ) {
      return changed
    }
    if (intent.kind === 'transfer') {
      if (
        intent.senderVisibility !== undefined &&
        (status.senderVisibility === undefined ||
          !status.senderVisibility.includes(intent.senderVisibility))
      ) {
        return changed
      }
      if (
        quote.senderVisibility !== undefined &&
        status.senderVisibility !== undefined &&
        !status.senderVisibility.includes(quote.senderVisibility)
      ) {
        return changed
      }
      if (
        intent.senderVisibility !== undefined &&
        intent.senderVisibility !== quote.senderVisibility
      ) {
        return changed
      }
    }
    if (intent.method === 'broadcaster') {
      if (!quote.broadcaster) return changed
      const activeBroadcaster = store.getBroadcaster(status.chainId)
      if (
        quote.broadcaster.broadcasterId !== activeBroadcaster.broadcasterId ||
        !areDestinationsEqual(quote.broadcaster.feeRecipient, activeBroadcaster.feeRecipient) ||
        !status.feeAssets.includes(quote.broadcaster.feeAssetId)
      ) {
        return changed
      }
      const feeAsset = network.assets.find(
        a => a.chainId === status.chainId && a.assetId === quote.broadcaster!.feeAssetId,
      )
      if (
        !feeAsset ||
        !isCanonicalUInt(feeAsset.decimals) ||
        BigInt(feeAsset.decimals) > 18n ||
        (saved.feeAssetDecimals !== undefined && feeAsset.decimals !== saved.feeAssetDecimals)
      ) {
        return changed
      }
      const configuredFeeUnits = activeBroadcaster.feeUnitsByAsset?.[quote.broadcaster.feeAssetId]
      for (const fee of quote.fees) {
        if (fee.category !== 'submission') continue
        if (fee.value.assetId !== quote.broadcaster.feeAssetId) return changed
        if (
          fee.recipient !== undefined &&
          !areDestinationsEqual(fee.recipient, activeBroadcaster.feeRecipient)
        ) {
          return changed
        }
        if (configuredFeeUnits !== undefined) {
          let expectedUnits = configuredFeeUnits
          if (
            quote.broadcaster.feeAssetId === intent.assetId &&
            quote.amountMode === 'fundingTotal'
          ) {
            const amount = BigInt(intent.units)
            const cap = BigInt(configuredFeeUnits)
            expectedUnits = (amount > 1n ? (amount > cap ? cap : amount - 1n) : 0n).toString()
          }
          if (fee.value.units !== expectedUnits) return changed
        }
      }
    } else if (quote.broadcaster !== undefined) {
      return changed
    }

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
    state: 'reviewRequired',
    authorization: invalidateOperationAuthorization(op.quote),
    clearProgress: true,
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
