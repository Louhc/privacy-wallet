import { describe, expect, it } from 'vitest'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_GAS_ASSET_ID,
  SAMPLE_SHIELD_SPENDER,
} from '../../src/backend/mock/fixtures/holdings'
import type { Progress } from '../../src/backend/client'

describe('Mock holdings, allowances, sync, and proof readiness (T043)', () => {
  it('exposes nonoverlapping private balance buckets (6+2+1+1 = 10 tracked, 6 spendable) and never double-counts reservations', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }

    const res = await client.getPrivateBalances({ scope })
    expect(res.ok).toBe(true)
    if (!res.ok) throw new Error('expected private balances ok')

    const susd = res.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)
    expect(susd).toEqual({
      assetId: 'asset-susd',
      spendable: '6000000',
      incoming: '2000000',
      pendingDeposit: '1000000',
      reserved: '1000000',
      ineligible: '0',
      eligibility: [],
    })

    // Reservation breakdown explains the 1 SUSD reserved bucket and is never added a second time
    const breakdown = service.getPrivateReservations(scope, SAMPLE_ASSET_SUSD.assetId)
    expect(breakdown).toHaveLength(1)
    expect(breakdown[0]?.units).toBe('1000000')

    // 18-decimal asset retains smallest unit exactly
    const seth = res.result.assets.find(a => a.assetId === SAMPLE_ASSET_SETH.assetId)
    expect(seth?.spendable).toBe('1000000000000000001')

    // Atomic reservation removes eligible funds from spendable once and rejects competing overspend
    const r1 = service.reservePrivateFunds(scope, 'op-new-1', SAMPLE_ASSET_SUSD.assetId, '4000000')
    expect(r1).toBeNull()
    const competing = service.reservePrivateFunds(
      scope,
      'op-new-2',
      SAMPLE_ASSET_SUSD.assetId,
      '3000000',
    )
    expect(competing?.code).toBe('insufficient')

    const afterReserve = await client.getPrivateBalances({ scope })
    expect(afterReserve.ok).toBe(true)
    if (afterReserve.ok) {
      const updatedSusd = afterReserve.result.assets.find(
        a => a.assetId === SAMPLE_ASSET_SUSD.assetId,
      )
      expect(updatedSusd).toEqual({
        assetId: 'asset-susd',
        spendable: '2000000',
        incoming: '2000000',
        pendingDeposit: '1000000',
        reserved: '5000000',
        ineligible: '0',
        eligibility: [],
      })
      expect(BigInt(afterReserve.result.revision)).toBeGreaterThan(BigInt(res.result.revision))
    }

    // Releasing reservation restores spendable funds
    service.releasePrivateReservation(scope, 'op-new-1')
    const afterRelease = await client.getPrivateBalances({ scope })
    expect(afterRelease.ok).toBe(true)
    if (afterRelease.ok) {
      const restoredSusd = afterRelease.result.assets.find(
        a => a.assetId === SAMPLE_ASSET_SUSD.assetId,
      )
      expect(restoredSusd?.spendable).toBe('6000000')
      expect(restoredSusd?.reserved).toBe('1000000')
    }

    // Overlapping raw balances supplied to service must be normalized into mutually exclusive buckets
    service.setPrivateBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      revision: 10n,
      assets: [
        {
          assetId: SAMPLE_ASSET_SUSD.assetId,
          spendable: '7000000',
          incoming: '3000000',
          pendingDeposit: '1000000',
          reserved: '1000000',
          overlappingReservedInSpendable: '1000000',
          overlappingPendingInIncoming: '1000000',
        },
      ],
      reservations: [
        {
          operationId: 'op-overlap',
          walletId: SAMPLE_FULL_WALLET_ID,
          chainId: SAMPLE_CHAIN_ID,
          assetId: SAMPLE_ASSET_SUSD.assetId,
          units: '1000000',
        },
      ],
    })
    const normalized = await client.getPrivateBalances({ scope })
    expect(normalized.ok).toBe(true)
    if (normalized.ok) {
      expect(normalized.result.assets[0]).toEqual({
        assetId: 'asset-susd',
        spendable: '6000000',
        incoming: '2000000',
        pendingDeposit: '1000000',
        reserved: '1000000',
        ineligible: '0',
        eligibility: [],
      })
    }
  })

  it('separates gas from public tokens, binds allowances to account/chain/spender, and rejects invalid or stale spenders', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const fullScope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
    const viewOnlyScope = { walletId: SAMPLE_VIEW_ONLY_WALLET_ID, chainId: SAMPLE_CHAIN_ID }

    // Linked account for full wallet; absent account for view-only wallet
    const fullAccount = await client.getPublicAccount({ scope: fullScope })
    expect(fullAccount.ok).toBe(true)
    if (!fullAccount.ok || fullAccount.result.kind !== 'linked') {
      throw new Error('expected linked public account')
    }
    expect(fullAccount.result.accountId).toBe('sample-acct-a')
    expect(fullAccount.result.address.chainId).toBe(SAMPLE_CHAIN_ID)
    expect(fullAccount.result.signerAvailable).toBe(true)

    const absentAccount = await client.getPublicAccount({ scope: viewOnlyScope })
    expect(absentAccount.ok).toBe(true)
    if (absentAccount.ok) {
      expect(absentAccount.result).toEqual({ kind: 'absent' })
    }

    // Valid public balances read with current network spender
    const pubBalances = await client.getPublicBalances({
      scope: fullScope,
      accountId: fullAccount.result.accountId,
      spender: SAMPLE_SHIELD_SPENDER,
    })
    expect(pubBalances.ok).toBe(true)
    if (!pubBalances.ok || !('spender' in pubBalances.result)) {
      throw new Error('expected spender public balances ok')
    }

    expect(pubBalances.result.gas.assetId).toBe(SAMPLE_GAS_ASSET_ID)
    expect(pubBalances.result.tokens.some(t => t.balance.assetId === SAMPLE_GAS_ASSET_ID)).toBe(
      false,
    )
    const susdToken = pubBalances.result.tokens.find(
      t => t.balance.assetId === SAMPLE_ASSET_SUSD.assetId,
    )
    expect(susdToken?.balance.units).toBe('25000000')
    expect(susdToken?.allowance).toBe('10000000')

    // Wrong-chain spender rejected
    const wrongChainSpender = await client.getPublicBalances({
      scope: fullScope,
      accountId: fullAccount.result.accountId,
      spender: { kind: 'public', chainId: '2002', value: 'sample-spender-2002' },
    })
    expect(wrongChainSpender.ok).toBe(false)
    if (!wrongChainSpender.ok) expect(wrongChainSpender.error.code).toBe('invalid')

    // Stale or account-substituted spender rejected with 'changed'
    const wrongSpender = await client.getPublicBalances({
      scope: fullScope,
      accountId: fullAccount.result.accountId,
      spender: fullAccount.result.address,
    })
    expect(wrongSpender.ok).toBe(false)
    if (!wrongSpender.ok) expect(wrongSpender.error.code).toBe('changed')

    // Changing the network's configured spender yields distinct per-spender allowance (0 until set)
    const newSpender = { kind: 'public' as const, chainId: SAMPLE_CHAIN_ID, value: 'sample-spender-v2' }
    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      available: true,
      height: '1001',
      shieldSpender: newSpender,
      proofResources: [...SAMPLE_COMMON_PROOF_RESOURCES],
    })
    const staleOldSpender = await client.getPublicBalances({
      scope: fullScope,
      accountId: fullAccount.result.accountId,
      spender: SAMPLE_SHIELD_SPENDER,
    })
    expect(staleOldSpender.ok).toBe(false)
    if (!staleOldSpender.ok) expect(staleOldSpender.error.code).toBe('changed')

    const freshNewSpender = await client.getPublicBalances({
      scope: fullScope,
      accountId: fullAccount.result.accountId,
      spender: newSpender,
    })
    expect(freshNewSpender.ok).toBe(true)
    if (freshNewSpender.ok && 'spender' in freshNewSpender.result) {
      const susdNew = freshNewSpender.result.tokens.find(
        t => t.balance.assetId === SAMPLE_ASSET_SUSD.assetId,
      )
      expect(susdNew?.allowance).toBe('0')
    }

    // Mismatched accountId rejected
    const badAccount = await client.getPublicBalances({
      scope: fullScope,
      accountId: 'sample-acct-other',
      spender: newSpender,
    })
    expect(badAccount.ok).toBe(false)
    if (!badAccount.ok) expect(badAccount.error.code).toBe('denied')

    // View-only wallet with absent account cannot read public balances
    const noAccountRead = await client.getPublicBalances({
      scope: viewOnlyScope,
      accountId: 'sample-acct-a',
      spender: newSpender,
    })
    expect(noAccountRead.ok).toBe(false)
    if (!noAccountRead.ok) expect(noAccountRead.error.code).toBe('notFound')
  })

  it('preserves unavailable balance states distinctly from zero balances', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }

    service.setPrivateBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      revision: 5n,
      unavailable: true,
      assets: [],
      reservations: [],
    })
    const privUnavail = await client.getPrivateBalances({ scope })
    expect(privUnavail.ok).toBe(false)
    if (!privUnavail.ok) expect(privUnavail.error.code).toBe('unavailable')

    service.setPublicBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      accountId: 'sample-acct-a',
      gas: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '0' },
      tokens: [],
      revision: 5n,
      unavailable: true,
    })
    const pubUnavail = await client.getPublicBalances({
      scope,
      accountId: 'sample-acct-a',
      spender: SAMPLE_SHIELD_SPENDER,
    })
    expect(pubUnavail.ok).toBe(false)
    if (!pubUnavail.ok) expect(pubUnavail.error.code).toBe('unavailable')
  })

  it('enforces ready-only sync, exact verified artifact versions, measured optional progress, and retry/preparation permissions', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }

    // Initial sync state is paused/incomplete (not ready)
    const initialSync = await client.getSyncStatus({ scope })
    expect(initialSync.ok).toBe(true)
    if (!initialSync.ok) throw new Error('expected sync status ok')
    expect(initialSync.result.stage).not.toBe('ready')
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(false)

    // Even if current === target while stage is still 'syncing', scope is NOT ready
    service.setSyncState(scope, {
      origin: '0',
      current: '1000',
      target: '1000',
      stage: 'syncing',
      canRetry: false,
    })
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(false)

    // Failed sync with canRetry: false rejects start_sync
    service.failSync(scope, false)
    const blockedSyncRetry = await client.startSync(
      { scope },
      { idempotencyKey: 'k-sync-denied' },
    )
    expect(blockedSyncRetry.ok).toBe(false)
    if (!blockedSyncRetry.ok) expect(blockedSyncRetry.error.code).toBe('denied')

    // Failed sync with canRetry: true accepts start_sync and emits optional measured/unmeasured progress
    service.failSync(scope, true)
    service.setSyncProgressSteps(scope, [
      { stage: 'syncing', sequence: '1', percent: 40 },
      { stage: 'syncing', sequence: '2' }, // unmeasured stage-only progress
    ])
    const syncFrames: Progress[] = []
    const started = await client.startSync(
      { scope },
      { idempotencyKey: 'k-sync-retry', onProgress: frame => syncFrames.push(frame) },
    )
    expect(started.ok).toBe(true)
    if (started.ok) {
      expect(started.result.stage).toBe('syncing')
    }
    expect(syncFrames).toEqual([
      { stage: 'syncing', sequence: '1', percent: 40 },
      { stage: 'syncing', sequence: '2' },
    ])

    // Complete sync -> sync is ready, but common artifact v1 is still missing so scope is not ready
    service.completeSync(scope)
    const synced = await client.getSyncStatus({ scope })
    expect(synced.ok).toBe(true)
    if (synced.ok) expect(synced.result.stage).toBe('ready')
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(false)

    // Check common resource v1 before any estimate
    const v1Ref = {
      scope,
      resourceId: SAMPLE_COMMON_PROOF_RESOURCES[0]!.resourceId,
      version: SAMPLE_COMMON_PROOF_RESOURCES[0]!.version,
    }
    const missingArt = await client.getArtifactStatus({ resourceRef: v1Ref })
    expect(missingArt.ok).toBe(true)
    if (missingArt.ok) {
      expect(missingArt.result.stage).toBe('missing')
      expect(missingArt.result.canRetry).toBe(true)
    }

    // Ensure artifacts transitions to fetching (not verified yet) and emits optional progress
    service.setArtifactProgressSteps(v1Ref, [
      { stage: 'fetching', sequence: '1', percent: 50 },
      { stage: 'verifying', sequence: '2' },
    ])
    const artFrames: Progress[] = []
    const ensured = await client.ensureArtifacts(
      { resourceRef: v1Ref },
      { idempotencyKey: 'k-art-1', onProgress: frame => artFrames.push(frame) },
    )
    expect(ensured.ok).toBe(true)
    if (ensured.ok) {
      expect(ensured.result.stage).toBe('fetching')
    }
    expect(artFrames).toEqual([
      { stage: 'fetching', sequence: '1', percent: 50 },
      { stage: 'verifying', sequence: '2' },
    ])
    // Fetching/verifying does NOT count as verified
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(false)

    // Verified v1 satisfies readiness
    service.verifyArtifact(v1Ref)
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(true)

    // Upgrading common requirement to v2 invalidates readiness; querying v2 reports 'missing'
    const v2Ref = { scope, resourceId: v1Ref.resourceId, version: 'v2' }
    service.setNetworkStatus(SAMPLE_CHAIN_ID, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      available: true,
      height: '1000',
      shieldSpender: SAMPLE_SHIELD_SPENDER,
      proofResources: [{ resourceId: v1Ref.resourceId, version: 'v2' }],
    })
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(false)
    const missingV2 = await client.getArtifactStatus({ resourceRef: v2Ref })
    expect(missingV2.ok).toBe(true)
    if (missingV2.ok) expect(missingV2.result.stage).toBe('missing')

    // Conditional ensure_artifacts rejected when capabilities.userPreparation is false
    const caps = service.getCapabilitiesSnapshot()
    service.setCapabilities({ ...caps, userPreparation: false })
    const deniedPrep = await client.ensureArtifacts(
      { resourceRef: v2Ref },
      { idempotencyKey: 'k-art-unsupported' },
    )
    expect(deniedPrep.ok).toBe(false)
    if (!deniedPrep.ok) expect(deniedPrep.error.code).toBe('unsupported')
  })
})


