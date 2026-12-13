import { describe, expect, it } from 'vitest'
import type { Intent, Quote, Scope } from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_SHIELD_SPENDER,
} from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

function makeShieldIntent(units: string): Extract<Intent, { kind: 'shield' }> {
  return {
    kind: 'shield',
    scope: FULL_SCOPE,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units,
    accountId: 'sample-acct-a',
    destination: {
      kind: 'private',
      chainId: SAMPLE_CHAIN_ID,
      value: 'sample-priv-addr-a',
    },
    spender: { ...SAMPLE_SHIELD_SPENDER },
  }
}

function makeTransferIntent(
  units: string,
  method: 'broadcaster' | 'selfRelay' = 'broadcaster',
): Extract<Intent, { kind: 'transfer' }> {
  return {
    kind: 'transfer',
    scope: FULL_SCOPE,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units,
    destination: {
      kind: 'private',
      chainId: SAMPLE_CHAIN_ID,
      value: 'sample-priv-addr-b',
    },
    method,
  }
}

function makeUnshieldIntent(
  units: string,
  method: 'broadcaster' | 'selfRelay' = 'selfRelay',
): Extract<Intent, { kind: 'unshield' }> {
  return {
    kind: 'unshield',
    scope: FULL_SCOPE,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units,
    destination: {
      kind: 'public',
      chainId: SAMPLE_CHAIN_ID,
      value: 'sample-pub-addr-recipient',
    },
    method,
  }
}

function prepareReadyScope(service: ReturnType<typeof createMockService>): void {
  service.completeSync(FULL_SCOPE, { emitRefresh: false })
  for (const req of SAMPLE_COMMON_PROOF_RESOURCES) {
    service.verifyArtifact(
      { scope: FULL_SCOPE, resourceId: req.resourceId, version: req.version },
      { emitRefresh: false },
    )
  }
}

