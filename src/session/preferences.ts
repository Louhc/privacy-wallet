import type {
  BackendClient,
  Id,
  Method,
  NetworkStatus,
  SafeError,
  Settings,
  Unsubscribe,
  WriteCoordinator,
} from '../backend/client'
import type { CapabilityGates } from '../app/bootstrap'

export type PreferencesStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface PreferencesState {
  readonly walletId: Id | null
  readonly settings: Settings | null
  readonly status: PreferencesStatus
  readonly error: SafeError | null
  readonly pending: boolean
  readonly conflictReloaded: boolean
}

export interface PreferencesController {
  getState(): PreferencesState
  subscribe(listener: () => void): Unsubscribe
  load(walletId: Id): Promise<boolean>
  save(
    walletId: Id,
    changes: Settings,
    onNetworkChange: (chainId: string) => Promise<void>,
  ): Promise<boolean>
  clear(): void
}

export function createPreferencesController(
  client: BackendClient,
  coordinator: WriteCoordinator,
): PreferencesController {
  const listeners = new Set<() => void>()
  let token = 0
  let state: PreferencesState = {
    walletId: null,
    settings: null,
    status: 'idle',
    error: null,
    pending: false,
    conflictReloaded: false,
  }

  function setState(patch: Partial<PreferencesState>): void {
    state = { ...state, ...patch }
    for (const listener of [...listeners]) listener()
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async load(walletId) {
      const current = ++token
      setState({ walletId, settings: null, status: 'loading', error: null, pending: false, conflictReloaded: false })
      const reply = await client.getSettings({ context: { walletId } })
      if (current !== token) return false
      if (!reply.ok) {
        setState({ settings: null, status: 'unavailable', error: reply.error })
        return false
      }
      setState({ settings: reply.result, status: 'ready', error: null })
      return true
    },
    async save(walletId, changes, onNetworkChange) {
      const current = ++token
      setState({ walletId, pending: true, error: null, conflictReloaded: false })
      const outcome = await coordinator.execute(
        'update_settings',
        { context: { walletId }, changes },
        {
          actionKey: `settings:${walletId}`,
          conflictKeys: [`settings:${walletId}`],
        },
      )
      if (current !== token) return false
      if (outcome.status === 'rejected' && outcome.error.code === 'conflict') {
        const confirmed = await client.getSettings({ context: { walletId } })
        if (current !== token) return false
        if (confirmed.ok) {
          setState({
            settings: confirmed.result,
            status: 'ready',
            pending: false,
            error: outcome.error,
            conflictReloaded: true,
          })
        } else {
          setState({ settings: null, status: 'unavailable', pending: false, error: outcome.error })
        }
        return false
      }
      if (outcome.status !== 'completed') {
        if (outcome.status !== 'suppressed' && outcome.status !== 'blocked' && outcome.status !== 'masked') {
          setState({ pending: false, error: outcome.error })
        } else {
          setState({ pending: false })
        }
        return false
      }
      const previous = state.settings
      setState({ settings: outcome.result, status: 'ready', pending: false, error: null, conflictReloaded: false })
      if (previous?.network !== outcome.result.network) {
        await onNetworkChange(outcome.result.network)
      }
      return true
    },
    clear() {
      token += 1
      setState({ walletId: null, settings: null, status: 'idle', error: null, pending: false, conflictReloaded: false })
    },
  }
}

export function getPreferredSubmissionMethod(
  settings: Settings | null,
  gates: CapabilityGates,
  networkStatus: Extract<NetworkStatus, { available: true }>,
): Method | undefined {
  const preferred = settings?.preferredMethod
  return preferred && gates.canUseMethod(preferred) && networkStatus.methods.includes(preferred)
    ? preferred
    : undefined
}
