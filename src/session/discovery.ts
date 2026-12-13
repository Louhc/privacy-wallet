import type {
  Asset,
  BackendClient,
  Capabilities,
  Id,
  Network,
  NetworkStatus,
  ProofRequirement,
  Public,
  Resource,
  SafeError,
  Scope,
  UInt,
  Unsubscribe,
} from '../backend/client'
import {
  validateAssetDecimals,
  type PrecisionErrorReason,
} from '../features/holdings/amounts'
import { canonicalValueEqual, createQueryGenerationTracker } from './records'

const MAX_PAGE_LIMIT = 50
const MAX_DISCOVERY_PAGES = 100

export type NetworkAvailability =
  | 'idle'
  | 'loading'
  | 'available'
  | 'unreachable'
  | 'unsupported'
  | 'invalid'
  | 'unavailable'

export type SpenderState = 'none' | 'missing' | 'mismatchedChain' | 'valid'

export interface DiscoveredAsset {
  readonly asset: Asset
  readonly precisionValid: boolean
  readonly decimals: number | null
  readonly precisionError?: PrecisionErrorReason
}

export interface DiscoveryInvalidationEvent {
  readonly reason: 'refresh' | 'scopeChange' | 'resume' | 'configChange'
  readonly chainId: UInt | null
  readonly allowanceInvalidated: boolean
  readonly shieldConsentInvalidated: boolean
  readonly proofReadinessInvalidated: boolean
  readonly privateSpendConsentInvalidated: boolean
}

export interface DiscoveryState {
  readonly networksStatus: 'idle' | 'loading' | 'ready' | 'unavailable'
  readonly networks: readonly Network[]
  readonly networksError: SafeError | null
  readonly selectedChainId: UInt | null
  readonly selectedWalletId: Id | null
  readonly availability: NetworkAvailability
  readonly status: NetworkStatus | null
  readonly statusError: SafeError | null
  readonly spenderState: SpenderState
  readonly shieldSpender: Public | null
  readonly commonProofRequirements: readonly ProofRequirement[]
  readonly assets: readonly DiscoveredAsset[]
  readonly assetsError: SafeError | null
  readonly canReadAllowances: boolean
  readonly canShield: boolean
  readonly canCheckProofResources: boolean
  readonly canPrivateSpend: boolean
  readonly configEpoch: number
  readonly shieldConsentValid: boolean
  readonly privateSpendConsentValid: boolean
}

export interface DiscoveryControllerOptions {
  readonly client: BackendClient
  readonly getCapabilities?: () => Capabilities | null
  readonly onInvalidate?: (event: DiscoveryInvalidationEvent) => void
}

export interface DiscoveryController {
  getState(): DiscoveryState
  subscribe(listener: () => void): Unsubscribe
  loadNetworks(): Promise<boolean>
  selectNetwork(chainId: UInt, walletId?: Id | null): Promise<boolean>
  refreshSelectedNetwork(walletId?: Id | null): Promise<boolean>
  handleNetworkRefresh(walletId?: Id | null): Promise<boolean>
  handleScopeChange(scope: Scope | null): Promise<boolean>
  handleResume(scope: Scope | null): Promise<boolean>
  markShieldConsentRecorded(): void
  markPrivateSpendConsentRecorded(): void
  getAsset(chainId: UInt, assetId: Id): DiscoveredAsset | null
  getScopedProofResources(scope: Scope): Resource[]
  canReadAllowances(scope: Scope): boolean
  canEstimateAsset(
    scope: Scope,
    kind: 'shield' | 'transfer' | 'unshield',
    assetId: Id,
  ): { ok: true } | { ok: false; reason: string }
}

function assetScopeKey(chainId: UInt, assetId: Id): string {
  return `${chainId}:${assetId}`
}

function classifyAsset(asset: Asset): DiscoveredAsset {
  const check = validateAssetDecimals(asset.decimals)
  if (!check.ok) {
    return {
      asset: structuredClone(asset),
      precisionValid: false,
      decimals: null,
      precisionError: check.reason,
    }
  }
  return {
    asset: structuredClone(asset),
    precisionValid: true,
    decimals: check.decimals,
  }
}

