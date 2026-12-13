import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import {
  CONTRACT_VERSION,
  createWriteCoordinator,
  type BackendClient,
  type Id,
  type ImportChoice,
  type Sample,
  type UInt,
  type WalletSetup,
} from '../backend/client'
import {
  createBootstrapController,
  createInitialBootstrapState,
  type BootstrapState,
} from './bootstrap'
import { NativeUnavailable } from './NativeUnavailable'
import { Activity } from '../features/activity/Activity'
import { ContactsPanel } from '../features/contacts/ContactsPanel'
import { HoldingsDashboard } from '../features/holdings/HoldingsDashboard'
import { LockControls } from '../features/onboarding/LockControls'
import { ProtectedOnboarding } from '../features/onboarding/ProtectedOnboarding'
import { PublicAccountControl } from '../features/onboarding/PublicAccountControl'
import type { SampleOnboardingProps } from '../features/onboarding/SampleOnboarding'
import { PaymentFlow } from '../features/payments/PaymentFlow'
import { ShieldFlow } from '../features/payments/ShieldFlow'
import { PreferencesForm } from '../features/preferences/PreferencesForm'
import {
  WalletSwitcher,
  getEffectiveWalletPermissions,
} from '../features/onboarding/WalletSwitcher'
import {
  createSafeDiagnosticSummary,
  createSensitiveCleanupRegistry,
} from '../session/privacy'
import { createObservationLifecycle } from '../session/records'
import { createPaymentRecovery } from '../session/recovery'
import {
  createPreferencesController,
  getPreferredSubmissionMethod,
} from '../session/preferences'
import {
  createDiscoveryController,
  type DiscoveryState,
} from '../session/discovery'
import {
  createWalletScopeController,
  type WalletScopeController,
  type WalletScopeState,
} from '../session/wallet-scope'
import { AppShell, type NavItem } from '../ui/AppShell'
import { StatusView } from '../ui/StatusView'
import '../ui/styles.css'

export interface AppEnvironment {
  readonly label: string
  readonly allowSampleInteractions: boolean
  readonly demoBannerText?: string
}

export interface AppProps {
  readonly client: BackendClient
  readonly environment: AppEnvironment
  readonly nowMs?: () => number
  readonly sampleOnboarding?: ComponentType<SampleOnboardingProps>
}

type SectionId = 'overview' | 'payments' | 'activity' | 'contacts' | 'preferences'
type PaymentKind = 'shield' | 'transfer' | 'unshield'

