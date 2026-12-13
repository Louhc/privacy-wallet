import { describe, expect, it, vi } from 'vitest'
import { createWriteCoordinator, type Intent, type Operation, type Progress, type Scope } from '../../src/backend/client'
import { createPaymentRecovery } from '../../src/session/recovery'
import { createOperationRefresh } from '../../src/session/refresh'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_GAS_ASSET_ID,
  spenderAllowanceKey,
  SAMPLE_SHIELD_SPENDER,
} from '../../src/backend/mock/fixtures/holdings'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

const VIEW_ONLY_SCOPE: Scope = {
  walletId: SAMPLE_VIEW_ONLY_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

const UNIVERSAL_RECIPIENT = {
  kind: 'private' as const,
  applicability: 'universal' as const,
  value: '0zk1sample-universal-recipient',
}

const PUBLIC_RECIPIENT = {
  kind: 'public' as const,
  chainId: SAMPLE_CHAIN_ID,
  value: 'sample-pub-addr-recipient',
}

function makeTransferIntent(
  overrides?: Partial<Extract<Intent, { kind: 'transfer' }>>,
): Extract<Intent, { kind: 'transfer' }> {
  return {
    kind: 'transfer',
    scope: FULL_SCOPE,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units: '3000000',
    destination: UNIVERSAL_RECIPIENT,
    method: 'selfRelay',
    senderVisibility: 'hidden',
    ...overrides,
  }
}

function makeUnshieldIntent(
  overrides?: Partial<Extract<Intent, { kind: 'unshield' }>>,
): Extract<Intent, { kind: 'unshield' }> {
  return {
    kind: 'unshield',
    scope: FULL_SCOPE,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units: '3000000',
    destination: PUBLIC_RECIPIENT,
    method: 'selfRelay',
    ...overrides,
  }
}

function setupReadyWallet(options?: {
  susdInputs?: { inputId: string; units: string }[]
  sethInputs?: { inputId: string; units: string }[]
  broadcasterFeeByAsset?: Record<string, string>
  unlinkPublicAccount?: boolean
}) {
  const runtime = createMockRuntime()
  const service = createMockService({
    runtime,
    seed: {
      operations: [],
      transactions: [],
    },
  })

  const susdInputs = options?.susdInputs ?? [{ inputId: 'secret-note-susd-10', units: '10000000' }]
  const sethInputs = options?.sethInputs ?? [
    { inputId: 'secret-note-seth-1', units: '1000000000000000' },
  ]
  const sumUnits = (items: { units: string }[]) =>
    items.reduce((acc, item) => acc + BigInt(item.units), 0n).toString()

  service.setPrivateBalances({
    walletId: FULL_SCOPE.walletId,
    chainId: FULL_SCOPE.chainId,
    eligibilityStatus: 'ready',
    assets: [
      {
        assetId: SAMPLE_ASSET_SUSD.assetId,
        spendable: sumUnits(susdInputs),
        incoming: '0',
        pendingDeposit: '0',
        reserved: '0',
        ineligible: '0',
        inputs: susdInputs,
      },
      {
        assetId: SAMPLE_ASSET_SETH.assetId,
        spendable: sumUnits(sethInputs),
        incoming: '0',
        pendingDeposit: '0',
        reserved: '0',
        ineligible: '0',
        inputs: sethInputs,
      },
    ],
    reservations: [],
    revision: 1n,
  })

  if (options?.unlinkPublicAccount) {
    service.setPublicAccount(FULL_SCOPE.walletId, FULL_SCOPE.chainId, { kind: 'absent' })
  }

  if (options?.broadcasterFeeByAsset) {
    const current = service.getNetworkBroadcaster(SAMPLE_CHAIN_ID)
    service.setNetworkBroadcaster(SAMPLE_CHAIN_ID, {
      ...current,
      feeUnitsByAsset: options.broadcasterFeeByAsset,
    })
  }

  service.completeSync(FULL_SCOPE, { emitRefresh: false })
  for (const req of SAMPLE_COMMON_PROOF_RESOURCES) {
    service.verifyArtifact(
      { scope: FULL_SCOPE, resourceId: req.resourceId, version: req.version },
      { emitRefresh: false },
    )
  }

  const client = createMockClient(service)
  let seq = 0
  const key = () => ({ idempotencyKey: `priv-spend-${++seq}` })

  async function estimateAndCreate(intent: Intent): Promise<Operation> {
    const est = await client.estimateOperation({ intent })
    if (!est.ok) throw new Error(`estimateOperation failed: ${est.error.code}`)
    for (const ref of est.result.resources) {
      service.verifyArtifact(ref, { emitRefresh: false })
    }
    const created = await client.createOperation({ intent, confirmedQuote: est.result }, key())
    if (!created.ok) throw new Error(`createOperation failed: ${created.error.code}`)
    return created.result
  }

  return { runtime, service, client, key, estimateAndCreate }
}

describe('Private spend service transitions (T081 / T084)', () => {
  it('reserves one whole 10-unit input when paying 3 without fees, leaving 0 spendable and 7 unavailable change with zero internal note leakage', async () => {
    const { service, client, key } = setupReadyWallet({
      susdInputs: [{ inputId: 'secret-note-only-10', units: '10000000' }],
    })

    const intent = makeTransferIntent({ units: '3000000', method: 'selfRelay' })

    // Estimate previews whole-input hold (10) and expected change (7) with zero mutations.
    const estimate = await client.estimateOperation({ intent })
    expect(estimate.ok).toBe(true)
    if (!estimate.ok) throw new Error('expected estimate ok')
    expect(estimate.result.net.units).toBe('3000000')
    expect(estimate.result.estimatedHolds).toEqual([
      { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '10000000' },
    ])
    expect(estimate.result.expectedChange).toEqual([
      { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
    ])

    for (const ref of estimate.result.resources) {
      service.verifyArtifact(ref, { emitRefresh: false })
    }

    const created = await client.createOperation({ intent, confirmedQuote: estimate.result }, key())
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error('expected create ok')
    expect(created.result.reserved).toEqual([])

    const spentAuth = await client.authorizeOperation(
      {
        operationId: created.result.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
      },
      key(),
    )
    expect(spentAuth.ok).toBe(true)

    const frames: Progress[] = []
    service.setProvingProgressSteps(created.result.operationId, [
      { stage: 'proving', sequence: '1', percent: 25 },
      { stage: 'proving', sequence: '2', percent: 80 },
    ])

    const proving = await client.startProving(
      { operationId: created.result.operationId },
      { ...key(), onProgress: frame => frames.push(frame) },
    )
    expect(proving.ok).toBe(true)
    if (!proving.ok) throw new Error('expected startProving ok')

    expect(proving.result.state).toBe('proving')
    expect(proving.result.allowedNext).toEqual(['cancel', 'refresh'])
    expect(proving.result.reserved).toEqual([
      { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '10000000' },
    ])
    expect(proving.result.expectedChange).toEqual([
      { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
    ])
    expect(proving.result.proofCount).toBe('1')
    expect(frames.length).toBeGreaterThanOrEqual(2)

    const balances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balances.ok).toBe(true)
    if (!balances.ok) throw new Error('expected balances ok')
    const susd = balances.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
    expect(susd.spendable).toBe('0')
    expect(susd.reserved).toBe('10000000')
    expect(susd.incoming).toBe('0')
    expect(susd.ineligible).toBe('0')

    // Internal note/input IDs must never leak across IPC messages.
    expect(JSON.stringify(proving.result)).not.toContain('secret-note-only-10')
    expect(JSON.stringify(balances.result)).not.toContain('secret-note-only-10')
  })

  it('prevents competing spends from double-reserving the same input and keeps multi-asset reservations atomic', async () => {
    // 1. Two competing operations created against a single 10-unit input: only the first proves.
    const { client, key, estimateAndCreate } = setupReadyWallet({
      susdInputs: [{ inputId: 'note-10', units: '10000000' }],
    })

    const op1 = await estimateAndCreate(makeTransferIntent({ units: '3000000', method: 'selfRelay' }))
    const op2 = await estimateAndCreate(makeUnshieldIntent({ units: '3000000', method: 'selfRelay' }))

    expect(
      (
        await client.authorizeOperation(
          { operationId: op1.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
          key(),
        )
      ).ok,
    ).toBe(true)
    expect(
      (
        await client.authorizeOperation(
          { operationId: op2.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
          key(),
        )
      ).ok,
    ).toBe(true)

    const prove1 = await client.startProving({ operationId: op1.operationId }, key())
    expect(prove1.ok).toBe(true)

    // Competing spend cannot share the held 10-unit input or spend its 7-unit expected change.
    const prove2 = await client.startProving({ operationId: op2.operationId }, key())
    expect(prove2.ok).toBe(false)
    if (!prove2.ok) expect(prove2.error.code).toBe('insufficient')

    const newEstimate = await client.estimateOperation({
      intent: makeTransferIntent({ units: '7000000', method: 'selfRelay' }),
    })
    expect(newEstimate.ok).toBe(false)
    if (!newEstimate.ok) expect(newEstimate.error.code).toBe('insufficient')

    // 2. Two distinct inputs [6, 6] allow two non-competing spends (3 and 4) and block a third.
    const split = setupReadyWallet({
      susdInputs: [
        { inputId: 'note-a-6', units: '6000000' },
        { inputId: 'note-b-6', units: '6000000' },
      ],
    })
    const first = await split.estimateAndCreate(makeTransferIntent({ units: '3000000', method: 'selfRelay' }))
    await split.client.authorizeOperation(
      { operationId: first.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      split.key(),
    )
    const firstProve = await split.client.startProving({ operationId: first.operationId }, split.key())
    expect(firstProve.ok).toBe(true)
    if (firstProve.ok) {
      expect(firstProve.result.reserved[0]?.units).toBe('6000000')
      expect(firstProve.result.expectedChange?.[0]?.units).toBe('3000000')
    }

    const second = await split.estimateAndCreate(makeUnshieldIntent({ units: '4000000', method: 'selfRelay' }))
    await split.client.authorizeOperation(
      { operationId: second.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      split.key(),
    )
    const secondProve = await split.client.startProving({ operationId: second.operationId }, split.key())
    expect(secondProve.ok).toBe(true)
    if (secondProve.ok) {
      expect(secondProve.result.reserved[0]?.units).toBe('6000000')
      expect(secondProve.result.expectedChange?.[0]?.units).toBe('2000000')
    }

    const afterTwo = await split.client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(afterTwo.ok).toBe(true)
    if (afterTwo.ok) {
      const row = afterTwo.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      expect(row.spendable).toBe('0')
      expect(row.reserved).toBe('12000000')
    }

    // 3. Atomic multi-asset failure: if separate fee asset input is already taken, payment input MUST NOT be reserved.
    const atomic = setupReadyWallet({
      susdInputs: [{ inputId: 'susd-10', units: '10000000' }],
      sethInputs: [{ inputId: 'seth-fee-1', units: '600000000000000' }],
      broadcasterFeeByAsset: { [SAMPLE_ASSET_SETH.assetId]: '500000000000000' },
    })
    const mixedOp = await atomic.estimateAndCreate(
      makeTransferIntent({
        units: '3000000',
        method: 'broadcaster',
        feeAssetId: SAMPLE_ASSET_SETH.assetId,
      }),
    )
    await atomic.client.authorizeOperation(
      { operationId: mixedOp.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      atomic.key(),
    )

    // Consume the only SETH fee input via a competing unshield before mixedOp starts proving.
    const competingFee = await atomic.estimateAndCreate(
      makeUnshieldIntent({
        assetId: SAMPLE_ASSET_SETH.assetId,
        units: '400000000000000',
        method: 'selfRelay',
      }),
    )
    await atomic.client.authorizeOperation(
      { operationId: competingFee.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      atomic.key(),
    )
    expect((await atomic.client.startProving({ operationId: competingFee.operationId }, atomic.key())).ok).toBe(true)

    const failedMixedProve = await atomic.client.startProving({ operationId: mixedOp.operationId }, atomic.key())
    expect(failedMixedProve.ok).toBe(false)
    if (!failedMixedProve.ok) expect(failedMixedProve.error.code).toBe('insufficient')

    // SUSD must remain completely unreserved because reservation failed atomically.
    const atomicBalances = await atomic.client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(atomicBalances.ok).toBe(true)
    if (atomicBalances.ok) {
      const susd = atomicBalances.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      expect(susd.spendable).toBe('10000000')
      expect(susd.reserved).toBe('0')
    }
  })

  it('reserves separate whole fee inputs atomically for Broadcaster without a linked public signer and releases both on confirmed cancel', async () => {
    const { service, client, key, estimateAndCreate } = setupReadyWallet({
      susdInputs: [{ inputId: 'susd-10', units: '10000000' }],
      sethInputs: [{ inputId: 'seth-1', units: '1000000000000000' }],
      broadcasterFeeByAsset: { [SAMPLE_ASSET_SETH.assetId]: '500000000000000' },
      unlinkPublicAccount: true,
    })

    const intent = makeTransferIntent({
      units: '3000000',
      method: 'broadcaster',
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
    })

    const op = await estimateAndCreate(intent)
    expect(op.authorization.publicSign).toBe('notRequired')

    const auth = await client.authorizeOperation(
      { operationId: op.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      key(),
    )
    expect(auth.ok).toBe(true)

    const proving = await client.startProving({ operationId: op.operationId }, key())
    expect(proving.ok).toBe(true)
    if (!proving.ok) throw new Error('expected mixed broadcaster proving ok')

    expect(proving.result.reserved).toEqual(
      expect.arrayContaining([
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '10000000' },
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: '1000000000000000' },
      ]),
    )
    expect(proving.result.expectedChange).toEqual(
      expect.arrayContaining([
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: '500000000000000' },
      ]),
    )
    expect(proving.result.proofCount).toBe('2')

    const duringProve = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(duringProve.ok).toBe(true)
    if (duringProve.ok) {
      expect(duringProve.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)?.reserved).toBe('10000000')
      expect(duringProve.result.assets.find(a => a.assetId === SAMPLE_ASSET_SETH.assetId)?.reserved).toBe('1000000000000000')
    }

    // Cancelling before broadcast releases BOTH whole inputs atomically.
    const cancelled = await client.cancelOperation({ operationId: op.operationId }, key())
    expect(cancelled.ok).toBe(true)
    if (cancelled.ok) {
      expect(cancelled.result.state).toBe('cancelled')
      expect(cancelled.result.reserved).toEqual([])
    }

    const afterCancel = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(afterCancel.ok).toBe(true)
    if (afterCancel.ok) {
      const susd = afterCancel.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      const seth = afterCancel.result.assets.find(a => a.assetId === SAMPLE_ASSET_SETH.assetId)!
      expect(susd.spendable).toBe('10000000')
      expect(susd.reserved).toBe('0')
      expect(seth.spendable).toBe('1000000000000000')
      expect(seth.reserved).toBe('0')
    }

    // Complete a second Broadcaster payment end-to-end without any linked public account/signer.
    const op2 = await estimateAndCreate(intent)
    await client.authorizeOperation(
      { operationId: op2.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      key(),
    )
    expect((await client.startProving({ operationId: op2.operationId }, key())).ok).toBe(true)
    const proved = service.completeProving(op2.operationId)
    expect('code' in proved).toBe(false)
    if (!('code' in proved)) {
      expect(proved.state).toBe('ready')
      expect(proved.authorization.publicSign).toBe('notRequired')
    }
    const submitted = await client.submitOperation({ operationId: op2.operationId }, key())
    expect(submitted.ok).toBe(true)
    if (submitted.ok) {
      expect(submitted.result.state).toBe('pending')
      expect(submitted.result.transactionIds).toHaveLength(1)
    }
  })

  it('keeps expected change unavailable across proving, submission, and ineligible settlement until the service reports it eligible', async () => {
    const { service, client, key, estimateAndCreate } = setupReadyWallet({
      susdInputs: [{ inputId: 'note-10', units: '10000000' }],
    })

    const op = await estimateAndCreate(makeTransferIntent({ units: '3000000', method: 'selfRelay' }))
    await client.authorizeOperation(
      { operationId: op.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      key(),
    )
    expect((await client.startProving({ operationId: op.operationId }, key())).ok).toBe(true)
    expect('code' in service.completeProving(op.operationId)).toBe(false)
    expect(
      (
        await client.authorizeOperation(
          { operationId: op.operationId, authorizationInteraction: { kind: 'sample', purpose: 'publicSign' } },
          key(),
        )
      ).ok,
    ).toBe(true)
    const submitted = await client.submitOperation({ operationId: op.operationId }, key())
    expect(submitted.ok).toBe(true)

    // While pending on-chain: 10 stays reserved, 0 spendable, cannot spend expected 7 change.
    const pendingAttempt = await client.estimateOperation({
      intent: makeTransferIntent({ units: '1000000', method: 'selfRelay' }),
    })
    expect(pendingAttempt.ok).toBe(false)
    if (!pendingAttempt.ok) expect(pendingAttempt.error.code).toBe('insufficient')

    // Settled on-chain (confirmed) BEFORE change PPOI eligibility is ready: change stays unavailable!
    const settledIneligible = service.settlePrivateSpend(op.operationId, 'confirmed', {
      changeEligible: false,
      changeBucket: 'ineligible',
    })
    expect('code' in settledIneligible).toBe(false)

    const balWhileIneligible = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balWhileIneligible.ok).toBe(true)
    if (balWhileIneligible.ok) {
      const susd = balWhileIneligible.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      expect(susd.spendable).toBe('0')
      expect(susd.reserved).toBe('0')
      expect(susd.ineligible).toBe('7000000')
    }

    const attemptBeforeEligible = await client.estimateOperation({
      intent: makeTransferIntent({ units: '7000000', method: 'selfRelay' }),
    })
    expect(attemptBeforeEligible.ok).toBe(false)
    if (!attemptBeforeEligible.ok) expect(attemptBeforeEligible.error.code).toBe('insufficient')

    // Once service reports the 7-unit change eligible, it becomes spendable.
    expect(service.markChangeEligible(FULL_SCOPE, op.operationId)).toBe(true)

    const balAfterEligible = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balAfterEligible.ok).toBe(true)
    if (balAfterEligible.ok) {
      const susd = balAfterEligible.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      expect(susd.spendable).toBe('7000000')
      expect(susd.ineligible).toBe('0')
    }

    const spendChange = await client.estimateOperation({
      intent: makeTransferIntent({ units: '7000000', method: 'selfRelay' }),
    })
    expect(spendChange.ok).toBe(true)
  })

  it('blocks private spending on PPOI eligibility failures, non-ready sync, and unverified common or quote-specific resources', async () => {
    // 1. PPOI eligibility degraded/checking/unavailable blocks even when sync is ready & artifacts verified.
    const { service, client, key, estimateAndCreate } = setupReadyWallet()
    const intent = makeTransferIntent({ units: '3000000', method: 'selfRelay' })

    service.setSyncState(FULL_SCOPE, { stage: 'ready', eligibilityStage: 'checking' })
    const estChecking = await client.estimateOperation({ intent })
    expect(estChecking.ok).toBe(false)
    if (!estChecking.ok) expect(estChecking.error.code).toBe('notReady')

    service.setSyncState(FULL_SCOPE, { stage: 'ready', eligibilityStage: 'ready' })
    const op = await estimateAndCreate(intent)
    await client.authorizeOperation(
      { operationId: op.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      key(),
    )

    // Degrade PPOI eligibility right before start_proving.
    service.setSyncState(FULL_SCOPE, { stage: 'ready', eligibilityStage: 'degraded' })
    const proveDegraded = await client.startProving({ operationId: op.operationId }, key())
    expect(proveDegraded.ok).toBe(false)
    if (!proveDegraded.ok) expect(proveDegraded.error.code).toBe('notReady')

    // Restore eligibility, start proving, then degrade sync (even with current === target in stale stage).
    service.setSyncState(FULL_SCOPE, { stage: 'ready', eligibilityStage: 'ready' })
    expect((await client.startProving({ operationId: op.operationId }, key())).ok).toBe(true)

    service.setSyncState(FULL_SCOPE, { stage: 'stale', current: '1000', target: '1000', eligibilityStage: 'ready' })
    const completeStale = service.completeProving(op.operationId)
    expect('code' in completeStale).toBe(true)
    if ('code' in completeStale) expect(completeStale.code).toBe('notReady')

    // Restore sync, then fail the quote-specific circuit artifact during proof.
    service.completeSync(FULL_SCOPE, { emitRefresh: false })
    const specificResource = op.quote.resources.find(
      r => !SAMPLE_COMMON_PROOF_RESOURCES.some(c => c.resourceId === r.resourceId),
    )!
    service.failArtifact(specificResource, true, { emitRefresh: false })
    const completeMissingRes = service.completeProving(op.operationId)
    expect('code' in completeMissingRes).toBe(true)
    if ('code' in completeMissingRes) expect(completeMissingRes.code).toBe('notReady')

    // Verify ineligible funds (e.g. shieldBlocked / missingInternalProof) cannot fund a spend.
    const ineligibleSetup = setupReadyWallet({ susdInputs: [] })
    ineligibleSetup.service.setPrivateBalances({
      walletId: FULL_SCOPE.walletId,
      chainId: FULL_SCOPE.chainId,
      eligibilityStatus: 'ready',
      assets: [
        {
          assetId: SAMPLE_ASSET_SUSD.assetId,
          spendable: '0',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
          ineligible: '10000000',
          eligibility: [{ bucket: 'ineligible', reason: 'missingInternalProof', units: '10000000' }],
          inputs: [],
        },
      ],
      reservations: [],
      revision: 2n,
    })
    const estIneligible = await ineligibleSetup.client.estimateOperation({ intent })
    expect(estIneligible.ok).toBe(false)
    if (!estIneligible.ok) expect(estIneligible.error.code).toBe('insufficient')
  })

  it('denies private spending for a view-only wallet even when a public signer is linked and public permissions exist', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime, seed: { operations: [], transactions: [] } })

    // Attach a linked public account with an active signer and ample gas to the view-only wallet.
    service.setPublicAccount(VIEW_ONLY_SCOPE.walletId, VIEW_ONLY_SCOPE.chainId, {
      kind: 'linked',
      accountId: 'sample-acct-view-only',
      address: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-view-only' },
      signerAvailable: true,
      shieldPreparation: 'notRequired',
    })
    service.setPublicBalances({
      walletId: VIEW_ONLY_SCOPE.walletId,
      chainId: VIEW_ONLY_SCOPE.chainId,
      accountId: 'sample-acct-view-only',
      gas: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '500000000000000000' },
      tokens: [
        {
          balance: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '25000000' },
          allowancesBySpender: { [spenderAllowanceKey(SAMPLE_SHIELD_SPENDER)]: '10000000' },
        },
      ],
      revision: 1n,
    })
    service.setPrivateBalances({
      walletId: VIEW_ONLY_SCOPE.walletId,
      chainId: VIEW_ONLY_SCOPE.chainId,
      eligibilityStatus: 'ready',
      assets: [
        {
          assetId: SAMPLE_ASSET_SUSD.assetId,
          spendable: '10000000',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
          inputs: [{ inputId: 'vo-note-10', units: '10000000' }],
        },
      ],
      reservations: [],
      revision: 1n,
    })
    // Even with Shield + public authorization permissions, view-only lacks private spend authority.
    service.setWalletPermissions(VIEW_ONLY_SCOPE.walletId, [
      'view',
      'receive',
      'shield',
      'approve',
      'authorize',
      'submit',
      'sync',
    ])
    service.completeSync(VIEW_ONLY_SCOPE, { emitRefresh: false })
    for (const req of SAMPLE_COMMON_PROOF_RESOURCES) {
      service.verifyArtifact({ scope: VIEW_ONLY_SCOPE, resourceId: req.resourceId, version: req.version })
    }

    const client = createMockClient(service)

    const transferDenied = await client.estimateOperation({
      intent: makeTransferIntent({ scope: VIEW_ONLY_SCOPE, method: 'selfRelay' }),
    })
    expect(transferDenied.ok).toBe(false)
    if (!transferDenied.ok) expect(transferDenied.error.code).toBe('denied')

    const unshieldDenied = await client.estimateOperation({
      intent: makeUnshieldIntent({ scope: VIEW_ONLY_SCOPE, method: 'broadcaster' }),
    })
    expect(unshieldDenied.ok).toBe(false)
    if (!unshieldDenied.ok) expect(unshieldDenied.error.code).toBe('denied')

    // Also when capabilities.privateSpending is 'unavailable' despite publicSigning: 'simulated'.
    const full = setupReadyWallet()
    const caps = full.service.getCapabilitiesSnapshot()
    full.service.setCapabilities({ ...caps, privateSpending: 'unavailable', publicSigning: 'simulated' })
    const capBlocked = await full.client.estimateOperation({
      intent: makeTransferIntent({ method: 'selfRelay' }),
    })
    expect(capBlocked.ok).toBe(false)
    if (!capBlocked.ok) expect(capBlocked.error.code).toBe('unavailable')
  })

  it('requires spending authorization before proving and blocks proof when spending authorization is missing or declined', async () => {
    const { service, client, key, estimateAndCreate } = setupReadyWallet()
    const intent = makeTransferIntent({ units: '3000000', method: 'broadcaster' })

    const created = await estimateAndCreate(intent)
    expect(created.state).toBe('created')
    expect(created.allowedNext).toEqual(['authorize', 'cancel', 'refresh'])
    expect(created.authorization).toEqual({
      privateSpend: 'none',
      publicSign: 'notRequired',
      nextPurpose: 'privateSpend',
    })

    // Calling start_proving before privateSpend authorization MUST fail and reserve nothing.
    const prematureProve = await client.startProving({ operationId: created.operationId }, key())
    expect(prematureProve.ok).toBe(false)
    if (!prematureProve.ok) expect(['denied', 'conflict']).toContain(prematureProve.error.code)

    const balancesAfterPremature = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balancesAfterPremature.ok).toBe(true)
    if (balancesAfterPremature.ok) {
      const susd = balancesAfterPremature.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      expect(susd.spendable).toBe('10000000')
      expect(susd.reserved).toBe('0')
    }

    // Declining privateSpend authorization blocks proving and reserves nothing.
    service.setNextAuthorizationOutcome('declined')
    const declinedAuth = await client.authorizeOperation(
      {
        operationId: created.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
      },
      key(),
    )
    expect(declinedAuth.ok).toBe(false)
    if (!declinedAuth.ok) expect(declinedAuth.error.code).toBe('declined')

    const afterDecline = await client.getOperation({ operationId: created.operationId })
    expect(afterDecline.ok).toBe(true)
    if (afterDecline.ok) {
      expect(afterDecline.result.authorization.privateSpend).toBe('declined')
      expect(afterDecline.result.allowedNext).not.toContain('prove')
      expect(afterDecline.result.allowedNext).not.toContain('submit')
      expect(afterDecline.result.reserved).toEqual([])
    }

    const proveAfterDecline = await client.startProving({ operationId: created.operationId }, key())
    expect(proveAfterDecline.ok).toBe(false)
  })

  it('separates post-proof public self-relay signing from private spending authorization and Broadcaster submission', async () => {
    const { service, client, key, estimateAndCreate } = setupReadyWallet()
    const intent = makeUnshieldIntent({ units: '3000000', method: 'selfRelay' })

    const created = await estimateAndCreate(intent)
    expect(created.authorization).toEqual({
      privateSpend: 'none',
      publicSign: 'none',
      nextPurpose: 'privateSpend',
    })

    // Cannot request publicSign before privateSpend and proof.
    const earlyPublicSign = await client.authorizeOperation(
      {
        operationId: created.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
      },
      key(),
    )
    expect(earlyPublicSign.ok).toBe(false)
    if (!earlyPublicSign.ok) expect(earlyPublicSign.error.code).toBe('denied')

    // Step 1: Grant privateSpend authorization -> enables 'prove', does not yet reserve or enable submit.
    const spendAuth = await client.authorizeOperation(
      {
        operationId: created.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
      },
      key(),
    )
    expect(spendAuth.ok).toBe(true)
    if (!spendAuth.ok) throw new Error('expected privateSpend auth ok')
    expect(spendAuth.result.state).toBe('created')
    expect(spendAuth.result.allowedNext).toEqual(['prove', 'cancel', 'refresh'])
    expect(spendAuth.result.authorization).toEqual({
      privateSpend: 'granted',
      publicSign: 'none',
    })

    // Step 2: Start proving -> holds whole 10-unit input.
    const proving = await client.startProving({ operationId: created.operationId }, key())
    expect(proving.ok).toBe(true)

    // Step 3: Completing proof for selfRelay transitions to awaitingAuthorization(publicSign), NOT ready!
    const afterProof = service.completeProving(created.operationId)
    expect('code' in afterProof).toBe(false)
    if ('code' in afterProof) throw new Error('expected completeProving ok')
    expect(afterProof.state).toBe('awaitingAuthorization')
    expect(afterProof.allowedNext).toEqual(['authorize', 'cancel', 'refresh'])
    expect(afterProof.authorization).toEqual({
      privateSpend: 'granted',
      publicSign: 'pending',
      nextPurpose: 'publicSign',
    })

    // Submission MUST stay blocked until publicSign is separately granted.
    const prematureSubmit = await client.submitOperation({ operationId: created.operationId }, key())
    expect(prematureSubmit.ok).toBe(false)
    if (!prematureSubmit.ok) expect(prematureSubmit.error.code).toBe('conflict')

    // Re-authorizing privateSpend instead of publicSign is rejected.
    const wrongPurpose = await client.authorizeOperation(
      {
        operationId: created.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
      },
      key(),
    )
    expect(wrongPurpose.ok).toBe(false)
    if (!wrongPurpose.ok) expect(wrongPurpose.error.code).toBe('denied')

    // Step 4: Grant publicSign -> transitions to ready and enables submit.
    const pubBefore = await client.getPublicBalances({
      scope: FULL_SCOPE,
      accountId: 'sample-acct-a',
    })
    expect(pubBefore.ok).toBe(true)

    const publicAuth = await client.authorizeOperation(
      {
        operationId: created.operationId,
        authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
      },
      key(),
    )
    expect(publicAuth.ok).toBe(true)
    if (!publicAuth.ok) throw new Error('expected publicSign auth ok')
    expect(publicAuth.result.state).toBe('ready')
    expect(publicAuth.result.allowedNext).toEqual(['submit', 'cancel', 'refresh'])
    expect(publicAuth.result.authorization).toEqual({
      privateSpend: 'granted',
      publicSign: 'granted',
    })

    // Step 5: Submit succeeds and deducts public gas from the self-relay payer account.
    const submitted = await client.submitOperation({ operationId: created.operationId }, key())
    expect(submitted.ok).toBe(true)
    if (!submitted.ok) throw new Error('expected submit ok')
    expect(submitted.result.state).toBe('pending')
    expect(submitted.result.transactionIds).toHaveLength(1)

    const pubAfter = await client.getPublicBalances({
      scope: FULL_SCOPE,
      accountId: 'sample-acct-a',
    })
    expect(pubAfter.ok).toBe(true)
    if (pubBefore.ok && pubAfter.ok) {
      expect(BigInt(pubAfter.result.gas.units)).toBeLessThan(BigInt(pubBefore.result.gas.units))
    }
  })

  it('rechecks quote expiry, method availability, broadcaster fee terms, and destination/scope during proving and retains holds until cancelled', async () => {
    // 1. Quote expires during proving -> reviewRequired, authorization invalidated, holds retained.
    const exp = setupReadyWallet()
    const opExp = await exp.estimateAndCreate(makeTransferIntent({ units: '3000000', method: 'broadcaster' }))
    await exp.client.authorizeOperation(
      { operationId: opExp.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      exp.key(),
    )
    expect((await exp.client.startProving({ operationId: opExp.operationId }, exp.key())).ok).toBe(true)

    exp.runtime.setNow(Date.parse(opExp.quote.expiresAt) + 1000)
    const expiredProof = exp.service.completeProving(opExp.operationId)
    expect('code' in expiredProof).toBe(true)
    if ('code' in expiredProof) expect(expiredProof.code).toBe('expired')

    const afterExpiry = await exp.client.getOperation({ operationId: opExp.operationId })
    expect(afterExpiry.ok).toBe(true)
    if (afterExpiry.ok) {
      expect(afterExpiry.result.state).toBe('reviewRequired')
      expect(afterExpiry.result.authorization.privateSpend).toBe('invalidated')
      expect(afterExpiry.result.reserved).toEqual([
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '10000000' },
      ])
    }
    expect((await exp.client.submitOperation({ operationId: opExp.operationId }, exp.key())).ok).toBe(false)

    // 2. Method removed during proving -> reviewRequired, NO silent fallback, holds retained until cancel.
    const meth = setupReadyWallet()
    const opMeth = await meth.estimateAndCreate(makeTransferIntent({ units: '3000000', method: 'broadcaster' }))
    await meth.client.authorizeOperation(
      { operationId: opMeth.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      meth.key(),
    )
    expect((await meth.client.startProving({ operationId: opMeth.operationId }, meth.key())).ok).toBe(true)

    meth.service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      methods: ['selfRelay'],
    })
    const methodRemoved = meth.service.completeProving(opMeth.operationId)
    expect('code' in methodRemoved).toBe(true)
    if ('code' in methodRemoved) expect(methodRemoved.code).toBe('changed')

    const afterMethodRemoved = await meth.client.getOperation({ operationId: opMeth.operationId })
    expect(afterMethodRemoved.ok).toBe(true)
    if (afterMethodRemoved.ok) {
      expect(afterMethodRemoved.result.state).toBe('reviewRequired')
      expect(afterMethodRemoved.result.quote.intent.kind === 'transfer' && afterMethodRemoved.result.quote.intent.method).toBe('broadcaster')
      expect(afterMethodRemoved.result.reserved).toHaveLength(1)
    }

    // 3. Broadcaster fee amount/recipient changed during proving -> reviewRequired, holds retained.
    const fee = setupReadyWallet({
      broadcasterFeeByAsset: { [SAMPLE_ASSET_SETH.assetId]: '500000000000000' },
    })
    const opFee = await fee.estimateAndCreate(
      makeTransferIntent({
        units: '3000000',
        method: 'broadcaster',
        feeAssetId: SAMPLE_ASSET_SETH.assetId,
      }),
    )
    await fee.client.authorizeOperation(
      { operationId: opFee.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      fee.key(),
    )
    expect((await fee.client.startProving({ operationId: opFee.operationId }, fee.key())).ok).toBe(true)

    fee.service.setNetworkBroadcaster(SAMPLE_CHAIN_ID, {
      ...fee.service.getNetworkBroadcaster(SAMPLE_CHAIN_ID),
      feeUnitsByAsset: { [SAMPLE_ASSET_SETH.assetId]: '750000000000000' },
    })
    const feeChanged = fee.service.completeProving(opFee.operationId)
    expect('code' in feeChanged).toBe(true)
    if ('code' in feeChanged) expect(feeChanged.code).toBe('changed')

    // 4. Wrong destination chain / malformed destination rejected before any quote or hold.
    const badRestricted = await exp.client.estimateOperation({
      intent: makeTransferIntent({
        destination: {
          kind: 'private',
          applicability: 'restricted',
          chainId: '9999',
          value: '0zk1sample-wrong-chain',
        },
      }),
    })
    expect(badRestricted.ok).toBe(false)
    if (!badRestricted.ok) expect(badRestricted.error.code).toBe('invalid')
  })

  it('retains whole-input holds across payment and fee assets on uncertain broadcast, even past quote expiry, and blocks cancellation', async () => {
    const { runtime, service, client, key, estimateAndCreate } = setupReadyWallet({
      susdInputs: [{ inputId: 'susd-10', units: '10000000' }],
      sethInputs: [{ inputId: 'seth-1', units: '1000000000000000' }],
      broadcasterFeeByAsset: { [SAMPLE_ASSET_SETH.assetId]: '500000000000000' },
    })

    const intent = makeTransferIntent({
      units: '3000000',
      method: 'broadcaster',
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
    })
    const op = await estimateAndCreate(intent)
    await client.authorizeOperation(
      { operationId: op.operationId, authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' } },
      key(),
    )
    expect((await client.startProving({ operationId: op.operationId }, key())).ok).toBe(true)
    expect('code' in service.completeProving(op.operationId)).toBe(false)

    service.setNextSubmissionOutcome('uncertain')
    const uncertain = await client.submitOperation({ operationId: op.operationId }, key())
    expect(uncertain.ok).toBe(true)
    if (!uncertain.ok) throw new Error('expected uncertain submission snapshot')

    expect(uncertain.result.state).toBe('uncertain')
    expect(uncertain.result.allowedNext).toEqual(['refresh'])
    expect(uncertain.result.reserved).toEqual(
      expect.arrayContaining([
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '10000000' },
        { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: '1000000000000000' },
      ]),
    )
    expect(service.getTransactionRecord(uncertain.result.transactionIds[0]!)?.state).toBe('unknown')

    // Cancellation MUST be rejected while broadcast outcome is uncertain.
    const cancelUncertain = await client.cancelOperation({ operationId: op.operationId }, key())
    expect(cancelUncertain.ok).toBe(false)
    if (!cancelUncertain.ok) expect(cancelUncertain.error.code).toBe('conflict')

    // Advancing clock past quote expiry MUST NOT release uncertain holds or overwrite 'uncertain'.
    runtime.setNow(Date.parse(op.quote.expiresAt) + 60_000)
    const reread = await client.getOperation({ operationId: op.operationId })
    expect(reread.ok).toBe(true)
    if (reread.ok) {
      expect(reread.result.state).toBe('uncertain')
      expect(reread.result.reserved).toHaveLength(2)
    }

    const balances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balances.ok).toBe(true)
    if (balances.ok) {
      const susd = balances.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
      const seth = balances.result.assets.find(a => a.assetId === SAMPLE_ASSET_SETH.assetId)!
      expect(susd.spendable).toBe('0')
      expect(susd.reserved).toBe('10000000')
      expect(seth.spendable).toBe('0')
      expect(seth.reserved).toBe('1000000000000000')
    }

    // Competing spend cannot bypass uncertain holds or spend expected change.
    const competing = await client.estimateOperation({
      intent: makeUnshieldIntent({ units: '1000000', method: 'selfRelay' }),
    })
    expect(competing.ok).toBe(false)
    if (!competing.ok) expect(competing.error.code).toBe('insufficient')
  })
})


