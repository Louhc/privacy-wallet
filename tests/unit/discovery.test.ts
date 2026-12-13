import { describe, expect, it } from 'vitest'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createDiscoveryController } from '../../src/session/discovery'
import type { Capabilities, Refresh } from '../../src/backend/client'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
} from '../../src/backend/mock/fixtures/holdings'

describe('Network and asset discovery (T041)', () => {
  it('pages networks and assets within 1-50 limits, preserves chain scoping, and never merges equal symbols across chains', async () => {
    const capabilities: Capabilities = {
      contractVersion: '0.3.0',
      profile: 'railgun',
      networks: ['1001', '2002'],
      actions: ['view', 'shield', 'transfer', 'unshield', 'sync', 'prepare'],
      methods: ['broadcaster', 'selfRelay'],
      interactions: 'simulated',
      publicSigning: 'simulated',
      privateSpending: 'simulated',
      userPreparation: true,
      createSample: true,
      importSample: true,
      shieldPreparation: false,
      createProtected: false,
      restoreProtected: false,
    }

    const extraAssets = Array.from({ length: 55 }, (_, i) => ({
      ...SAMPLE_ASSET_SUSD,
      chainId: '1001',
      assetId: `asset-extra-${String(i + 1).padStart(2, '0')}`,
      symbol: `EX${i + 1}`,
      decimals: '6',
    }))

    const service = createMockService({
      seed: {
        capabilities,
        networks: [
          {
            network: { chainId: '1001', label: 'Sample Network One' },
            status: {
              ...SAMPLE_AVAILABLE_NETWORK_STATUS,
              available: true,
              height: '1200',
              shieldSpender: { kind: 'public', chainId: '1001', value: 'sample-spender-1001' },
              proofResources: [{ resourceId: 'common-spend', version: 'v1' }],
            },
            assets: [
              { ...SAMPLE_ASSET_SUSD, chainId: '1001', assetId: 'asset-susd', symbol: 'SUSD', decimals: '6' },
              ...extraAssets,
            ],
          },
          {
            network: { chainId: '2002', label: 'Sample Network Two' },
            status: {
              ...SAMPLE_AVAILABLE_NETWORK_STATUS,
              chainId: '2002',
              available: true,
              gasAsset: { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, chainId: '2002' },
              deploymentId: 'sample-railgun-deployment-2002',
              height: '500',
              shieldSpender: { kind: 'public', chainId: '2002', value: 'sample-spender-2002' },
              proofResources: [],
            },
            assets: [
              // Identical symbol SUSD on another chain with different decimals and assetId
              { ...SAMPLE_ASSET_SUSD, chainId: '2002', contract: { kind: 'public', chainId: '2002', value: 'sample-contract-2002' }, assetId: 'asset-susd-alt', symbol: 'SUSD', decimals: '18' },
              // Unsupported precision > 18 must be flagged without scaling
              { ...SAMPLE_ASSET_SUSD, chainId: '2002', contract: { kind: 'public', chainId: '2002', value: 'sample-contract-2002' }, assetId: 'asset-bad-prec', symbol: 'BADP', decimals: '19' },
            ],
          },
        ],
      },
    })

    const client = createMockClient(service)
    const discovery = createDiscoveryController({
      client,
      getCapabilities: () => capabilities,
    })

    expect(await discovery.loadNetworks()).toBe(true)
    expect(discovery.getState().networks.map(n => n.chainId)).toEqual(['1001', '2002'])

    // Bounded paging automatically loads all 56 assets across two pages (50 + 6)
    expect(await discovery.selectNetwork('1001', 'sample-wallet-a')).toBe(true)
    const state1001 = discovery.getState()
    expect(state1001.assets).toHaveLength(56)
    expect(discovery.getAsset('1001', 'asset-susd')?.asset.decimals).toBe('6')
    expect(discovery.getAsset('2002', 'asset-susd-alt')).toBeNull()

    // Scoped common proof resource constructed before any quote
    const scopedResources = discovery.getScopedProofResources({
      walletId: 'sample-wallet-a',
      chainId: '1001',
    })
    expect(scopedResources).toEqual([
      {
        scope: { walletId: 'sample-wallet-a', chainId: '1001' },
        resourceId: 'common-spend',
        version: 'v1',
      },
    ])

    // Switch to chain 2002: empty common proof requirements are valid; equal symbol stays distinct
    expect(await discovery.selectNetwork('2002', 'sample-wallet-a')).toBe(true)
    const state2002 = discovery.getState()
    expect(state2002.availability).toBe('available')
    expect(state2002.commonProofRequirements).toEqual([])
    expect(
      discovery.getScopedProofResources({ walletId: 'sample-wallet-a', chainId: '2002' }),
    ).toEqual([])
    expect(discovery.getAsset('2002', 'asset-susd-alt')?.asset.decimals).toBe('18')
    expect(discovery.getAsset('1001', 'asset-susd')).toBeNull()

    // Asset with 19 decimals is blocked before any quote/review
    const badAsset = discovery.getAsset('2002', 'asset-bad-prec')
    expect(badAsset?.precisionValid).toBe(false)
    expect(badAsset?.precisionError).toBe('unsupportedPrecision')
    expect(
      discovery.canEstimateAsset(
        { walletId: 'sample-wallet-a', chainId: '2002' },
        'transfer',
        'asset-bad-prec',
      ),
    ).toEqual({ ok: false, reason: 'unsupportedPrecision' })
  })

  it('distinguishes unsupported networks from unreachable chains and disables writes on unavailable chains', async () => {
    const capabilities: Capabilities = {
      contractVersion: '0.3.0',
      profile: 'railgun',
      networks: ['1001', '1002'],
      actions: ['view', 'shield', 'transfer', 'sync'],
      methods: ['broadcaster'],
      interactions: 'simulated',
      publicSigning: 'simulated',
      privateSpending: 'simulated',
      userPreparation: false,
      createSample: true,
      importSample: true,
      shieldPreparation: false,
      createProtected: false,
      restoreProtected: false,
    }

    const service = createMockService({
      seed: {
        capabilities,
        networks: [
          {
            network: { chainId: '1001', label: 'Available Chain' },
            status: {
              ...SAMPLE_AVAILABLE_NETWORK_STATUS,
              available: true,
              proofResources: [],
            },
            assets: [{ ...SAMPLE_ASSET_SUSD, chainId: '1001', assetId: 'asset-susd', symbol: 'SUSD', decimals: '6' }],
          },
          {
            network: { chainId: '1002', label: 'Temporarily Unreachable Chain' },
            status: {
              chainId: '1002',
              available: false,
            },
            assets: [{ ...SAMPLE_ASSET_SUSD, chainId: '1002', contract: { kind: 'public', chainId: '1002', value: 'sample-contract-1002' }, assetId: 'asset-susd', symbol: 'SUSD', decimals: '6' }],
          },
        ],
      },
    })

    const client = createMockClient(service)

    // Unsupported network returns 'unsupported'
    const unsupportedStatus = await client.getNetworkStatus({ chainId: '9999' })
    expect(unsupportedStatus.ok).toBe(false)
    if (!unsupportedStatus.ok) expect(unsupportedStatus.error.code).toBe('unsupported')

    const unsupportedAssets = await client.listAssets({ chainId: '9999', page: { limit: 10 } })
    expect(unsupportedAssets.ok).toBe(false)
    if (!unsupportedAssets.ok) expect(unsupportedAssets.error.code).toBe('unsupported')

    // Unreachable supported chain returns { chainId, available: false } with no config fields
    const unreachableStatus = await client.getNetworkStatus({ chainId: '1002' })
    expect(unreachableStatus.ok).toBe(true)
    if (unreachableStatus.ok) {
      expect(unreachableStatus.result).toEqual({ chainId: '1002', available: false })
    }

    const discovery = createDiscoveryController({
      client,
      getCapabilities: () => capabilities,
    })
    await discovery.loadNetworks()

    expect(await discovery.selectNetwork('9999', 'sample-wallet-a')).toBe(false)
    expect(discovery.getState().availability).toBe('unsupported')

    expect(await discovery.selectNetwork('1002', 'sample-wallet-a')).toBe(true)
    const state = discovery.getState()
    expect(state.availability).toBe('unreachable')
    expect(state.shieldSpender).toBeNull()
    expect(state.canReadAllowances).toBe(false)
    expect(state.canShield).toBe(false)
    expect(state.canPrivateSpend).toBe(false)
  })

  it('disables allowance reads and Shield when shieldSpender is omitted or has a mismatched chain', async () => {
    const statusWithoutSpender = structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS)
    delete statusWithoutSpender.shieldSpender
    const service = createMockService({
      seed: {
        networks: [
          {
            network: { chainId: '1001', label: 'Sample Network' },
            status: {
              ...statusWithoutSpender,
              available: true,
              height: '1000',
              // Omitted shieldSpender
              proofResources: [{ resourceId: 'common-spend', version: 'v1' }],
            },
            assets: [{ ...SAMPLE_ASSET_SUSD, chainId: '1001', assetId: 'asset-susd', symbol: 'SUSD', decimals: '6' }],
          },
        ],
      },
    })
    const client = createMockClient(service)
    const discovery = createDiscoveryController({ client })

    await discovery.loadNetworks()
    await discovery.selectNetwork('1001', 'sample-wallet-a')

    let state = discovery.getState()
    expect(state.availability).toBe('available')
    expect(state.spenderState).toBe('missing')
    expect(state.shieldSpender).toBeNull()
    expect(state.canReadAllowances).toBe(false)
    expect(state.canShield).toBe(false)
    expect(
      discovery.canReadAllowances({ walletId: 'sample-wallet-a', chainId: '1001' }),
    ).toBe(false)
    // Unrelated private-spend discovery still works
    expect(state.canCheckProofResources).toBe(true)

    // Now configure a wrong-chain shieldSpender -> must be rejected and never used
    service.setNetworkStatus('1001', {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
              available: true,
      height: '1001',
      shieldSpender: { kind: 'public', chainId: '2002', value: 'wrong-chain-spender' },
      proofResources: [{ resourceId: 'common-spend', version: 'v1' }],
    })
    await discovery.refreshSelectedNetwork('sample-wallet-a')

    state = discovery.getState()
    expect(state.spenderState).toBe('mismatchedChain')
    expect(state.shieldSpender).toBeNull()
    expect(state.canReadAllowances).toBe(false)
    expect(state.canShield).toBe(false)
  })

  it('emits refresh hints on configuration changes, invalidates stale checks and consent, and discards stale in-flight replies on scope change or resume', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    const notices: Refresh[] = []
    client.onRefresh(notice => notices.push(notice))

    const invalidations: Array<{
      reason: string
      allowanceInvalidated: boolean
      shieldConsentInvalidated: boolean
      proofReadinessInvalidated: boolean
      privateSpendConsentInvalidated: boolean
    }> = []

    const discovery = createDiscoveryController({
      client,
      onInvalidate: event => invalidations.push(event),
    })

    await discovery.loadNetworks()
    await discovery.selectNetwork('1001', 'sample-wallet-a')
    discovery.markShieldConsentRecorded()
    discovery.markPrivateSpendConsentRecorded()

    expect(discovery.getState().shieldSpender?.value).toBe('sample-spender-1001')

    // Verify scoped artifact discovery works before any quote
    const beforeQuoteResources = discovery.getScopedProofResources({
      walletId: 'sample-wallet-a',
      chainId: '1001',
    })
    expect(beforeQuoteResources).toHaveLength(1)
    const artifactCheck = await client.getArtifactStatus({
      resourceRef: beforeQuoteResources[0]!,
    })
    expect(artifactCheck.ok).toBe(true)

    // Mutate spender and proof resource version on service -> emits 'network' refresh hint
    service.setNetworkStatus(
      '1001',
      {
        ...SAMPLE_AVAILABLE_NETWORK_STATUS,
              available: true,
        height: '1050',
        shieldSpender: { kind: 'public', chainId: '1001', value: 'sample-spender-1001-v2' },
        proofResources: [{ resourceId: 'sample-common-circuit', version: 'v2' }],
      },
      { emitRefresh: true },
    )
    expect(notices.some(n => n.topic === 'network')).toBe(true)

    await discovery.handleNetworkRefresh('sample-wallet-a')
    expect(discovery.getState().shieldSpender?.value).toBe('sample-spender-1001-v2')
    expect(discovery.getState().commonProofRequirements).toEqual([
      { resourceId: 'sample-common-circuit', version: 'v2' },
    ])
    expect(invalidations.some(e => e.allowanceInvalidated && e.shieldConsentInvalidated)).toBe(true)
    expect(
      invalidations.some(e => e.proofReadinessInvalidated && e.privateSpendConsentInvalidated),
    ).toBe(true)

    // Stale in-flight status read must be ignored after resume
    runtime.scheduleFault({ command: 'get_network_status', kind: 'delay', releaseOnManual: true })
    const staleRefreshPromise = discovery.refreshSelectedNetwork('sample-wallet-a')

    // While first status read is delayed, resume triggers fresh query
    const resumePromise = discovery.handleResume({ walletId: 'sample-wallet-a', chainId: '1001' })
    await resumePromise

    // Releasing the earlier delayed reply must not overwrite newer state
    runtime.releaseNextDelayed()
    const staleAccepted = await staleRefreshPromise
    expect(staleAccepted).toBe(false)
  })
})