export function App({ client, environment, nowMs, sampleOnboarding: SampleOnboardingComponent }: AppProps) {
  const [bootstrap, setBootstrap] = useState<BootstrapState>(createInitialBootstrapState)
  const [activeSection, setActiveSection] = useState<SectionId>('overview')
  const [paymentKind, setPaymentKind] = useState<PaymentKind>('shield')
  const [announcement, setAnnouncement] = useState('')

  const lifecycleRef = useRef(createObservationLifecycle())
  const cleanupRef = useRef(createSensitiveCleanupRegistry())
  const bootstrapControllerRef = useRef<ReturnType<typeof createBootstrapController> | null>(null)
  const writeCoordinator = useMemo(() => createWriteCoordinator(client), [client])
  const bootstrapRef = useRef(bootstrap)
  bootstrapRef.current = bootstrap

  const walletScope = useMemo<WalletScopeController>(() => {
    return createWalletScopeController({
      client,
      writeCoordinator,
      lifecycle: lifecycleRef.current,
      cleanup: cleanupRef.current,
    })
  }, [client, writeCoordinator])

  const discovery = useMemo(() => createDiscoveryController({
    client,
    getCapabilities: () => bootstrapRef.current.capabilities,
  }), [client])
  const preferences = useMemo(() => createPreferencesController(client, writeCoordinator), [client, writeCoordinator])
  const [preferencesState, setPreferencesState] = useState(() => preferences.getState())
  const preferencesStateRef = useRef(preferencesState)
  preferencesStateRef.current = preferencesState
  const [discoveryState, setDiscoveryState] = useState<DiscoveryState>(() => discovery.getState())
  const [scopedRefreshVersion, setScopedRefreshVersion] = useState(0)
  const [scopeState, setScopeState] = useState<WalletScopeState>(() => walletScope.getState())

  useEffect(() => {
    setDiscoveryState(discovery.getState())
    return discovery.subscribe(() => setDiscoveryState(discovery.getState()))
  }, [discovery])

  useEffect(() => {
    setScopeState(walletScope.getState())
    return walletScope.subscribe(() => {
      setScopeState(walletScope.getState())
    })
  }, [walletScope])

  useEffect(() => {
    setPreferencesState(preferences.getState())
    return preferences.subscribe(() => setPreferencesState(preferences.getState()))
  }, [preferences])

  const allowSample = environment.allowSampleInteractions

  const runCheck = useCallback(async () => {
    const controller = bootstrapControllerRef.current
    if (!controller) return false
    const result = await controller.check()
    if (!result) return false
    if (result.phase !== 'ready') {
      walletScope.handleDisconnect()
      setAnnouncement(`Wallet service status: ${result.phase}.`)
      return false
    }
    setAnnouncement('Wallet service compatibility check succeeded.')
    await walletScope.refreshWallets()
    return true
  }, [walletScope])

  useEffect(() => {
    let active = true
    const controller = createBootstrapController(
      client,
      { allowSampleInteractions: allowSample },
      nextState => {
        if (active) {
          setBootstrap(nextState)
        }
      },
    )
    bootstrapControllerRef.current = controller

    const detachRefresh = client.onRefresh(notice => {
      if (!active) return
      if (notice.topic === 'capabilities') {
        void runCheck()
      } else if (notice.topic === 'wallet') {
        void walletScope.handleWalletRefreshNotice()
      } else {
        if (notice.topic === 'settings') {
          const current = walletScope.getState()
          if (
            current.session.selectedWallet !== null &&
            current.session.lockState === 'unlocked' &&
            current.session.wallet?.kind === 'unlocked' &&
            current.session.wallet.allowed.includes('settings') &&
            !preferencesStateRef.current.pending
          ) {
            void preferences.load(current.session.selectedWallet)
          }
        }
        if (notice.topic === 'network') {
          void discovery.handleNetworkRefresh(walletScope.getState().session.selectedWallet)
        }
        if (notice.topic === 'operations') {
          queueMicrotask(() => {
            if (active) {
              void walletScope.refreshPendingRequests({ blockDuringFetch: false })
            }
          })
        }
        setScopedRefreshVersion(version => version + 1)
      }
    })

    void runCheck()

    const lifecycle = lifecycleRef.current
    const cleanup = cleanupRef.current

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lifecycle.suspend()
      } else if (document.visibilityState === 'visible') {
        void walletScope.handleResume(() => runCheck())
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      active = false
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      detachRefresh()
      lifecycle.detachAll()
      cleanup.clearAll('unmount')
    }
  }, [client, allowSample, discovery, preferences, runCheck, walletScope])

  const effectivePermissions = useMemo(
    () =>
      getEffectiveWalletPermissions(
        scopeState.session.wallet,
        scopeState.session.masked,
        bootstrap.gates,
      ),
    [scopeState.session.wallet, scopeState.session.masked, bootstrap.gates],
  )

  const activeWalletUnlocked =
    !scopeState.session.masked &&
    scopeState.session.lockState === 'unlocked' &&
    scopeState.session.wallet?.kind === 'unlocked'
  const selectedWalletId = scopeState.session.selectedWallet
  const selectedChainId = scopeState.session.chainId
  const selectedGeneration = scopeState.session.generation
  const paymentRecoveryScopeRef = useRef({
    walletId: selectedWalletId,
    chainId: selectedChainId,
    generation: selectedGeneration,
    unlocked: activeWalletUnlocked,
  })
  paymentRecoveryScopeRef.current = {
    walletId: selectedWalletId,
    chainId: selectedChainId,
    generation: selectedGeneration,
    unlocked: activeWalletUnlocked,
  }
  const paymentRecovery = useMemo(() => createPaymentRecovery(
    client,
    writeCoordinator,
    {
      walletId: selectedWalletId ?? 'no-wallet-selected',
      chainId: selectedChainId ?? '0',
    },
    () => {
      const current = paymentRecoveryScopeRef.current
      return current.unlocked &&
        current.walletId === selectedWalletId &&
        current.chainId === selectedChainId &&
        current.generation === selectedGeneration
    },
  ), [client, writeCoordinator, selectedWalletId, selectedChainId, selectedGeneration])

  useEffect(() => {
    if (activeWalletUnlocked && selectedWalletId && effectivePermissions.has('settings')) {
      void preferences.load(selectedWalletId)
    } else {
      preferences.clear()
    }
  }, [activeWalletUnlocked, selectedWalletId, selectedGeneration, effectivePermissions, preferences])

  useEffect(() => {
    if (effectivePermissions.has(paymentKind)) return
    const next = (['shield', 'transfer', 'unshield'] as const)
      .find(kind => effectivePermissions.has(kind))
    if (next) setPaymentKind(next)
  }, [effectivePermissions, paymentKind])

  useEffect(() => {
    let active = true
    if (bootstrap.phase !== 'ready' || !activeWalletUnlocked || selectedWalletId === null) {
      void discovery.handleScopeChange(null)
      return () => {
        active = false
      }
    }

    const confirmedPreferences = effectivePermissions.has('settings') &&
      preferencesState.walletId === selectedWalletId &&
      preferencesState.status === 'ready' &&
      preferencesState.settings !== null
      ? preferencesState.settings
      : null
    const preferencesSettled = !effectivePermissions.has('settings') ||
      (preferencesState.walletId === selectedWalletId &&
        ['ready', 'unavailable'].includes(preferencesState.status))
    if (
      selectedChainId !== null &&
      confirmedPreferences !== null &&
      confirmedPreferences.network !== selectedChainId &&
      bootstrap.gates.canUseNetwork(confirmedPreferences.network)
    ) {
      void walletScope.selectNetwork(confirmedPreferences.network)
    } else if (selectedChainId === null) {
      const selectDefaultNetwork = async () => {
        if (!preferencesSettled) return
        const loaded = await discovery.loadNetworks()
        const available = discovery.getState().networks.filter(network =>
          bootstrap.gates.canUseNetwork(network.chainId))
        const preferred = confirmedPreferences !== null &&
          available.some(network => network.chainId === confirmedPreferences.network)
          ? confirmedPreferences.network
          : null
        const firstNetwork = preferred ?? available[0]?.chainId
        if (active && loaded && firstNetwork) {
          await walletScope.selectNetwork(firstNetwork)
        }
      }
      void selectDefaultNetwork()
    } else {
      void discovery.handleScopeChange({
        walletId: selectedWalletId,
        chainId: selectedChainId,
      })
    }

    return () => {
      active = false
    }
  }, [
    activeWalletUnlocked,
    bootstrap.phase,
    bootstrap.checkedCount,
    discovery,
    effectivePermissions,
    preferencesState.settings,
    preferencesState.status,
    preferencesState.walletId,
    selectedChainId,
    selectedGeneration,
    selectedWalletId,
    walletScope,
  ])

  const navItems: readonly NavItem[] = useMemo(() => {
    const ready = bootstrap.phase === 'ready'
    const gates = bootstrap.gates
    const unlocked = !scopeState.session.masked && scopeState.session.lockState === 'unlocked'

    const canOverview = ready && gates.canPerformAction('view')
    const canPay =
      ready &&
      unlocked &&
      (effectivePermissions.has('shield') ||
        effectivePermissions.has('transfer') ||
        effectivePermissions.has('unshield'))
    const canActivity = ready && unlocked && effectivePermissions.has('view')
    const canContacts = ready && unlocked && effectivePermissions.has('contacts')
    const canSettings = ready && unlocked && effectivePermissions.has('settings')

    return [
      { id: 'overview', label: 'Overview', disabled: !canOverview },
      { id: 'payments', label: 'Payments', disabled: !canPay },
      { id: 'activity', label: 'Activity', disabled: !canActivity },
      { id: 'contacts', label: 'Contacts', disabled: !canContacts },
      { id: 'preferences', label: 'Preferences', disabled: !canSettings },
    ]
  }, [bootstrap, scopeState.session.masked, scopeState.session.lockState, effectivePermissions])

  // If the active section becomes disabled (e.g., on lock or wallet switch), return to overview.
  useEffect(() => {
    const currentNav = navItems.find(item => item.id === activeSection)
    if (currentNav?.disabled && activeSection !== 'overview') {
      setActiveSection('overview')
    }
  }, [navItems, activeSection])

  const handleReconnect = useCallback(() => {
    void runCheck()
  }, [runCheck])

  const handleCreateSample = useCallback(
    async (setup: Sample) => {
      const created = await walletScope.createSampleWallet(setup)
      if (created) {
        setAnnouncement('Created and loaded sample wallet.')
      }
    },
    [walletScope],
  )

  const handleImportSample = useCallback(
    async (importChoice: Sample, scanOrigin?: { chainId: UInt; height: UInt }) => {
      const imported = await walletScope.importSampleWallet(importChoice, scanOrigin)
      if (imported) {
        setAnnouncement('Imported and loaded sample wallet.')
      }
    },
    [walletScope],
  )

  const handleCreateProtected = useCallback(
    async (setup: WalletSetup) => {
      const created = await walletScope.createWallet(setup)
      if (created?.status === 'completed') {
        setAnnouncement('Created and loaded a wallet through the protected service interaction.')
      } else if (created?.status === 'pending' || created?.status === 'interrupted') {
        setAnnouncement(`Protected wallet creation ${created.status}.`)
      }
    },
    [walletScope],
  )

  const handleRestoreProtected = useCallback(
    async (importChoice: ImportChoice) => {
      const restored = await walletScope.importWallet(importChoice)
      if (restored?.status === 'completed') {
        setAnnouncement('Restored and loaded a wallet through the protected service interaction.')
      } else if (restored?.status === 'pending' || restored?.status === 'interrupted') {
        setAnnouncement(`Protected wallet restore ${restored.status}.`)
      }
    },
    [walletScope],
  )

  const handleSelectPublicAccount = useCallback(() => {
    const interaction = bootstrap.gates.protectedInteractionsAllowed
      ? { kind: 'protected', purpose: 'selectAccount' } as const
      : bootstrap.gates.sampleInteractionsAllowed && scopeState.account?.kind === 'linked'
        ? { kind: 'sample', accountId: scopeState.account.accountId } as const
        : null
    if (!interaction) return
    void walletScope.selectPublicAccount(interaction).then(selected => {
      if (selected) setScopedRefreshVersion(version => version + 1)
    })
    setAnnouncement(bootstrap.gates.protectedInteractionsAllowed
      ? 'Protected public account selection requested.'
      : 'Sample public account selection requested.')
  }, [bootstrap.gates, scopeState.account, walletScope])

  const handleDisconnectPublicAccount = useCallback(() => {
    void walletScope.selectPublicAccount({ kind: 'disconnect' }).then(disconnected => {
      if (disconnected) setScopedRefreshVersion(version => version + 1)
    })
    setAnnouncement('Public account disconnection requested. Refreshing wallet and account state.')
  }, [walletScope])

  const handleSelectWallet = useCallback(
    (walletId: Id) => {
      void walletScope.selectWallet(walletId)
      setAnnouncement('Switched selected wallet and cleared prior private views.')
    },
    [walletScope],
  )

  const handleRefreshWallets = useCallback(() => {
    void walletScope.refreshWallets()
  }, [walletScope])

  const handleRefreshPermissions = useCallback(() => {
    void walletScope.reloadSelectedWallet()
  }, [walletScope])

  const handleLock = useCallback(() => {
    void walletScope.lockActiveWallet()
    setAnnouncement('Wallet lock requested. Sensitive views hidden.')
  }, [walletScope])

  const handleUnlockSample = useCallback(() => {
    void walletScope.unlockActiveWallet()
    setAnnouncement('Sample unlock requested.')
  }, [walletScope])

  const handleUnlockProtected = useCallback(() => {
    void walletScope.unlockActiveWallet({ kind: 'protected', purpose: 'unlockWallet' })
    setAnnouncement('Protected unlock requested. Private views remain hidden until confirmation.')
  }, [walletScope])

  const handleReconcileLock = useCallback(() => {
    void walletScope.reconcileLockState()
    setAnnouncement('Refreshing authoritative wallet lock state.')
  }, [walletScope])

  const diagnostic = createSafeDiagnosticSummary({
    bootstrapPhase: bootstrap.phase,
    lockState: scopeState.session.lockState,
    generation: scopeState.session.generation,
    errorCode: bootstrap.error?.code ?? scopeState.walletError?.code ?? null,
  })

  const headerActions = (
    <button
      type="button"
      className="pw-button"
      onClick={handleReconnect}
      disabled={bootstrap.phase === 'loading'}
    >
      Check connection
    </button>
  )

  function renderMainContent() {
    if (bootstrap.phase === 'loading') {
      return (
        <StatusView
          kind="loading"
          title="Checking wallet service"
          description={`Verifying service health and IPC ${CONTRACT_VERSION} capabilities.`}
        />
      )
    }

    if (
      bootstrap.phase === 'unavailable' ||
      bootstrap.phase === 'incompatible' ||
      bootstrap.phase === 'malformed'
    ) {
      return (
        <NativeUnavailable
          phase={bootstrap.phase}
          safeError={bootstrap.error}
          incompatibilityReason={bootstrap.incompatibilityReason}
          onRetry={handleReconnect}
        />
      )
    }

    const { gates } = bootstrap

    if (activeSection === 'payments' && activeWalletUnlocked &&
        (effectivePermissions.has('shield') || effectivePermissions.has('transfer') ||
          effectivePermissions.has('unshield')) &&
        selectedWalletId !== null && selectedChainId !== null &&
        scopeState.session.wallet.kind === 'unlocked') {
      const network = discoveryState.networks.find(item => item.chainId === selectedChainId)
      if (!network || discoveryState.selectedWalletId !== selectedWalletId ||
          discoveryState.selectedChainId !== selectedChainId) {
        return <StatusView kind="loading" title="Preparing payments" description="Loading current network, asset and execution configuration." />
      }
      if (!discoveryState.status?.available) {
        return <StatusView kind="unavailable" title="Payment network unavailable" description="Current network configuration is unavailable; payment actions are disabled." />
      }
      const paymentTabs = (
        <nav className="pw-payment-tabs" aria-label="Payment type">
          {([
            ['shield', 'Shield'],
            ['transfer', 'Private transfer'],
            ['unshield', 'Public withdrawal'],
          ] as const).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              className="pw-button"
              aria-pressed={paymentKind === kind}
              disabled={!effectivePermissions.has(kind) || !gates.canPerformAction(kind)}
              onClick={() => setPaymentKind(kind)}
            >
              {label}
            </button>
          ))}
        </nav>
      )
      const preferredMethod = getPreferredSubmissionMethod(
        preferencesState.settings,
        gates,
        discoveryState.status,
      )
      const sharedProps = {
        client,
        coordinator: writeCoordinator,
        scope: { walletId: selectedWalletId, chainId: selectedChainId },
        generation: selectedGeneration,
        network,
        assets: discoveryState.assets,
        gasAsset: discoveryState.status.gasAsset,
        permissions: effectivePermissions,
        gates,
        locked: false,
        ...(nowMs ? { nowMs } : {}),
      }
      return (
        <>
          {paymentTabs}
          {paymentKind === 'shield' && effectivePermissions.has('shield') ? (
            <ShieldFlow
              key={`${selectedWalletId}:${selectedChainId}:${selectedGeneration}:shield`}
              {...sharedProps}
              deploymentId={discoveryState.status.deploymentId}
              spender={discoveryState.shieldSpender}
              walletAddresses={scopeState.session.wallet.addresses}
            />
          ) : null}
          {paymentKind !== 'shield' && effectivePermissions.has(paymentKind) ? (
            <PaymentFlow
              key={`${selectedWalletId}:${selectedChainId}:${selectedGeneration}:${paymentKind}`}
              {...sharedProps}
              recovery={paymentRecovery}
              kind={paymentKind}
              networkStatus={discoveryState.status}
              configEpoch={discoveryState.configEpoch}
              {...(preferredMethod ? { preferredMethod } : {})}
            />
          ) : null}
        </>
      )
    }

    if (
      activeSection === 'activity' &&
      activeWalletUnlocked &&
      effectivePermissions.has('view') &&
      selectedWalletId !== null &&
      selectedChainId !== null
    ) {
      return (
        <Activity
          key={`${selectedWalletId}:${selectedChainId}:${selectedGeneration}:activity`}
          client={client}
          coordinator={writeCoordinator}
          recovery={paymentRecovery}
          scope={{ walletId: selectedWalletId, chainId: selectedChainId }}
          generation={selectedGeneration}
          assets={discoveryState.assets.map(item => item.asset)}
          gasAsset={discoveryState.status?.available ? discoveryState.status.gasAsset : null}
          permissions={effectivePermissions}
          gates={gates}
          locked={false}
          pendingRequests={scopeState.pendingRequests}
          pendingRequestsError={scopeState.pendingRequestsError}
          refreshVersion={scopedRefreshVersion}
          onRefreshBalances={() => setScopedRefreshVersion(version => version + 1)}
          onRefreshPendingRequests={() => walletScope.refreshPendingRequests({ blockDuringFetch: false })}
        />
      )
    }

    if (activeSection === 'contacts' && activeWalletUnlocked &&
        effectivePermissions.has('contacts') && selectedWalletId && selectedChainId) {
      return (
        <ContactsPanel
          key={`${selectedWalletId}:${selectedGeneration}:contacts`}
          client={client}
          coordinator={writeCoordinator}
          walletId={selectedWalletId}
          chainId={selectedChainId}
          refreshVersion={scopedRefreshVersion}
        />
      )
    }

    if (activeSection === 'preferences' && activeWalletUnlocked &&
        effectivePermissions.has('settings') && selectedWalletId) {
      return (
        <PreferencesForm
          key={`${selectedWalletId}:${selectedGeneration}:preferences`}
          settings={preferencesState.walletId === selectedWalletId ? preferencesState.settings : null}
          status={preferencesState.walletId === selectedWalletId ? preferencesState.status : 'loading'}
          error={preferencesState.error}
          pending={preferencesState.pending}
          conflictReloaded={preferencesState.conflictReloaded}
          networks={discoveryState.networks}
          gates={gates}
          onSave={changes => preferences.save(selectedWalletId, changes, async chainId => {
            await walletScope.selectNetwork(chainId)
            setAnnouncement('Confirmed network preference applied; prior drafts were invalidated.')
          })}
        />
      )
    }

    if (activeSection !== 'overview') {
      return (
        <StatusView
          kind="unavailable"
          title={`${activeSection[0]!.toUpperCase()}${activeSection.slice(1)} unavailable`}
          description="The current wallet, lock state or service permissions do not allow this section."
        />
      )
    }

    return (
      <>
        <section className="pw-panel" aria-label="Service compatibility summary">
          <h2 className="pw-panel-title">Service compatibility verified</h2>
          <dl className="pw-meta-grid">
            <div className="pw-meta-item">
              <dt>IPC Contract</dt>
              <dd>{gates.contractVersion ?? 'Unavailable'}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Supported Networks</dt>
              <dd>{gates.networks.length > 0 ? gates.networks.join(', ') : 'None'}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Submission Methods</dt>
              <dd>{gates.methods.length > 0 ? gates.methods.join(', ') : 'None'}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Signing Mode</dt>
              <dd>{gates.signing}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Session Generation</dt>
              <dd>{diagnostic.generation}</dd>
            </div>
          </dl>
        </section>

        {SampleOnboardingComponent ? (
          <SampleOnboardingComponent
            gates={gates}
            pending={scopeState.onboardingPending}
            error={scopeState.onboardingError}
            lastOnboarded={scopeState.lastOnboarded}
            onCreateSample={handleCreateSample}
            onImportSample={handleImportSample}
          />
        ) : null}

        <ProtectedOnboarding
          gates={gates}
          pending={scopeState.onboardingPending}
          error={scopeState.onboardingError}
          lastOnboarded={scopeState.lastOnboarded}
          onCreate={handleCreateProtected}
          onRestore={handleRestoreProtected}
        />

        <LockControls
          session={scopeState.session}
          gates={gates}
          lockPending={scopeState.lockPending}
          lockAmbiguous={scopeState.lockAmbiguous}
          unlockPending={scopeState.unlockPending}
          walletError={scopeState.walletError}
          onLock={handleLock}
          onUnlockSample={handleUnlockSample}
          onUnlockProtected={handleUnlockProtected}
          onReconcileLock={handleReconcileLock}
        />

        <WalletSwitcher
          wallets={scopeState.wallets}
          walletsStatus={scopeState.walletsStatus}
          walletsError={scopeState.walletsError}
          session={scopeState.session}
          walletLoading={scopeState.walletLoading}
          walletError={scopeState.walletError}
          gates={gates}
          onSelectWallet={handleSelectWallet}
          onRefreshWallets={handleRefreshWallets}
          onRefreshPermissions={handleRefreshPermissions}
        />

        {activeWalletUnlocked && selectedChainId !== null && effectivePermissions.has('view') ? (
          <PublicAccountControl
            account={scopeState.account}
            loading={scopeState.accountLoading}
            pending={scopeState.accountSelectionPending}
            error={scopeState.accountError}
            canSelect={
              effectivePermissions.has('selectAccount') &&
              (gates.protectedInteractionsAllowed ||
                (gates.sampleInteractionsAllowed && scopeState.account?.kind === 'linked'))
            }
            canDisconnect={
              effectivePermissions.has('selectAccount') && scopeState.account?.kind === 'linked'
            }
            signing={gates.signing}
            onSelect={handleSelectPublicAccount}
            onDisconnect={handleDisconnectPublicAccount}
          />
        ) : null}

        {activeWalletUnlocked &&
        selectedWalletId !== null &&
        selectedChainId !== null &&
        discoveryState.selectedWalletId === selectedWalletId &&
        discoveryState.selectedChainId === selectedChainId &&
        effectivePermissions.has('view') ? (
          <HoldingsDashboard
            key={`${selectedWalletId}:${selectedChainId}:${selectedGeneration}`}
            client={client}
            scope={{ walletId: selectedWalletId, chainId: selectedChainId }}
            generation={selectedGeneration}
            discovery={discoveryState}
            permissions={effectivePermissions}
            gates={gates}
            cleanup={cleanupRef.current}
            refreshVersion={scopedRefreshVersion}
          />
        ) : null}
      </>
    )
  }

  return (
    <AppShell
      title="Privacy Wallet"
      environmentLabel={environment.label}
      {...(environment.demoBannerText !== undefined
        ? { demoBannerText: environment.demoBannerText }
        : {})}
      navItems={navItems}
      activeNavId={activeSection}
      onSelectNav={id => setActiveSection(id as SectionId)}
      headerActions={headerActions}
      announcement={announcement}
      bootstrapPhase={bootstrap.phase}
    >
      {renderMainContent()}
    </AppShell>
  )
}