describe('Payment recovery for proving writes (T148)', () => {
  it('reconciles a dropped accepted start_proving reply and releases the coordinator hold', async () => {
    const { runtime, service, client, key, estimateAndCreate } = setupReadyWallet()
    const created = await estimateAndCreate(makeTransferIntent({ method: 'broadcaster', feeAssetId: SAMPLE_ASSET_SETH.assetId }))
    const authorized = await client.authorizeOperation({
      operationId: created.operationId,
      authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
    }, key())
    expect(authorized.ok).toBe(true)
    if (!authorized.ok) throw new Error('Expected private spending authorization')

    const coordinator = createWriteCoordinator(client)
    const recovery = createPaymentRecovery(client, coordinator, FULL_SCOPE, () => true)
    await recovery.reconcile(authorized.result)
    runtime.scheduleFault({ command: 'start_proving', kind: 'drop', afterAccept: true })
    const error = await recovery.execute('prove', authorized.result.quote)
    expect(error?.code).toBe('unknownOutcome')
    expect(coordinator.listTrackedWrites().some(write => write.command === 'start_proving')).toBe(false)

    await recovery.reconcile()
    expect(coordinator.listTrackedWrites().some(write => write.command === 'start_proving')).toBe(false)
    expect(recovery.snapshot()?.operation.state).toBe('proving')
    expect(service.listOperationRecords(FULL_SCOPE).some(operation => operation.operationId === created.operationId)).toBe(true)
  })
})