function createInitialDiscoveryState(): DiscoveryState {
  return {
    networksStatus: 'idle',
    networks: [],
    networksError: null,
    selectedChainId: null,
    selectedWalletId: null,
    availability: 'idle',
    status: null,
    statusError: null,
    spenderState: 'none',
    shieldSpender: null,
    commonProofRequirements: [],
    assets: [],
    assetsError: null,
    canReadAllowances: false,
    canShield: false,
    canCheckProofResources: false,
    canPrivateSpend: false,
    configEpoch: 0,
    shieldConsentValid: false,
    privateSpendConsentValid: false,
  }
}

/**
 * Loads supported networks, network status (optional Shield spender and common
 * proof resource requirements), and scoped assets strictly through `BackendClient`
 * before allowance reads, readiness checks, or quotes.
 *
 * - Keys assets by `(chainId, assetId)` so equal symbols across chains never merge.
 * - Validates `Asset.decimals` in [0, 18] before scaling.
 * - Disables allowance/Shield when spender is omitted or mismatched for the chain.
 * - Invalidates stale checks and affected consent on refresh, scope change, or resume.
 */
export function createDiscoveryController(
  options: DiscoveryControllerOptions,
): DiscoveryController {
  const { client, getCapabilities, onInvalidate } = options
  const queries = createQueryGenerationTracker()
  const listeners = new Set<() => void>()
  const assetsByKey = new Map<string, DiscoveredAsset>()

  let state: DiscoveryState = createInitialDiscoveryState()

  function emit(): void {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  function setState(patch: Partial<DiscoveryState>): void {
    state = { ...state, ...patch }
    emit()
  }

  function emitInvalidation(event: DiscoveryInvalidationEvent): void {
    onInvalidate?.(event)
  }

  async function loadNetworks(): Promise<boolean> {
    const token = queries.begin('list_networks')
    if (state.networksStatus === 'idle') {
      setState({ networksStatus: 'loading', networksError: null })
    }

    const collected: Network[] = []
    const seenChainIds = new Set<string>()
    const seenCursors = new Set<string>()
    let cursor: Id | undefined

    for (let pageCount = 0; pageCount < MAX_DISCOVERY_PAGES; pageCount += 1) {
      const page = cursor !== undefined ? { limit: MAX_PAGE_LIMIT, cursor } : { limit: MAX_PAGE_LIMIT }
      const res = await client.listNetworks({ page })

      if (!queries.isCurrent('list_networks', token)) {
        return false
      }
      if (!res.ok) {
        setState({
          networksStatus: 'unavailable',
          networksError: res.error,
        })
        return false
      }

      for (const net of res.result.items) {
        if (!seenChainIds.has(net.chainId)) {
          seenChainIds.add(net.chainId)
          collected.push(structuredClone(net))
        }
      }

      if (res.result.nextCursor === undefined) {
        break
      }
      if (seenCursors.has(res.result.nextCursor)) {
        break
      }
      seenCursors.add(res.result.nextCursor)
      cursor = res.result.nextCursor
    }

    setState({
      networksStatus: 'ready',
      networks: collected,
      networksError: null,
    })
    return true
  }

  async function loadNetworkConfig(
    chainId: UInt,
    walletId: Id | null,
    reason: 'select' | 'refresh' | 'scopeChange' | 'resume',
  ): Promise<boolean> {
    const prevChainId = state.selectedChainId
    const prevSpender = state.shieldSpender
    const prevDeploymentId = state.status?.available ? state.status.deploymentId : null
    const prevProofResources = state.commonProofRequirements
    const hadShieldConsent = state.shieldConsentValid
    const hadPrivateConsent = state.privateSpendConsentValid

    const token = queries.begin('network_config')

    // Check capability list if available before issuing dependent calls.
    const caps = getCapabilities?.() ?? null
    if (caps !== null && !caps.networks.includes(chainId)) {
      assetsByKey.clear()
      setState({
        selectedChainId: chainId,
        selectedWalletId: walletId,
        availability: 'unsupported',
        status: null,
        statusError: { code: 'unsupported', message: 'checkInput', retry: 'never' },
        spenderState: 'none',
        shieldSpender: null,
        commonProofRequirements: [],
        assets: [],
        assetsError: null,
        canReadAllowances: false,
        canShield: false,
        canCheckProofResources: false,
        canPrivateSpend: false,
        configEpoch: state.configEpoch + 1,
        shieldConsentValid: false,
        privateSpendConsentValid: false,
      })
      return false
    }

    setState({
      selectedChainId: chainId,
      selectedWalletId: walletId,
      availability: 'loading',
      statusError: null,
      assetsError: null,
      ...(prevChainId !== chainId
        ? {
            status: null,
            spenderState: 'none' as SpenderState,
            shieldSpender: null,
            commonProofRequirements: [],
            assets: [],
            canReadAllowances: false,
            canShield: false,
            canCheckProofResources: false,
            canPrivateSpend: false,
            shieldConsentValid: false,
            privateSpendConsentValid: false,
          }
        : {}),
    })

    const statusRes = await client.getNetworkStatus({ chainId })
    if (!queries.isCurrent('network_config', token)) {
      return false
    }

    if (!statusRes.ok) {
      assetsByKey.clear()
      const availability: NetworkAvailability =
        statusRes.error.code === 'unsupported' ? 'unsupported' : 'unavailable'
      setState({
        availability,
        status: null,
        statusError: statusRes.error,
        spenderState: 'none',
        shieldSpender: null,
        commonProofRequirements: [],
        assets: [],
        canReadAllowances: false,
        canShield: false,
        canCheckProofResources: false,
        canPrivateSpend: false,
        configEpoch: state.configEpoch + 1,
        shieldConsentValid: false,
        privateSpendConsentValid: false,
      })
      return false
    }

    const status = statusRes.result

    // Match returned chainId to requested chainId strictly.
    if (status.chainId !== chainId) {
      assetsByKey.clear()
      setState({
        availability: 'invalid',
        status: null,
        statusError: { code: 'invalid', message: 'refresh', retry: 'readAgain' },
        spenderState: 'none',
        shieldSpender: null,
        commonProofRequirements: [],
        assets: [],
        canReadAllowances: false,
        canShield: false,
        canCheckProofResources: false,
        canPrivateSpend: false,
        configEpoch: state.configEpoch + 1,
        shieldConsentValid: false,
        privateSpendConsentValid: false,
      })
      return false
    }

    // Load all bounded pages of assets for the selected chain.
    const collectedAssets: DiscoveredAsset[] = []
    const seenAssetIds = new Set<string>()
    const seenCursors = new Set<string>()
    let cursor: Id | undefined
    let assetsError: SafeError | null = null

    for (let pageCount = 0; pageCount < MAX_DISCOVERY_PAGES; pageCount += 1) {
      const page = cursor !== undefined ? { limit: MAX_PAGE_LIMIT, cursor } : { limit: MAX_PAGE_LIMIT }
      const assetsRes = await client.listAssets({ chainId, page })

      if (!queries.isCurrent('network_config', token)) {
        return false
      }
      if (!assetsRes.ok) {
        assetsError = assetsRes.error
        break
      }

      for (const asset of assetsRes.result.items) {
        // Strictly reject assets whose chainId does not match the requested chain.
        if (asset.chainId !== chainId) continue
        if (seenAssetIds.has(asset.assetId)) continue
        seenAssetIds.add(asset.assetId)
        collectedAssets.push(classifyAsset(asset))
      }

      if (assetsRes.result.nextCursor === undefined) {
        break
      }
      if (seenCursors.has(assetsRes.result.nextCursor)) {
        break
      }
      seenCursors.add(assetsRes.result.nextCursor)
      cursor = assetsRes.result.nextCursor
    }

    if (!queries.isCurrent('network_config', token)) {
      return false
    }

    assetsByKey.clear()
    for (const item of collectedAssets) {
      assetsByKey.set(assetScopeKey(item.asset.chainId, item.asset.assetId), item)
    }

    if (!status.available) {
      const allowanceInvalidated = prevSpender !== null || hadShieldConsent
      const proofReadinessInvalidated = prevProofResources.length > 0 || hadPrivateConsent
      setState({
        availability: 'unreachable',
        status: { chainId: status.chainId, available: false },
        statusError: null,
        spenderState: 'none',
        shieldSpender: null,
        commonProofRequirements: [],
        assets: collectedAssets,
        assetsError,
        canReadAllowances: false,
        canShield: false,
        canCheckProofResources: false,
        canPrivateSpend: false,
        configEpoch: state.configEpoch + 1,
        shieldConsentValid: false,
        privateSpendConsentValid: false,
      })
      if (allowanceInvalidated || proofReadinessInvalidated) {
        emitInvalidation({
          reason: reason === 'select' ? 'configChange' : reason,
          chainId,
          allowanceInvalidated,
          shieldConsentInvalidated: allowanceInvalidated && hadShieldConsent,
          proofReadinessInvalidated,
          privateSpendConsentInvalidated: proofReadinessInvalidated && hadPrivateConsent,
        })
      }
      return true
    }

    // Available chain: evaluate optional shieldSpender and required common proofResources.
    const gasPrecision = validateAssetDecimals(status.gasAsset.decimals)
    const gasAssetValid = gasPrecision.ok && status.gasAsset.chainId === chainId
    let spenderState: SpenderState = 'missing'
    let shieldSpender: Public | null = null
    if (status.shieldSpender !== undefined) {
      if (
        status.shieldSpender.kind === 'public' &&
        status.shieldSpender.chainId === chainId
      ) {
        spenderState = 'valid'
        shieldSpender = structuredClone(status.shieldSpender)
      } else {
        spenderState = 'mismatchedChain'
        shieldSpender = null
      }
    }

    const commonProofRequirements = structuredClone(status.proofResources)
    const deploymentChanged = prevDeploymentId !== null && prevDeploymentId !== status.deploymentId
    const spenderChanged = !canonicalValueEqual(prevSpender, shieldSpender)
    const proofRequirementsChanged = !canonicalValueEqual(
      prevProofResources,
      commonProofRequirements,
    )
    const chainChanged = prevChainId !== chainId

    const allowanceInvalidated = chainChanged || deploymentChanged || spenderChanged || spenderState !== 'valid'
    const proofReadinessInvalidated = chainChanged || deploymentChanged || proofRequirementsChanged
    const nextShieldConsentValid = hadShieldConsent && !allowanceInvalidated
    const nextPrivateConsentValid = hadPrivateConsent && !proofReadinessInvalidated

    setState({
      availability: 'available',
      status: structuredClone(status),
      statusError: null,
      spenderState,
      shieldSpender,
      commonProofRequirements,
      assets: collectedAssets,
      assetsError,
      canReadAllowances: spenderState === 'valid' && shieldSpender !== null,
      canShield: gasAssetValid && spenderState === 'valid' && shieldSpender !== null,
      canCheckProofResources: true,
      canPrivateSpend: true,
      configEpoch: state.configEpoch + 1,
      shieldConsentValid: nextShieldConsentValid,
      privateSpendConsentValid: nextPrivateConsentValid,
    })

    if (
      (reason !== 'select' && (allowanceInvalidated || proofReadinessInvalidated)) ||
      (prevChainId !== null && (deploymentChanged || spenderChanged || proofRequirementsChanged))
    ) {
      emitInvalidation({
        reason: reason === 'select' ? 'configChange' : reason,
        chainId,
        allowanceInvalidated,
        shieldConsentInvalidated: allowanceInvalidated && hadShieldConsent,
        proofReadinessInvalidated,
        privateSpendConsentInvalidated: proofReadinessInvalidated && hadPrivateConsent,
      })
    }

    return true
  }

  async function selectNetwork(chainId: UInt, walletId: Id | null = state.selectedWalletId): Promise<boolean> {
    return loadNetworkConfig(chainId, walletId, 'select')
  }

  async function refreshSelectedNetwork(
    walletId: Id | null = state.selectedWalletId,
  ): Promise<boolean> {
    if (state.selectedChainId === null) {
      return false
    }
    return loadNetworkConfig(state.selectedChainId, walletId, 'refresh')
  }

  async function handleNetworkRefresh(
    walletId: Id | null = state.selectedWalletId,
  ): Promise<boolean> {
    await loadNetworks()
    if (state.selectedChainId === null) {
      return true
    }
    return loadNetworkConfig(state.selectedChainId, walletId, 'refresh')
  }

  async function handleScopeChange(scope: Scope | null): Promise<boolean> {
    queries.invalidate('network_config')
    const hadShieldConsent = state.shieldConsentValid
    const hadPrivateConsent = state.privateSpendConsentValid

    if (scope === null) {
      assetsByKey.clear()
      setState({
        selectedChainId: null,
        selectedWalletId: null,
        availability: 'idle',
        status: null,
        statusError: null,
        spenderState: 'none',
        shieldSpender: null,
        commonProofRequirements: [],
        assets: [],
        assetsError: null,
        canReadAllowances: false,
        canShield: false,
        canCheckProofResources: false,
        canPrivateSpend: false,
        configEpoch: state.configEpoch + 1,
        shieldConsentValid: false,
        privateSpendConsentValid: false,
      })
      emitInvalidation({
        reason: 'scopeChange',
        chainId: null,
        allowanceInvalidated: true,
        shieldConsentInvalidated: hadShieldConsent,
        proofReadinessInvalidated: true,
        privateSpendConsentInvalidated: hadPrivateConsent,
      })
      return true
    }

    // Scope change invalidates prior wallet/chain consent and cached checks immediately.
    setState({
      shieldConsentValid: false,
      privateSpendConsentValid: false,
    })
    emitInvalidation({
      reason: 'scopeChange',
      chainId: scope.chainId,
      allowanceInvalidated: true,
      shieldConsentInvalidated: hadShieldConsent,
      proofReadinessInvalidated: true,
      privateSpendConsentInvalidated: hadPrivateConsent,
    })

    return loadNetworkConfig(scope.chainId, scope.walletId, 'scopeChange')
  }

  async function handleResume(scope: Scope | null): Promise<boolean> {
    queries.invalidate()
    const hadShieldConsent = state.shieldConsentValid
    const hadPrivateConsent = state.privateSpendConsentValid
    setState({
      shieldConsentValid: false,
      privateSpendConsentValid: false,
    })
    emitInvalidation({
      reason: 'resume',
      chainId: scope?.chainId ?? state.selectedChainId,
      allowanceInvalidated: true,
      shieldConsentInvalidated: hadShieldConsent,
      proofReadinessInvalidated: true,
      privateSpendConsentInvalidated: hadPrivateConsent,
    })

    await loadNetworks()
    const targetChain = scope?.chainId ?? state.selectedChainId
    const targetWallet = scope?.walletId ?? state.selectedWalletId
    if (targetChain === null) {
      return true
    }
    return loadNetworkConfig(targetChain, targetWallet, 'resume')
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    loadNetworks,
    selectNetwork,
    refreshSelectedNetwork,
    handleNetworkRefresh,
    handleScopeChange,
    handleResume,
    markShieldConsentRecorded() {
      if (state.canShield) {
        setState({ shieldConsentValid: true })
      }
    },
    markPrivateSpendConsentRecorded() {
      if (state.canPrivateSpend) {
        setState({ privateSpendConsentValid: true })
      }
    },
    getAsset(chainId, assetId) {
      return assetsByKey.get(assetScopeKey(chainId, assetId)) ?? null
    },
    getScopedProofResources(scope) {
      if (state.availability !== 'available' || state.selectedChainId !== scope.chainId) {
        return []
      }
      return state.commonProofRequirements.map(req => ({
        scope: { walletId: scope.walletId, chainId: scope.chainId },
        resourceId: req.resourceId,
        version: req.version,
      }))
    },
    canReadAllowances(scope) {
      return (
        state.availability === 'available' &&
        state.selectedChainId === scope.chainId &&
        state.spenderState === 'valid' &&
        state.shieldSpender !== null &&
        state.shieldSpender.chainId === scope.chainId
      )
    },
    canEstimateAsset(scope, kind, assetId) {
      if (state.selectedChainId !== scope.chainId) {
        return { ok: false, reason: 'networkMismatch' }
      }
      if (state.availability === 'unsupported') {
        return { ok: false, reason: 'unsupportedNetwork' }
      }
      if (state.availability !== 'available') {
        return { ok: false, reason: 'networkUnavailable' }
      }
      if (kind === 'shield' && (!state.canShield || state.shieldSpender === null)) {
        return { ok: false, reason: 'missingShieldSpender' }
      }
      const discovered = assetsByKey.get(assetScopeKey(scope.chainId, assetId))
      if (!discovered) {
        return { ok: false, reason: 'unknownAsset' }
      }
      if (!discovered.precisionValid) {
        return { ok: false, reason: discovered.precisionError ?? 'unsupportedPrecision' }
      }
      return { ok: true }
    },
  }
}