describe('RAILGUN eligibility and scoped holdings (T130)', () => {
  it('reports every PPOI reason without overlapping totals and blocks spending when eligibility is unavailable', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
    const eligibility = [
      { reason: 'shieldPending' as const, units: '1000000', bucket: 'pendingDeposit' as const },
      { reason: 'shieldBlocked' as const, units: '1000000', bucket: 'ineligible' as const, unavailableReason: 'policyBlocked' as const },
      { reason: 'proofSubmitted' as const, units: '1000000', bucket: 'incoming' as const, unavailableReason: 'awaitingExternal' as const },
      { reason: 'missingInternalProof' as const, units: '1000000', bucket: 'ineligible' as const, recoveryAction: 'retryProofs' as const },
      { reason: 'missingExternalProof' as const, units: '1000000', bucket: 'ineligible' as const, recoveryAction: 'refreshEligibility' as const, unavailableReason: 'awaitingExternal' as const },
      { reason: 'unknown' as const, units: '1000000', bucket: 'incoming' as const, recoveryAction: 'refreshEligibility' as const, unavailableReason: 'serviceUnavailable' as const },
    ]
    service.setPrivateBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      eligibilityStatus: 'unavailable',
      assets: [{
        assetId: SAMPLE_ASSET_SUSD.assetId,
        spendable: '1000000',
        incoming: '2000000',
        pendingDeposit: '1000000',
        reserved: '0',
        ineligible: '3000000',
        eligibility,
      }],
      reservations: [],
      revision: 4n,
    })

    const result = await client.getPrivateBalances({ scope })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected private balances with eligibility breakdown')
    const row = result.result.assets[0]!
    expect(result.result.eligibilityStatus).toBe('unavailable')
    expect(row).toEqual({
      assetId: SAMPLE_ASSET_SUSD.assetId,
      spendable: '1000000',
      incoming: '2000000',
      pendingDeposit: '1000000',
      reserved: '0',
      ineligible: '3000000',
      eligibility,
    })
    const bucketTotal = [row.spendable, row.incoming, row.pendingDeposit, row.reserved, row.ineligible]
      .reduce((total, units) => total + BigInt(units), 0n)
    const explainedNonSpendable = row.eligibility
      .reduce((total, entry) => total + BigInt(entry.units), 0n)
    expect(bucketTotal).toBe(7000000n)
    expect(explainedNonSpendable).toBe(6000000n)

    const reservation = service.reservePrivateFunds(scope, 'op-eligibility-unavailable', SAMPLE_ASSET_SUSD.assetId, '1000000')
    expect(reservation?.code).toBe('unavailable')

    service.setSyncState(scope, {
      current: '1000',
      target: '1000',
      stage: 'ready',
      eligibilityStage: 'unavailable',
      supportedActions: ['refreshEligibility'],
      canRetry: true,
      unavailableReason: 'serviceUnavailable',
    })
    service.verifyArtifact({
      scope,
      resourceId: SAMPLE_COMMON_PROOF_RESOURCES[0]!.resourceId,
      version: SAMPLE_COMMON_PROOF_RESOURCES[0]!.version,
    })
    expect(service.isScopeReadyForPrivateSpend(scope)).toBe(false)
  })

  it('runs only service-declared eligibility recovery actions independently of scan height', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
    service.setSyncState(scope, {
      current: '1000',
      target: '1000',
      stage: 'ready',
      eligibilityStage: 'degraded',
      supportedActions: ['refreshEligibility'],
      canRetry: true,
      unavailableReason: 'awaitingExternal',
    })

    const unsupportedScan = await client.startSync(
      { scope, action: 'scan' },
      { idempotencyKey: 'k-unsupported-scan' },
    )
    expect(unsupportedScan.ok).toBe(false)
    if (!unsupportedScan.ok) expect(unsupportedScan.error.code).toBe('unsupported')

    const refreshed = await client.startSync(
      { scope, action: 'refreshEligibility' },
      { idempotencyKey: 'k-refresh-eligibility' },
    )
    expect(refreshed.ok).toBe(true)
    if (refreshed.ok) {
      expect(refreshed.result.stage).toBe('ready')
      expect(refreshed.result.eligibilityStage).toBe('checking')
      expect(refreshed.result.canRetry).toBe(false)
    }

    service.setSyncState(scope, {
      stage: 'ready',
      eligibilityStage: 'degraded',
      supportedActions: ['retryProofs'],
      canRetry: true,
    })
    const retried = await client.startSync(
      { scope, action: 'retryProofs' },
      { idempotencyKey: 'k-retry-proofs' },
    )
    expect(retried.ok).toBe(true)
    if (retried.ok) expect(retried.result.eligibilityStage).toBe('checking')
  })

  it('returns gas and public token balances without allowance fields when the deployment has no Shield spender', async () => {
    const service = createMockService()
    const status = structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS)
    delete status.shieldSpender
    service.setNetworkStatus(SAMPLE_CHAIN_ID, status)
    const client = createMockClient(service)
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }

    const result = await client.getPublicBalances({ scope, accountId: 'sample-acct-a' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected public gas read without spender')
    expect(result.result.gas).toEqual({
      chainId: SAMPLE_CHAIN_ID,
      assetId: SAMPLE_GAS_ASSET_ID,
      units: '500000000000000000',
    })
    expect('spender' in result.result).toBe(false)
    expect(result.result.tokens.length).toBeGreaterThan(0)
    expect(result.result.tokens.every(token => !('allowance' in token))).toBe(true)
  })
})