describe('Operation refresh public-balance selection (T150)', () => {
  it('refreshes Self-Relay gas without a Shield spender', async () => {
    const { service, client, estimateAndCreate } = setupReadyWallet()
    const operation = await estimateAndCreate(makeTransferIntent({ method: 'selfRelay' }))
    const status = structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS)
    delete status.shieldSpender
    service.setNetworkStatus(SAMPLE_CHAIN_ID, status)
    const snapshot = await createOperationRefresh(client, FULL_SCOPE, () => true).read(operation.operationId, operation)
    expect(snapshot?.publicBalances?.gas.assetId).toBe(SAMPLE_GAS_ASSET_ID)
    expect(snapshot?.publicBalances && 'spender' in snapshot.publicBalances).toBe(false)
  })

  it('does not require a public-balance read for Broadcaster reconciliation', async () => {
    const { client, estimateAndCreate } = setupReadyWallet()
    const operation = await estimateAndCreate(makeTransferIntent({
      method: 'broadcaster',
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
    }))
    const publicRead = vi.spyOn(client, 'getPublicBalances').mockResolvedValue({
      ok: false,
      command: 'get_public_balances',
      requestId: 'fixture-unavailable-public-balances',
      error: { code: 'unavailable', message: 'unavailable', retry: 'readAgain' },
    })
    const snapshot = await createOperationRefresh(client, FULL_SCOPE, () => true).read(operation.operationId, operation)
    expect(snapshot?.operation.operationId).toBe(operation.operationId)
    expect(snapshot?.publicBalances).toBeNull()
    expect(publicRead).not.toHaveBeenCalled()
  })
})