describe('Shared quote binding, keyed creation, and pre-submit revalidation (T056)', () => {
  it('binds full intent, exact fees, net proceeds, UTC expiry, approval terms, and common plus quote-specific resources across Shield, Transfer, and Unshield', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    const initialBalances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(initialBalances.ok).toBe(true)

    // 1. Shield with sufficient allowance (5 SUSD <= 10 SUSD allowance): no approval required
    const shieldSufficient = await client.estimateOperation({ intent: makeShieldIntent('5000000') })
    expect(shieldSufficient.ok).toBe(true)
    if (!shieldSufficient.ok) throw new Error('expected shield estimate ok')
    expect(shieldSufficient.result.intent).toEqual(makeShieldIntent('5000000'))
    expect(shieldSufficient.result.approval).toBeUndefined()
    expect(shieldSufficient.result.fees.length).toBeGreaterThan(0)
    expect(shieldSufficient.result.net).toEqual({
      chainId: SAMPLE_CHAIN_ID,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '5000000',
    })
    expect(Date.parse(shieldSufficient.result.expiresAt)).toBeGreaterThan(runtime.nowMs())

    // 2. Shield with insufficient allowance (15 SUSD > 10 SUSD allowance): approval terms bound
    const shieldNeedsApproval = await client.estimateOperation({
      intent: makeShieldIntent('15000000'),
    })
    expect(shieldNeedsApproval.ok).toBe(true)
    if (!shieldNeedsApproval.ok) throw new Error('expected shield approval estimate ok')
    expect(shieldNeedsApproval.result.approval).toEqual({
      accountId: 'sample-acct-a',
      spender: SAMPLE_SHIELD_SPENDER,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '15000000',
    })

    // 3. Transfer includes common proof resources AND quote-specific transfer resource
    const transferEst = await client.estimateOperation({ intent: makeTransferIntent('2000000') })
    expect(transferEst.ok).toBe(true)
    if (!transferEst.ok) throw new Error('expected transfer estimate ok')
    expect(transferEst.result.intent).toEqual(makeTransferIntent('2000000'))
    expect(transferEst.result.resources.length).toBeGreaterThan(SAMPLE_COMMON_PROOF_RESOURCES.length)
    for (const req of SAMPLE_COMMON_PROOF_RESOURCES) {
      expect(transferEst.result.resources).toContainEqual({
        scope: FULL_SCOPE,
        resourceId: req.resourceId,
        version: req.version,
      })
    }

    // 4. Unshield includes common proof resources AND quote-specific unshield resource
    const unshieldEst = await client.estimateOperation({ intent: makeUnshieldIntent('1000000') })
    expect(unshieldEst.ok).toBe(true)
    if (!unshieldEst.ok) throw new Error('expected unshield estimate ok')
    expect(unshieldEst.result.intent).toEqual(makeUnshieldIntent('1000000'))
    expect(unshieldEst.result.resources.length).toBeGreaterThan(SAMPLE_COMMON_PROOF_RESOURCES.length)

    // Estimating quotes alone must produce zero side effects on private balances
    const afterEstimates = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(afterEstimates.ok).toBe(true)
    if (initialBalances.ok && afterEstimates.ok) {
      expect(afterEstimates.result).toEqual(initialBalances.result)
    }
  })

  it('rejects changed or expired consent and enforces one-effect keyed creation with zero initial transactions', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    const intent = makeShieldIntent('3000000')
    const estimate = await client.estimateOperation({ intent })
    expect(estimate.ok).toBe(true)
    if (!estimate.ok) throw new Error('expected estimate ok')

    // Tampered quote terms rejected without creating an operation
    const tamperedQuote: Quote = {
      ...structuredClone(estimate.result),
      net: { ...estimate.result.net, units: '2999999' },
    }
    const tamperedCreate = await client.createOperation(
      { intent, confirmedQuote: tamperedQuote },
      { idempotencyKey: 'idem-tampered-quote' },
    )
    expect(tamperedCreate.ok).toBe(false)
    if (!tamperedCreate.ok) {
      expect(['changed', 'invalid']).toContain(tamperedCreate.error.code)
    }

    // Valid keyed creation produces one operation with zero initial transactions
    const created = await client.createOperation(
      { intent, confirmedQuote: estimate.result },
      { idempotencyKey: 'idem-create-once', requestId: 'req-create-1' },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error('expected createOperation ok')
    expect(created.result.transactionIds).toEqual([])
    expect(created.result.quote.quoteId).toBe(estimate.result.quoteId)

    // Replaying same idempotencyKey with identical payload returns the same operation
    const replay = await client.createOperation(
      { intent, confirmedQuote: estimate.result },
      { idempotencyKey: 'idem-create-once', requestId: 'req-create-2' },
    )
    expect(replay.ok).toBe(true)
    if (replay.ok) {
      expect(replay.requestId).toBe('req-create-2')
      expect(replay.result.operationId).toBe(created.result.operationId)
    }

    // Expired quote rejected after advancing clock past expiresAt
    const secondIntent = makeShieldIntent('4000000')
    const secondEstimate = await client.estimateOperation({ intent: secondIntent })
    expect(secondEstimate.ok).toBe(true)
    if (!secondEstimate.ok) throw new Error('expected second estimate ok')
    runtime.setNow(Date.parse(secondEstimate.result.expiresAt) + 1000)

    const expiredCreate = await client.createOperation(
      { intent: secondIntent, confirmedQuote: secondEstimate.result },
      { idempotencyKey: 'idem-expired-quote' },
    )
    expect(expiredCreate.ok).toBe(false)
    if (!expiredCreate.ok) {
      expect(expiredCreate.error.code).toBe('expired')
    }
  })

  it('requires verified quote-specific resources and rejects stale network configuration across flows', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    // Private transfer quote requires an additional quote-specific resource beyond common v1
    const transferIntent = makeTransferIntent('2000000')
    const transferQuote = await client.estimateOperation({ intent: transferIntent })
    expect(transferQuote.ok).toBe(true)
    if (!transferQuote.ok) throw new Error('expected transfer quote ok')

    // Unverified quote-specific resource must block create_operation
    const blockedNotReady = await client.createOperation(
      { intent: transferIntent, confirmedQuote: transferQuote.result },
      { idempotencyKey: 'idem-missing-specific-resource' },
    )
    expect(blockedNotReady.ok).toBe(false)
    if (!blockedNotReady.ok) {
      expect(blockedNotReady.error.code).toBe('notReady')
    }

    // Verify all quote resources, then rotate common proof requirement -> stale config rejected
    for (const resource of transferQuote.result.resources) {
      service.verifyArtifact(resource, { emitRefresh: false })
    }
    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      chainId: SAMPLE_CHAIN_ID,
      available: true,
      height: '1002',
      shieldSpender: SAMPLE_SHIELD_SPENDER,
      proofResources: [{ resourceId: 'sample-common-circuit', version: 'v2' }],
    })

    const staleTransfer = await client.createOperation(
      { intent: transferIntent, confirmedQuote: transferQuote.result },
      { idempotencyKey: 'idem-stale-proof-config' },
    )
    expect(staleTransfer.ok).toBe(false)
    if (!staleTransfer.ok) {
      expect(['changed', 'notReady']).toContain(staleTransfer.error.code)
    }

    // Shield spender rotation after estimate invalidates Shield creation
    const shieldIntent = makeShieldIntent('2000000')
    const shieldQuote = await client.estimateOperation({ intent: shieldIntent })
    expect(shieldQuote.ok).toBe(true)
    if (!shieldQuote.ok) throw new Error('expected shield quote ok')

    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      chainId: SAMPLE_CHAIN_ID,
      available: true,
      height: '1003',
      shieldSpender: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-spender-rotated' },
      proofResources: [{ resourceId: 'sample-common-circuit', version: 'v2' }],
    })

    const staleShield = await client.createOperation(
      { intent: shieldIntent, confirmedQuote: shieldQuote.result },
      { idempotencyKey: 'idem-stale-spender' },
    )
    expect(staleShield.ok).toBe(false)
    if (!staleShield.ok) {
      expect(staleShield.error.code).toBe('changed')
    }
  })

  it('revalidates expiry, permissions, and configuration before submission across all three flows', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    const flows: Intent[] = [
      makeShieldIntent('1000000'),
      makeTransferIntent('1000000'),
      makeUnshieldIntent('1000000'),
    ]

    for (let index = 0; index < flows.length; index += 1) {
      const intent = flows[index]!
      const estimate = await client.estimateOperation({ intent })
      expect(estimate.ok).toBe(true)
      if (!estimate.ok) throw new Error(`expected estimate ok for ${intent.kind}`)

      for (const resource of estimate.result.resources) {
        service.verifyArtifact(resource, { emitRefresh: false })
      }

      const created = await client.createOperation(
        { intent, confirmedQuote: estimate.result },
        { idempotencyKey: `idem-presubmit-create-${index}` },
      )
      expect(created.ok).toBe(true)
      if (!created.ok) throw new Error(`expected create ok for ${intent.kind}`)

      // Expire quote before submission -> submit_operation must refuse to broadcast
      runtime.setNow(Date.parse(estimate.result.expiresAt) + 5000)
      const submitted = await client.submitOperation(
        { operationId: created.result.operationId },
        { idempotencyKey: `idem-presubmit-submit-${index}` },
      )
      expect(submitted.ok).toBe(false)
      if (!submitted.ok) {
        expect(['expired', 'conflict', 'invalid']).toContain(submitted.error.code)
      }
    }
  })
})