describe('RAILGUN scoped discovery (T130)', () => {
  it('keeps equal token symbols on distinct contracts within one deployment separate', async () => {
    const service = createMockService()
    const equivalentSymbol = {
      ...SAMPLE_ASSET_SUSD,
      assetId: 'asset-susd-second-contract',
      contract: { kind: 'public' as const, chainId: '1001', value: 'sample-token-contract-susd-2' },
      decimals: '18',
    }
    service.setNetworkAssets('1001', [SAMPLE_ASSET_SUSD, equivalentSymbol])
    const discovery = createDiscoveryController({ client: createMockClient(service) })

    await discovery.loadNetworks()
    await discovery.selectNetwork('1001', 'sample-wallet-a')

    expect(discovery.getState().assets).toHaveLength(2)
    expect(discovery.getAsset('1001', SAMPLE_ASSET_SUSD.assetId)?.asset.contract.value).toBe('sample-token-contract-susd')
    expect(discovery.getAsset('1001', equivalentSymbol.assetId)?.asset.contract.value).toBe('sample-token-contract-susd-2')
    expect(discovery.getAsset('1001', equivalentSymbol.assetId)?.asset.decimals).toBe('18')
  })

  it('invalidates Shield and private-spend consent when only the deployment identity changes', async () => {
    const service = createMockService()
    const invalidations: Array<{
      shieldConsentInvalidated: boolean
      privateSpendConsentInvalidated: boolean
    }> = []
    const discovery = createDiscoveryController({
      client: createMockClient(service),
      onInvalidate: event => invalidations.push(event),
    })
    await discovery.loadNetworks()
    await discovery.selectNetwork('1001', 'sample-wallet-a')
    discovery.markShieldConsentRecorded()
    discovery.markPrivateSpendConsentRecorded()

    service.setNetworkStatus('1001', {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      deploymentId: 'sample-railgun-deployment-1001-v2',
    })
    await discovery.refreshSelectedNetwork('sample-wallet-a')

    expect(discovery.getState().status?.available).toBe(true)
    expect(discovery.getState().shieldConsentValid).toBe(false)
    expect(discovery.getState().privateSpendConsentValid).toBe(false)
    expect(invalidations).toContainEqual(expect.objectContaining({
      shieldConsentInvalidated: true,
      privateSpendConsentInvalidated: true,
    }))
  })
})


describe('Discovery gas metadata validation (T147)', () => {
  it('disables Shield for invalid gas precision or chain without disabling gas-independent private spending', async () => {
    for (const gasAsset of [
      { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, decimals: '19' },
      { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, decimals: '01' },
      { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, chainId: '2002' },
    ]) {
      const service = createMockService()
      service.setNetworkStatus('1001', { ...SAMPLE_AVAILABLE_NETWORK_STATUS, gasAsset })
      const discovery = createDiscoveryController({ client: createMockClient(service) })
      await discovery.loadNetworks()
      await discovery.selectNetwork('1001', 'sample-wallet-a')
      expect(discovery.getState().canShield).toBe(false)
      expect(discovery.getState().canPrivateSpend).toBe(gasAsset.decimals === '01' ? false : true)
      expect(discovery.canEstimateAsset(
        { walletId: 'sample-wallet-a', chainId: '1001' },
        'shield',
        SAMPLE_ASSET_SUSD.assetId,
      )).toEqual({
        ok: false,
        reason: gasAsset.decimals === '01' ? 'networkUnavailable' : 'missingShieldSpender',
      })
    }
  })
})