describe('Sender visibility execution guards (T151)', () => {
  it('rejects an explicit visibility choice when the service offers no choices', async () => {
    const { service, client } = setupReadyWallet()
    const status = structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS)
    delete status.senderVisibility
    status.methods = ['broadcaster']
    service.setNetworkStatus(SAMPLE_CHAIN_ID, status)
    const reply = await client.estimateOperation({
      intent: makeTransferIntent({
        method: 'broadcaster',
        feeAssetId: SAMPLE_ASSET_SETH.assetId,
        senderVisibility: 'disclosed',
      }),
    })
    expect(reply.ok).toBe(false)
    if (!reply.ok) expect(reply.error.code).toBe('unsupported')
  })

  it('invalidates consent when supported visibility choices are narrowed', async () => {
    const { service, client, key, estimateAndCreate } = setupReadyWallet()
    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      methods: ['broadcaster'],
      senderVisibility: ['hidden', 'disclosed'],
    })
    const operation = await estimateAndCreate(makeTransferIntent({
      method: 'broadcaster',
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
      senderVisibility: 'disclosed',
    }))
    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      methods: ['broadcaster'],
      senderVisibility: ['hidden'],
    })
    const authorized = await client.authorizeOperation({
      operationId: operation.operationId,
      authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
    }, key())
    expect(authorized.ok).toBe(false)
    if (!authorized.ok) expect(authorized.error.code).toBe('changed')
  })
})


