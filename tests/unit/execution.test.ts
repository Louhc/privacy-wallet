import { describe, expect, it } from 'vitest'
import type { Intent, Quote, Scope } from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_GAS_ASSET_ID,
  SAMPLE_SHIELD_SPENDER,
  spenderAllowanceKey,
} from '../../src/backend/mock/fixtures/holdings'
import { createQuoteRecord } from '../../src/backend/mock/quotes'
import { updateOperationRecord } from '../../src/backend/mock/operations'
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
      applicability: 'restricted',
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
      applicability: 'restricted',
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
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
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
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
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

describe('RAILGUN quote terms, per-source debits, fee assets, ceilings, and purpose-specific consent (T132)', () => {
  it('binds broadcaster, fee asset, fee recipient, and separate private debits for mixed fee assets', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    const mixedIntent: Extract<Intent, { kind: 'transfer' }> = {
      ...makeTransferIntent('2000000', 'broadcaster'),
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
      senderVisibility: 'hidden',
    }
    const est = await client.estimateOperation({ intent: mixedIntent })
    expect(est.ok).toBe(true)
    if (!est.ok) throw new Error('Expected mixed-fee-asset broadcaster estimate')

    expect(est.result.broadcaster).toBeDefined()
    expect(est.result.broadcaster?.feeAssetId).toBe(SAMPLE_ASSET_SETH.assetId)
    expect(est.result.broadcaster?.feeRecipient).toBeDefined()
    expect(est.result.senderVisibility).toBe('hidden')

    const subFee = est.result.fees.find(fee => fee.category === 'submission')
    expect(subFee).toBeDefined()
    expect(subFee?.value.assetId).toBe(SAMPLE_ASSET_SETH.assetId)
    expect(subFee?.treatment).toBe('additional')
    expect(subFee?.payer).toEqual({ kind: 'privateBalance' })
    expect(subFee?.recipient).toEqual(est.result.broadcaster?.feeRecipient)

    // Mixed fee asset must NOT subtract from the SUSD payment net amount.
    expect(est.result.net).toEqual({
      chainId: SAMPLE_CHAIN_ID,
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '2000000',
    })

    // Per-source debits list SUSD and SETH separately under privateBalance.
    expect(est.result.debits).toEqual(expect.arrayContaining([
      {
        source: { kind: 'privateBalance' },
        value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '2000000' },
      },
      expect.objectContaining({
        source: { kind: 'privateBalance' },
        value: expect.objectContaining({
          chainId: SAMPLE_CHAIN_ID,
          assetId: SAMPLE_ASSET_SETH.assetId,
        }),
      }),
    ]))

    // Insufficient fee-token balance blocks the payment even when payment-token balance is ample.
    service.setPrivateBalances({
      walletId: FULL_SCOPE.walletId,
      chainId: FULL_SCOPE.chainId,
      eligibilityStatus: 'ready',
      assets: [
        {
          assetId: SAMPLE_ASSET_SUSD.assetId,
          spendable: '6000000',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
        },
        {
          assetId: SAMPLE_ASSET_SETH.assetId,
          spendable: '1',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
        },
      ],
      reservations: [],
      revision: 5n,
    })
    const shortFee = await client.estimateOperation({ intent: mixedIntent })
    expect(shortFee.ok).toBe(false)
    if (!shortFee.ok) expect(shortFee.error.code).toBe('insufficient')
  })

  it('removes fee subtraction by token equality and separates included vs additional debits by payer', () => {
    const nowMs = Date.parse('2026-12-13T12:00:00Z')
    const transferIntent = makeTransferIntent('3000000', 'broadcaster')

    // An additional fee denominated in the SAME asset must NOT reduce net; it adds to the payer's debit.
    const sameAssetAdditional = createQuoteRecord({
      quoteId: 'q-t132-same-additional',
      intent: transferIntent,
      nowMs,
      fees: [
        {
          category: 'submission',
          value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '100000' },
          payer: { kind: 'privateBalance' },
          treatment: 'additional',
          recipient: {
            kind: 'private',
            applicability: 'universal',
            value: 'sample-priv-addr-broadcaster',
          },
        },
      ],
    })
    expect('code' in sameAssetAdditional).toBe(false)
    if ('code' in sameAssetAdditional) throw new Error('Expected quote with same-asset additional fee')
    expect(sameAssetAdditional.quote.net.units).toBe('3000000')
    expect(sameAssetAdditional.quote.debits).toEqual([
      {
        source: { kind: 'privateBalance' },
        value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '3100000' },
      },
    ])

    // recipientNet keeps net equal to intent.units and increases funding debit for an included fee once.
    const recipientNetQuote = createQuoteRecord({
      quoteId: 'q-t132-recipient-net',
      intent: { ...transferIntent, amountMode: 'recipientNet' },
      nowMs,
      fees: [
        {
          category: 'protocol',
          value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7500' },
          payer: { kind: 'privateBalance' },
          treatment: 'included',
        },
      ],
    })
    expect('code' in recipientNetQuote).toBe(false)
    if ('code' in recipientNetQuote) throw new Error('Expected recipientNet quote')
    expect(recipientNetQuote.quote.amountMode).toBe('recipientNet')
    expect(recipientNetQuote.quote.net.units).toBe('3000000')
    expect(recipientNetQuote.quote.debits).toEqual([
      {
        source: { kind: 'privateBalance' },
        value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '3007500' },
      },
    ])
  })

  it('binds gas ceilings, allows non-gas protocol fees on Shield, and invalidates consent on changed deployment or fee recipient', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    // 1. Shield quote exposes gasTerms with ceiling and separate public account debits (token + gas ceiling).
    const shieldIntent = makeShieldIntent('5000000')
    const shieldEst = await client.estimateOperation({ intent: shieldIntent })
    expect(shieldEst.ok).toBe(true)
    if (!shieldEst.ok) throw new Error('Expected shield estimate')
    expect(shieldEst.result.gasTerms).toBeDefined()
    const maxGasCeiling = BigInt(shieldEst.result.gasTerms!.maxGasCeiling.units)
    const estimatedGas = BigInt(shieldEst.result.gasTerms!.estimatedGas.units)
    expect(maxGasCeiling).toBeGreaterThan(estimatedGas)

    const gasDebit = shieldEst.result.debits.find(
      debit => debit.source.kind === 'publicAccount' && debit.value.assetId === SAMPLE_GAS_ASSET_ID,
    )
    expect(gasDebit).toBeDefined()
    expect(gasDebit?.maxValue?.units).toBe(maxGasCeiling.toString())

    // Public gas between estimatedGas and maxGasCeiling must be rejected as insufficient.
    service.setPublicBalances({
      walletId: FULL_SCOPE.walletId,
      chainId: FULL_SCOPE.chainId,
      accountId: 'sample-acct-a',
      gas: {
        chainId: SAMPLE_CHAIN_ID,
        assetId: SAMPLE_GAS_ASSET_ID,
        units: (estimatedGas + 1n).toString(),
      },
      tokens: [
        {
          balance: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '25000000' },
          allowancesBySpender: { [spenderAllowanceKey(SAMPLE_SHIELD_SPENDER)]: '10000000' },
        },
      ],
      revision: 8n,
    })
    const shortCeiling = await client.createOperation(
      { intent: shieldIntent, confirmedQuote: shieldEst.result },
      { idempotencyKey: 't132-short-ceiling' },
    )
    expect(shortCeiling.ok).toBe(false)
    if (!shortCeiling.ok) expect(shortCeiling.error.code).toBe('insufficient')

    // Restore ample gas and verify a Shield quote with an included protocol fee (non-gas!) succeeds.
    service.setPublicBalances({
      walletId: FULL_SCOPE.walletId,
      chainId: FULL_SCOPE.chainId,
      accountId: 'sample-acct-a',
      gas: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '500000000000000000' },
      tokens: [
        {
          balance: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '25000000' },
          allowancesBySpender: { [spenderAllowanceKey(SAMPLE_SHIELD_SPENDER)]: '10000000' },
        },
      ],
      revision: 9n,
    })
    const protocolQuoteRec = createQuoteRecord({
      quoteId: 'quote-t132-shield-protocol',
      intent: shieldIntent,
      nowMs: runtime.nowMs(),
      deploymentId: SAMPLE_AVAILABLE_NETWORK_STATUS.deploymentId,
      currentAllowance: '10000000',
      fees: [
        {
          category: 'protocol',
          value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '12500' },
          payer: { kind: 'publicAccount', accountId: 'sample-acct-a' },
          treatment: 'included',
        },
        {
          category: 'gas',
          value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '210000000000000' },
          maxValue: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '300000000000000' },
          payer: { kind: 'publicAccount', accountId: 'sample-acct-a' },
          treatment: 'additional',
        },
      ],
    })
    if ('code' in protocolQuoteRec) throw new Error('Expected shield quote with protocol fee')
    expect(protocolQuoteRec.quote.net.units).toBe('4987500')
    service.setQuoteRecord(protocolQuoteRec)
    const createdWithProtocol = await client.createOperation(
      { intent: shieldIntent, confirmedQuote: protocolQuoteRec.quote },
      { idempotencyKey: 't132-shield-protocol-create' },
    )
    expect(createdWithProtocol.ok).toBe(true)

    // 2. Changed deploymentId on the same chainId invalidates an existing operation's consent & auth.
    if (!createdWithProtocol.ok) throw new Error('Expected created operation')
    expect((await client.authorizeOperation(
      {
        operationId: createdWithProtocol.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
      },
      { idempotencyKey: 't132-shield-protocol-auth' },
    )).ok).toBe(true)

    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      deploymentId: 'sample-railgun-deployment-1001-v2',
    })
    const blockedByDeployment = await client.submitOperation(
      { operationId: createdWithProtocol.result.operationId },
      { idempotencyKey: 't132-shield-protocol-submit' },
    )
    expect(blockedByDeployment.ok).toBe(false)
    if (!blockedByDeployment.ok) expect(blockedByDeployment.error.code).toBe('changed')
    const afterDeploy = await client.getOperation({ operationId: createdWithProtocol.result.operationId })
    expect(afterDeploy.ok && afterDeploy.result.state).toBe('reviewRequired')

    // 3. Changed broadcaster fee recipient invalidates quote creation and pending operations.
    service.setNetworkStatus(SAMPLE_CHAIN_ID, { ...SAMPLE_AVAILABLE_NETWORK_STATUS })
    const transferIntent = makeTransferIntent('1000000', 'broadcaster')
    const transferEst = await client.estimateOperation({ intent: transferIntent })
    expect(transferEst.ok).toBe(true)
    if (!transferEst.ok) throw new Error('Expected transfer estimate')
    expect(transferEst.result.broadcaster?.feeRecipient).toBeDefined()

    const alteredRecipientQuote: Quote = {
      ...structuredClone(transferEst.result),
      broadcaster: {
        ...structuredClone(transferEst.result.broadcaster!),
        feeRecipient: {
          kind: 'private',
          applicability: 'universal',
          value: 'sample-priv-addr-changed-broadcaster',
        },
      },
    }
    for (const ref of transferEst.result.resources) service.verifyArtifact(ref)
    const rejectedChangedRecipient = await client.createOperation(
      { intent: transferIntent, confirmedQuote: alteredRecipientQuote },
      { idempotencyKey: 't132-changed-recipient' },
    )
    expect(rejectedChangedRecipient.ok).toBe(false)
    if (!rejectedChangedRecipient.ok) expect(rejectedChangedRecipient.error.code).toBe('changed')

    // Rotating the active network broadcaster fee recipient invalidates an already-created operation.
    const createdTransfer = await client.createOperation(
      { intent: transferIntent, confirmedQuote: transferEst.result },
      { idempotencyKey: 't132-valid-broadcaster-create' },
    )
    expect(createdTransfer.ok).toBe(true)
    if (!createdTransfer.ok) throw new Error('Expected valid broadcaster transfer creation')
    service.setNetworkBroadcaster(SAMPLE_CHAIN_ID, {
      broadcasterId: transferEst.result.broadcaster!.broadcasterId,
      feeRecipient: {
        kind: 'private',
        applicability: 'universal',
        value: 'sample-priv-addr-rotated-broadcaster',
      },
    })
    const afterRotatedBroadcaster = await client.getOperation({
      operationId: createdTransfer.result.operationId,
    })
    expect(afterRotatedBroadcaster.ok && afterRotatedBroadcaster.result.state).toBe('reviewRequired')
  })

  it('enforces purpose-specific authorization per method and accepts whole-input holds larger than requested debits', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    prepareReadyScope(service)
    const client = createMockClient(service)

    // 1. Broadcaster transfer with whole-input holds > requested debits across BOTH payment + fee assets.
    const mixedIntent: Extract<Intent, { kind: 'transfer' }> = {
      ...makeTransferIntent('2000000', 'broadcaster'),
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
    }
    const mixedEst = await client.estimateOperation({ intent: mixedIntent })
    expect(mixedEst.ok).toBe(true)
    if (!mixedEst.ok) throw new Error('Expected mixed broadcaster estimate')
    for (const ref of mixedEst.result.resources) service.verifyArtifact(ref)
    const mixedCreated = await client.createOperation(
      { intent: mixedIntent, confirmedQuote: mixedEst.result },
      { idempotencyKey: 't132-mixed-create' },
    )
    expect(mixedCreated.ok).toBe(true)
    if (!mixedCreated.ok) throw new Error('Expected mixed broadcaster create')
    expect(mixedCreated.result.authorization.publicSign).toBe('notRequired')

    // Reserve whole inputs larger than exact debits (5 SUSD input for 2 SUSD send + 1000000000000000 SETH input for fee).
    const feeDebit = mixedEst.result.debits.find(d => d.value.assetId === SAMPLE_ASSET_SETH.assetId)!
    const wholeSusdHold = '5000000'
    const wholeSethHold = (BigInt(feeDebit.maxValue?.units ?? feeDebit.value.units) + 500000n).toString()
    expect(service.reservePrivateFunds(FULL_SCOPE, mixedCreated.result.operationId, SAMPLE_ASSET_SUSD.assetId, wholeSusdHold)).toBeNull()
    expect(service.reservePrivateFunds(FULL_SCOPE, mixedCreated.result.operationId, SAMPLE_ASSET_SETH.assetId, wholeSethHold)).toBeNull()
    service.setOperationRecord(updateOperationRecord(service.getOperationRecord(mixedCreated.result.operationId)!, {
      state: 'awaitingAuthorization',
      authorization: { privateSpend: 'pending', publicSign: 'notRequired', nextPurpose: 'privateSpend' },
      reserved: [
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: wholeSusdHold },
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: wholeSethHold },
      ],
    }, runtime.nowUtc()))

    // Broadcaster rejects publicSign purpose and succeeds with privateSpend.
    const wrongBroadcasterPurpose = await client.authorizeOperation(
      {
        operationId: mixedCreated.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
      },
      { idempotencyKey: 't132-broadcaster-wrong-purpose' },
    )
    expect(wrongBroadcasterPurpose.ok).toBe(false)
    if (!wrongBroadcasterPurpose.ok) expect(wrongBroadcasterPurpose.error.code).toBe('denied')

    const authBroadcaster = await client.authorizeOperation(
      {
        operationId: mixedCreated.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
      },
      { idempotencyKey: 't132-broadcaster-private-spend' },
    )
    expect(authBroadcaster.ok).toBe(true)
    if (!authBroadcaster.ok) throw new Error('Expected broadcaster privateSpend authorization')
    expect(authBroadcaster.result.state).toBe('ready')
    expect(authBroadcaster.result.authorization.publicSign).toBe('notRequired')

    // Submission succeeds even though whole-input holds exceed the exact requested debits.
    const submittedBroadcaster = await client.submitOperation(
      { operationId: mixedCreated.result.operationId },
      { idempotencyKey: 't132-broadcaster-submit' },
    )
    expect(submittedBroadcaster.ok).toBe(true)

    // 2. Self-Relay unshield requires BOTH privateSpend AND publicSign as separate authorizations.
    const selfRelayIntent = makeUnshieldIntent('1000000', 'selfRelay')
    const selfRelayEst = await client.estimateOperation({ intent: selfRelayIntent })
    expect(selfRelayEst.ok).toBe(true)
    if (!selfRelayEst.ok) throw new Error('Expected selfRelay estimate')
    for (const ref of selfRelayEst.result.resources) service.verifyArtifact(ref)
    const selfRelayCreated = await client.createOperation(
      { intent: selfRelayIntent, confirmedQuote: selfRelayEst.result },
      { idempotencyKey: 't132-selfrelay-create' },
    )
    expect(selfRelayCreated.ok).toBe(true)
    if (!selfRelayCreated.ok) throw new Error('Expected selfRelay create')

    // Whole-input hold of 1000000 (or remaining 1000000 spendable after 5000000 reserved above)
    expect(service.reservePrivateFunds(FULL_SCOPE, selfRelayCreated.result.operationId, SAMPLE_ASSET_SUSD.assetId, '1000000')).toBeNull()
    service.setOperationRecord(updateOperationRecord(service.getOperationRecord(selfRelayCreated.result.operationId)!, {
      state: 'awaitingAuthorization',
      authorization: { privateSpend: 'pending', publicSign: 'none', nextPurpose: 'privateSpend' },
      reserved: [{ chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '1000000' }],
    }, runtime.nowUtc()))

    // publicSign is rejected before privateSpend is granted.
    const prematurePublicSign = await client.authorizeOperation(
      {
        operationId: selfRelayCreated.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
      },
      { idempotencyKey: 't132-selfrelay-early-public' },
    )
    expect(prematurePublicSign.ok).toBe(false)

    // Granting privateSpend moves nextPurpose to publicSign; submit is STILL blocked.
    const privateSpendOk = await client.authorizeOperation(
      {
        operationId: selfRelayCreated.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
      },
      { idempotencyKey: 't132-selfrelay-private-spend' },
    )
    expect(privateSpendOk.ok).toBe(true)
    if (!privateSpendOk.ok) throw new Error('Expected selfRelay privateSpend auth')
    expect(privateSpendOk.result.state).toBe('awaitingAuthorization')
    expect(privateSpendOk.result.authorization.privateSpend).toBe('granted')
    expect(privateSpendOk.result.authorization.nextPurpose).toBe('publicSign')

    const prematureSubmit = await client.submitOperation(
      { operationId: selfRelayCreated.result.operationId },
      { idempotencyKey: 't132-selfrelay-early-submit' },
    )
    expect(prematureSubmit.ok).toBe(false)

    // Granting publicSign transitions to ready and allows submit.
    const publicSignOk = await client.authorizeOperation(
      {
        operationId: selfRelayCreated.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
      },
      { idempotencyKey: 't132-selfrelay-public-sign' },
    )
    expect(publicSignOk.ok).toBe(true)
    if (!publicSignOk.ok) throw new Error('Expected selfRelay publicSign auth')
    expect(publicSignOk.result.state).toBe('ready')
    expect(publicSignOk.result.authorization.publicSign).toBe('granted')

    const submittedSelfRelay = await client.submitOperation(
      { operationId: selfRelayCreated.result.operationId },
      { idempotencyKey: 't132-selfrelay-submit' },
    )
    expect(submittedSelfRelay.ok).toBe(true)
  })
})
