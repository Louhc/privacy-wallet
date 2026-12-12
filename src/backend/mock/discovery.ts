import type {
  Asset,
  Capabilities,
  CommandResult,
  NetworkStatus,
  Page,
  RequestByCommand,
  SafeError,
  UInt,
} from '../client'
import type { MockNetworkRecord } from './fixtures/holdings'

export interface DiscoveryStoreContext {
  readonly networks: Map<string, MockNetworkRecord>
  getCapabilities(): Capabilities
  emitRefresh(topic: 'network' | 'resources'): void
  paginate<T>(
    items: readonly T[],
    page: Page,
    binding: {
      callerId: string
      command: 'list_networks' | 'list_assets'
      scopeKey: string
      filterKey: string
      orderKey: string
    },
  ): { items: T[]; nextCursor?: string } | SafeError
}

function isSupportedNetwork(store: DiscoveryStoreContext, chainId: UInt): boolean {
  return store.getCapabilities().networks.includes(chainId) && store.networks.has(chainId)
}

export function handleListNetworks(
  store: DiscoveryStoreContext,
  request: RequestByCommand<'list_networks'>,
  callerId: string,
): CommandResult<'list_networks'> | SafeError {
  const supported = new Set(store.getCapabilities().networks)
  const items = [...store.networks.values()]
    .filter(entry => supported.has(entry.network.chainId))
    .sort((a, b) => {
      const left = BigInt(a.network.chainId)
      const right = BigInt(b.network.chainId)
      if (left < right) return -1
      if (left > right) return 1
      return 0
    })
    .map(entry => structuredClone(entry.network))

  return store.paginate(items, request.args.page, {
    callerId,
    command: 'list_networks',
    scopeKey: 'global',
    filterKey: 'all',
    orderKey: 'chainId:asc',
  })
}

export function handleGetNetworkStatus(
  store: DiscoveryStoreContext,
  request: RequestByCommand<'get_network_status'>,
): NetworkStatus | SafeError {
  const { chainId } = request.args
  if (!isSupportedNetwork(store, chainId)) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  const entry = store.networks.get(chainId)!
  if (!entry.status.available) {
    return {
      chainId: entry.status.chainId,
      available: false,
    }
  }
  return {
    chainId: entry.status.chainId,
    available: true,
    ...(entry.status.height !== undefined ? { height: entry.status.height } : {}),
    ...(entry.status.shieldSpender !== undefined
      ? { shieldSpender: structuredClone(entry.status.shieldSpender) }
      : {}),
    proofResources: structuredClone(entry.status.proofResources),
  }
}

export function handleListAssets(
  store: DiscoveryStoreContext,
  request: RequestByCommand<'list_assets'>,
  callerId: string,
): CommandResult<'list_assets'> | SafeError {
  const { chainId, page } = request.args
  if (!isSupportedNetwork(store, chainId)) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  const entry = store.networks.get(chainId)!
  const items = [...entry.assets]
    .sort((a, b) => a.assetId.localeCompare(b.assetId))
    .map(asset => structuredClone(asset))

  return store.paginate(items, page, {
    callerId,
    command: 'list_assets',
    scopeKey: chainId,
    filterKey: 'all',
    orderKey: 'assetId:asc',
  })
}

export function updateNetworkStatusInStore(
  store: DiscoveryStoreContext,
  chainId: UInt,
  status: NetworkStatus,
  options?: { emitRefresh?: boolean },
): boolean {
  const existing = store.networks.get(chainId)
  if (!existing) return false

  const prevProofResources = existing.status.available ? existing.status.proofResources : null
  const nextProofResources = status.available ? status.proofResources : null
  const proofResourcesChanged =
    JSON.stringify(prevProofResources) !== JSON.stringify(nextProofResources)

  existing.status = structuredClone(status)

  if (options?.emitRefresh !== false) {
    store.emitRefresh('network')
    if (proofResourcesChanged) {
      store.emitRefresh('resources')
    }
  }
  return true
}

export function updateNetworkAssetsInStore(
  store: DiscoveryStoreContext,
  chainId: UInt,
  assets: readonly Asset[],
  options?: { emitRefresh?: boolean },
): boolean {
  const existing = store.networks.get(chainId)
  if (!existing) return false
  existing.assets = assets.map(asset => structuredClone(asset))
  if (options?.emitRefresh !== false) {
    store.emitRefresh('network')
  }
  return true
}