describe('Confirmed private spend reversal balances (T154)', () => {
  it('restores spent inputs and removes eligible change when a confirmation reverses', async () => {
    const { service, client, key, estimateAndCreate } = setupReadyWallet({
      susdInputs: [{ inputId: 'note-reversal-10', units: '10000000' }],
    })
    const operation = await estimateAndCreate(makeTransferIntent({ units: '3000000', method: 'selfRelay' }))
    await client.authorizeOperation({
      operationId: operation.operationId,
      authorizationInteraction: { kind: 'sample', purpose: 'privateSpend' },
    }, key())
    expect((await client.startProving({ operationId: operation.operationId }, key())).ok).toBe(true)
    expect('code' in service.completeProving(operation.operationId)).toBe(false)
    await client.authorizeOperation({
      operationId: operation.operationId,
      authorizationInteraction: { kind: 'sample', purpose: 'publicSign' },
    }, key())
    expect((await client.submitOperation({ operationId: operation.operationId }, key())).ok).toBe(true)
    const confirmed = service.settlePrivateSpend(operation.operationId, 'confirmed', { changeEligible: true })
    expect('code' in confirmed).toBe(false)

    const reversed = service.settlePrivateSpend(operation.operationId, 'reversed')
    expect('code' in reversed).toBe(false)
    const balances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balances.ok).toBe(true)
    if (balances.ok) {
      const row = balances.result.assets.find(asset => asset.assetId === SAMPLE_ASSET_SUSD.assetId)!
      expect(row.spendable).toBe('10000000')
      expect(row.reserved).toBe('0')
      expect(row.incoming).toBe('0')
      expect(row.ineligible).toBe('0')
    }
  })
})
