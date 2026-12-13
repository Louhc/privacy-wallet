import type {
  Capabilities,
  Id,
  RequestByCommand,
  SafeError,
  Settings,
} from '../client'
import { DEFAULT_AUTO_LOCK_SECONDS, type MockWalletRecord } from './fixtures/wallets'
import type { MockNetworkRecord } from './fixtures/holdings'

export interface SettingsStoreContext {
  readonly settings: Map<Id, Settings>
  readonly networks: Map<string, MockNetworkRecord>
  readonly wallets: Map<Id, MockWalletRecord>
  readonly getCapabilities: () => Capabilities
  readonly enforceAutoLocks: () => void
  readonly nowMs: () => number
  readonly emitRefresh: (topic: 'settings' | 'network') => void
  readonly assertWalletAccess: (
    callerId: string,
    walletId: Id,
    options?: { requireUnlocked?: boolean; requireAction?: 'settings' },
  ) => MockWalletRecord | SafeError
}

function isSafeError(value: unknown): value is SafeError {
  return value !== null && typeof value === 'object' && 'code' in value
}

function access(
  store: SettingsStoreContext,
  callerId: string,
  walletId: Id,
): MockWalletRecord | SafeError {
  store.enforceAutoLocks()
  return store.assertWalletAccess(callerId, walletId, {
    requireUnlocked: true,
    requireAction: 'settings',
  })
}

function currentSettings(store: SettingsStoreContext, wallet: MockWalletRecord): Settings {
  const saved = store.settings.get(wallet.walletId)
  if (saved) return saved
  const capabilities = store.getCapabilities()
  const network = wallet.scanOrigin && capabilities.networks.includes(wallet.scanOrigin.chainId)
    ? wallet.scanOrigin.chainId
    : capabilities.networks[0]
  if (!network) return { network: '0', autoLockSeconds: String(DEFAULT_AUTO_LOCK_SECONDS), revision: '1' }
  return {
    network,
    autoLockSeconds: String(wallet.autoLockSeconds ?? DEFAULT_AUTO_LOCK_SECONDS),
    revision: '1',
  }
}

function validateSettings(
  store: SettingsStoreContext,
  changes: Settings,
): SafeError | null {
  const capabilities = store.getCapabilities()
  if (!capabilities.networks.includes(changes.network)) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  const network = store.networks.get(changes.network)
  if (!network?.status.available || network.status.chainId !== changes.network) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }
  if (
    changes.preferredMethod !== undefined &&
    (!capabilities.methods.includes(changes.preferredMethod) ||
      !network.status.methods.includes(changes.preferredMethod))
  ) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }
  const autoLockSeconds = Number(changes.autoLockSeconds)
  if (!Number.isSafeInteger(autoLockSeconds) || autoLockSeconds <= 0) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  return null
}

export function handleGetSettings(
  store: SettingsStoreContext,
  request: RequestByCommand<'get_settings'>,
  callerId: string,
): Settings | SafeError {
  const wallet = access(store, callerId, request.args.context.walletId)
  if (isSafeError(wallet)) return wallet
  return structuredClone(currentSettings(store, wallet))
}

export function handleUpdateSettings(
  store: SettingsStoreContext,
  request: RequestByCommand<'update_settings'>,
  callerId: string,
): Settings | SafeError {
  const { context, changes } = request.args
  const wallet = access(store, callerId, context.walletId)
  if (isSafeError(wallet)) return wallet
  const current = currentSettings(store, wallet)
  if (current.revision !== changes.revision) {
    return { code: 'conflict', message: 'refresh', retry: 'readAgain' }
  }
  const invalid = validateSettings(store, changes)
  if (invalid) return invalid
  const updated: Settings = {
    network: changes.network,
    autoLockSeconds: changes.autoLockSeconds,
    ...(changes.preferredMethod !== undefined ? { preferredMethod: changes.preferredMethod } : {}),
    revision: (BigInt(current.revision) + 1n).toString(),
  }
  const networkChanged = current.network !== updated.network
  store.settings.set(context.walletId, updated)
  wallet.autoLockSeconds = Number(updated.autoLockSeconds)
  if (!wallet.locked) wallet.lastActiveMs = store.nowMs()
  store.emitRefresh('settings')
  if (networkChanged) store.emitRefresh('network')
  return structuredClone(updated)
}
