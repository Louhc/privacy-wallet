import {
  paymentConflictKey,
  walletPaymentBlockKey,
  type Account,
  type AccountSelectionInteraction,
  type BackendClient,
  type CoordinatedWriteResult,
  type Id,
  type ImportChoice,
  type Onboarded,
  type PendingRequest,
  type SafeError,
  type Sample,
  type UInt,
  type UnlockInteraction,
  type Unsubscribe,
  type Wallet,
  type WalletSetup,
  type WalletSummary,
  type WriteCommand,
  type WriteCoordinator,
} from '../backend/client'
import {
  applyVersionedSnapshot,
  createQueryGenerationTracker,
  type ObservationLifecycle,
  type ReturnRefreshOutcome,
  type VersionedRecord,
} from './records'
import {
  createInitialSessionState,
  sessionReducer,
  type SessionAction,
  type SessionState,
} from './reducer'
import type { SensitiveCleanupReason, SensitiveCleanupRegistry } from './privacy'

export type WalletListStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface WalletScopeState {
  readonly session: SessionState
  readonly wallets: readonly WalletSummary[]
  readonly walletsStatus: WalletListStatus
  readonly walletsError: SafeError | null
  readonly walletLoading: boolean
  readonly walletError: SafeError | null
  readonly lockPending: boolean
  readonly lockAmbiguous: boolean
  readonly unlockPending: boolean
  readonly onboardingPending: boolean
  readonly onboardingError: SafeError | null
  readonly lastOnboarded: Onboarded | null
  readonly account: Account | null
  readonly accountLoading: boolean
  readonly accountError: SafeError | null
  readonly accountSelectionPending: boolean
  readonly pendingRequests: readonly PendingRequest[]
  readonly pendingRequestsStatus: WalletListStatus
  readonly pendingRequestsError: SafeError | null
}

export interface WalletScopeControllerOptions {
  readonly client: BackendClient
  readonly writeCoordinator: WriteCoordinator
  readonly lifecycle: ObservationLifecycle
  readonly cleanup: SensitiveCleanupRegistry
  readonly initialChainId?: UInt | null
}

export interface WalletScopeController {
  getState(): WalletScopeState
  subscribe(listener: () => void): Unsubscribe
  refreshWallets(): Promise<boolean>
  selectWallet(walletId: Id | null): Promise<void>
  selectNetwork(chainId: UInt | null): Promise<void>
  reloadSelectedWallet(): Promise<boolean>
  reloadPublicAccount(): Promise<boolean>
  refreshPendingRequests(options?: { blockDuringFetch?: boolean }): Promise<boolean>
  createWallet(setup: WalletSetup): Promise<Onboarded | null>
  importWallet(
    importChoice: ImportChoice,
    scanOrigin?: { chainId: UInt; height: UInt },
  ): Promise<Onboarded | null>
  createSampleWallet(setup: Sample): Promise<Onboarded | null>
  importSampleWallet(
    importChoice: Sample,
    scanOrigin?: { chainId: UInt; height: UInt },
  ): Promise<Onboarded | null>
  selectPublicAccount(interaction: AccountSelectionInteraction): Promise<boolean>
  lockActiveWallet(): Promise<void>
  reconcileLockState(): Promise<boolean>
  unlockActiveWallet(unlockInteraction?: UnlockInteraction): Promise<boolean>
  handleWalletRefreshNotice(): Promise<void>
  handleDisconnect(): void
  handleResume(
    checkCompatibility: () => Promise<boolean>,
    refreshScopedRecords?: () => Promise<void>,
  ): Promise<ReturnRefreshOutcome>
  clearOnboardingError(): void
}

const MAX_CONFLICT_REFETCH_RETRIES = 2
const ONBOARDING_DISCOVERY_KEY = 'pending-discovery:onboarding'

function conflictingWriteFeedback(
  outcome: Extract<CoordinatedWriteResult<WriteCommand>, { status: 'suppressed' | 'blocked' }>,
): SafeError {
  return {
    code: 'blocked',
    message: 'refresh',
    retry: outcome.status === 'suppressed' && outcome.reason === 'inFlight' ? 'readAgain' : 'reconcile',
  }
}

/**
 * Coordinates wallet selection, onboarding, locking/unlocking, permission reloads,
 * disconnection, and resume transitions.
 * - Always masks private state and clears sensitive forms/caches BEFORE awaiting IPC.
 * - Rejects stale generation or older-revision replies even when returning to the same wallet.
 * - Disposes wallet-scoped observations without cancelling backend work.
 */
export function createWalletScopeController(
  options: WalletScopeControllerOptions,
): WalletScopeController {
  const { client, writeCoordinator, lifecycle, cleanup } = options
  const queries = createQueryGenerationTracker()
  const listeners = new Set<() => void>()

  let versionedWallet: VersionedRecord<Wallet> | null = null
  let state: WalletScopeState = {
    session: createInitialSessionState({
      chainId: options.initialChainId ?? null,
    }),
    wallets: [],
    walletsStatus: 'idle',
    walletsError: null,
    walletLoading: false,
    walletError: null,
    lockPending: false,
    lockAmbiguous: false,
    unlockPending: false,
    onboardingPending: false,
    onboardingError: null,
    lastOnboarded: null,
    account: null,
    accountLoading: false,
    accountError: null,
    accountSelectionPending: false,
    pendingRequests: [],
    pendingRequestsStatus: 'idle',
    pendingRequestsError: null,
  }

  function emit(): void {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  function setState(patch: Partial<WalletScopeState>): void {
    state = { ...state, ...patch }
    emit()
  }

  function dispatchSession(action: SessionAction): SessionState {
    const nextSession = sessionReducer(state.session, action)
    state = { ...state, session: nextSession }
    return nextSession
  }

  function pendingDiscoveryKey(walletId: Id): string {
    return `pending-discovery:${walletId}`
  }

  function clearPendingBlocksForWallet(walletId: Id | null): void {
    if (walletId === null) return
    const key = pendingDiscoveryKey(walletId)
    writeCoordinator.syncServicePendingRequests(key, [])
    writeCoordinator.setDiscoveryHold(key, null)
  }

  function maskAndInvalidate(
    action: SessionAction,
    reason: SensitiveCleanupReason,
    extraPatch?: Partial<WalletScopeState>,
  ): SessionState {
    const previousWalletId = state.session.selectedWallet
    const nextSession = dispatchSession(action)
    versionedWallet = null
    queries.invalidate()
    lifecycle.detachAll()
    cleanup.clearAll(reason)
    if (reason === 'lock' || reason === 'disconnect') {
      writeCoordinator.maskOnLock()
    } else {
      clearPendingBlocksForWallet(previousWalletId)
    }
    state = {
      ...state,
      walletError: null,
      onboardingError: null,
      onboardingPending: false,
      ...(reason === 'lock' || reason === 'disconnect' ? { lastOnboarded: null } : {}),
      account: null,
      accountLoading: false,
      accountError: null,
      accountSelectionPending: false,
      pendingRequests: [],
      pendingRequestsStatus: 'idle',
      pendingRequestsError: null,
      ...extraPatch,
    }
    emit()
    return nextSession
  }

  async function refreshWallets(): Promise<boolean> {
    const token = queries.begin('list_wallets')
    if (state.walletsStatus === 'idle') {
      setState({ walletsStatus: 'loading', walletsError: null })
    }

    const res = await client.listWallets({ page: { limit: 50 } })
    if (!queries.isCurrent('list_wallets', token)) {
      return false
    }

    if (!res.ok) {
      setState({
        walletsStatus: 'unavailable',
        walletsError: res.error,
      })
      return false
    }

    setState({
      wallets: res.result.items,
      walletsStatus: 'ready',
      walletsError: null,
    })
    return true
  }

  async function reloadPublicAccount(): Promise<boolean> {
    const walletId = state.session.selectedWallet
    const chainId = state.session.chainId
    if (
      walletId === null ||
      chainId === null ||
      state.session.masked ||
      state.session.lockState !== 'unlocked'
    ) {
      setState({ account: null, accountLoading: false, accountError: null })
      return false
    }

    const capturedGeneration = state.session.generation
    const token = queries.begin('get_public_account')
    setState({ accountLoading: true, accountError: null })
    const res = await client.getPublicAccount({ scope: { walletId, chainId } })
    if (
      capturedGeneration !== state.session.generation ||
      state.session.selectedWallet !== walletId ||
      state.session.chainId !== chainId ||
      state.session.masked ||
      !queries.isCurrent('get_public_account', token)
    ) {
      return false
    }

    if (!res.ok) {
      setState({ account: null, accountLoading: false, accountError: res.error })
      return false
    }

    setState({ account: res.result, accountLoading: false, accountError: null })
    return true
  }

  async function refreshPendingRequests(
    options?: { blockDuringFetch?: boolean },
  ): Promise<boolean> {
    const blockDuringFetch = options?.blockDuringFetch ?? true
    const walletId = state.session.selectedWallet
    const chainId = state.session.chainId
    const walletSnapshot = state.session.wallet
    if (
      walletId === null ||
      state.session.masked ||
      state.session.lockState !== 'unlocked' ||
      walletSnapshot?.kind !== 'unlocked'
    ) {
      setState({
        pendingRequests: [],
        pendingRequestsStatus: 'idle',
        pendingRequestsError: null,
      })
      return false
    }

    if (!walletSnapshot.allowed.includes('view')) {
      setState({
        pendingRequests: [],
        pendingRequestsStatus: 'ready',
        pendingRequestsError: null,
      })
      clearPendingBlocksForWallet(walletId)
      return true
    }

    const discoveryKey = pendingDiscoveryKey(walletId)
    const holdKeys =
      chainId !== null
        ? [paymentConflictKey({ walletId, chainId }), walletPaymentBlockKey(walletId)]
        : [walletPaymentBlockKey(walletId)]

    // Block conflicting payment writes while authenticated rediscovery runs.
    if (blockDuringFetch) {
      writeCoordinator.setDiscoveryHold(discoveryKey, holdKeys)
    }

    const capturedGeneration = state.session.generation
    const token = queries.begin('list_pending_requests')
    setState({ pendingRequestsStatus: 'loading', pendingRequestsError: null })

    const items: PendingRequest[] = []
    let cursor: Id | undefined
    let ok = true
    let lastError: SafeError | null = null

    for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
      const res = await client.listPendingRequests({
        context: {
          kind: 'wallet',
          walletId,
          ...(chainId !== null ? { chainId } : {}),
        },
        page: { limit: 50, ...(cursor !== undefined ? { cursor } : {}) },
      })
      if (
        capturedGeneration !== state.session.generation ||
        state.session.selectedWallet !== walletId ||
        state.session.chainId !== chainId ||
        state.session.masked ||
        !queries.isCurrent('list_pending_requests', token)
      ) {
        return false
      }
      if (!res.ok) {
        ok = false
        lastError = res.error
        break
      }
      items.push(...res.result.items)
      if (!res.result.nextCursor) break
      cursor = res.result.nextCursor
    }

    if (!ok) {
      // Fail closed: keep conflicting writes blocked when pending-request discovery fails.
      writeCoordinator.setDiscoveryHold(discoveryKey, holdKeys)
      setState({
        pendingRequests: [],
        pendingRequestsStatus: 'unavailable',
        pendingRequestsError: lastError,
      })
      return false
    }

    writeCoordinator.syncServicePendingRequests(discoveryKey, items)
    writeCoordinator.setDiscoveryHold(discoveryKey, null)
    setState({
      pendingRequests: items,
      pendingRequestsStatus: 'ready',
      pendingRequestsError: null,
    })
    return true
  }

  async function reloadSelectedWalletInternal(
    conflictRetries = 0,
  ): Promise<{ confirmed: boolean; unlocked: boolean }> {
    const walletId = state.session.selectedWallet
    if (walletId === null) {
      setState({ walletLoading: false, walletError: null })
      return { confirmed: false, unlocked: false }
    }

    const capturedGeneration = state.session.generation
    const token = queries.begin('get_wallet')
    setState({ walletLoading: true, walletError: null })

    const res = await client.getWallet({ walletId })

    // Reject stale generation, wallet switch, or superseded query replies.
    if (
      capturedGeneration !== state.session.generation ||
      state.session.selectedWallet !== walletId ||
      !queries.isCurrent('get_wallet', token)
    ) {
      return { confirmed: false, unlocked: false }
    }

    if (!res.ok) {
      setState({
        walletLoading: false,
        walletError: res.error,
      })
      return { confirmed: false, unlocked: false }
    }

    const snapshot = res.result
    const merge = applyVersionedSnapshot(versionedWallet, {
      sessionGeneration: capturedGeneration,
      currentGeneration: state.session.generation,
      revision: snapshot.revision,
      value: snapshot,
    })

    if (merge.outcome === 'stale' || merge.outcome === 'staleGeneration' || merge.outcome === 'invalidRevision') {
      setState({ walletLoading: false })
      return { confirmed: false, unlocked: false }
    }

    if (merge.shouldRefetch) {
      versionedWallet = merge.record
      if (conflictRetries >= MAX_CONFLICT_REFETCH_RETRIES) {
        setState({
          walletLoading: false,
          walletError: {
            code: 'conflict',
            message: 'refresh',
            retry: 'readAgain',
          },
        })
        return { confirmed: false, unlocked: false }
      }
      return reloadSelectedWalletInternal(conflictRetries + 1)
    }

    versionedWallet = merge.record
    const nextSession = dispatchSession({
      type: 'WALLET_SNAPSHOT_RECEIVED',
      generation: capturedGeneration,
      wallet: snapshot,
    })

    if (snapshot.kind === 'locked') {
      queries.invalidate()
      lifecycle.detachAll()
      cleanup.clearAll('lock')
      writeCoordinator.maskOnLock()
    }

    setState({
      session: nextSession,
      walletLoading: false,
      walletError: null,
      lockPending: false,
      lockAmbiguous: false,
      ...(snapshot.kind === 'locked'
        ? {
            lastOnboarded: null,
            onboardingPending: false,
            onboardingError: null,
            account: null,
            accountLoading: false,
            accountError: null,
            accountSelectionPending: false,
            pendingRequests: [],
            pendingRequestsStatus: 'idle' as const,
            pendingRequestsError: null,
          }
        : {}),
    })

    const unlocked = nextSession.lockState === 'unlocked'
    if (unlocked) {
      await refreshPendingRequests()
      if (state.session.generation === nextSession.generation && nextSession.chainId !== null) {
        await reloadPublicAccount()
      }
    }
    return { confirmed: true, unlocked }
  }

  async function reloadSelectedWallet(): Promise<boolean> {
    const result = await reloadSelectedWalletInternal(0)
    return result.unlocked
  }

  async function selectWallet(walletId: Id | null): Promise<void> {
    maskAndInvalidate(
      { type: 'SELECT_WALLET', walletId },
      'switch',
      {
        walletLoading: walletId !== null,
        lockPending: false,
        lockAmbiguous: false,
        unlockPending: false,
      },
    )

    if (walletId !== null) {
      await reloadSelectedWallet()
    }
  }

  async function selectNetwork(chainId: UInt | null): Promise<void> {
    maskAndInvalidate(
      { type: 'SELECT_NETWORK', chainId },
      'switch',
      {
        walletLoading: state.session.selectedWallet !== null,
      },
    )

    if (state.session.selectedWallet !== null) {
      await reloadSelectedWallet()
    }
  }

  async function finishOnboarding(
    outcome: CoordinatedWriteResult<'create_wallet'> | CoordinatedWriteResult<'import_wallet'>,
    token: number,
    previousWalletIds: ReadonlySet<Id>,
  ): Promise<Onboarded | null> {
    if (!queries.isCurrent('onboarding', token)) {
      return null
    }
    if (outcome.status === 'suppressed' || outcome.status === 'blocked') {
      setState({ onboardingPending: false, onboardingError: conflictingWriteFeedback(outcome) })
      return null
    }
    if (outcome.status === 'masked') {
      setState({ onboardingPending: false })
      return null
    }
    if (outcome.status === 'unresolved') {
      const pending = await client.listPendingRequests({
        context: { kind: 'onboarding' },
        page: { limit: 50 },
      })
      if (!queries.isCurrent('onboarding', token)) return null
      if (pending.ok) {
        writeCoordinator.syncServicePendingRequests(ONBOARDING_DISCOVERY_KEY, pending.result.items)
        const listed = await refreshWallets()
        if (listed && queries.isCurrent('onboarding', token)) {
          const created = state.wallets.filter(wallet => !previousWalletIds.has(wallet.walletId))
          if (created.length === 1) {
            const wallet = await client.getWallet({ walletId: created[0]!.walletId })
            if (wallet.ok && queries.isCurrent('onboarding', token)) {
              writeCoordinator.markReconciled(outcome.idempotencyKey)
              writeCoordinator.syncServicePendingRequests(
                ONBOARDING_DISCOVERY_KEY,
                pending.result.items.filter(item => item.command !== outcome.command),
              )
              const onboarded: Onboarded = {
                status: 'completed',
                walletId: wallet.result.walletId,
                next: 'refresh',
              }
              setState({ onboardingPending: false, onboardingError: null, lastOnboarded: onboarded })
              await selectWallet(onboarded.walletId)
              return onboarded
            }
          }
          const currentRequestPending = pending.result.items.some(item =>
            item.command === outcome.command &&
            (item.state === 'pending' || item.state === 'unresolved' || item.state === 'interrupted'))
          if (!currentRequestPending) {
            writeCoordinator.markReconciled(outcome.idempotencyKey)
          }
        }
      }
      setState({ onboardingPending: false, onboardingError: outcome.error })
      return null
    }
    if (outcome.status !== 'completed') {
      setState({ onboardingPending: false, onboardingError: outcome.error })
      return null
    }

    const onboarded = outcome.result
    setState({
      onboardingPending: false,
      onboardingError: null,
      lastOnboarded: onboarded,
    })
    if (onboarded.status === 'completed') {
      await refreshWallets()
      await selectWallet(onboarded.walletId)
    }
    return onboarded
  }

  async function createWallet(setup: WalletSetup): Promise<Onboarded | null> {
    if (state.walletsStatus === 'idle') await refreshWallets()
    const previousWalletIds = new Set(state.wallets.map(wallet => wallet.walletId))
    const token = queries.begin('onboarding')
    setState({ onboardingPending: true, onboardingError: null })
    const outcome = await writeCoordinator.execute(
      'create_wallet',
      { setup },
      {
        actionKey: 'onboarding:create',
        conflictKeys: ['onboarding'],
      },
    )
    return finishOnboarding(outcome, token, previousWalletIds)
  }

  async function importWallet(
    importChoice: ImportChoice,
    scanOrigin?: { chainId: UInt; height: UInt },
  ): Promise<Onboarded | null> {
    if (state.walletsStatus === 'idle') await refreshWallets()
    const previousWalletIds = new Set(state.wallets.map(wallet => wallet.walletId))
    const token = queries.begin('onboarding')
    setState({ onboardingPending: true, onboardingError: null })
    const args = scanOrigin !== undefined ? { importChoice, scanOrigin } : { importChoice }
    const outcome = await writeCoordinator.execute('import_wallet', args, {
      actionKey: 'onboarding:import',
      conflictKeys: ['onboarding'],
    })
    return finishOnboarding(outcome, token, previousWalletIds)
  }

  async function createSampleWallet(setup: Sample): Promise<Onboarded | null> {
    return createWallet(setup)
  }

  async function importSampleWallet(
    importChoice: Sample,
    scanOrigin?: { chainId: UInt; height: UInt },
  ): Promise<Onboarded | null> {
    return importWallet(importChoice, scanOrigin)
  }

  async function selectPublicAccount(
    interaction: AccountSelectionInteraction,
  ): Promise<boolean> {
    const walletId = state.session.selectedWallet
    const chainId = state.session.chainId
    if (
      walletId === null ||
      chainId === null ||
      state.session.masked ||
      state.session.lockState !== 'unlocked'
    ) {
      return false
    }

    const capturedGeneration = state.session.generation
    const previousAccountId = state.account?.kind === 'linked'
      ? state.account.accountId
      : state.session.wallet?.kind === 'unlocked'
        ? state.session.wallet.accountId
        : undefined
    setState({ accountSelectionPending: true, accountError: null })
    const outcome = await writeCoordinator.execute(
      'select_public_account',
      { scope: { walletId, chainId }, interaction },
      {
        actionKey: `account:${walletId}:${chainId}`,
        conflictKeys: [`wallet:${walletId}`, `account:${walletId}:${chainId}`],
      },
    )
    if (
      capturedGeneration !== state.session.generation ||
      state.session.selectedWallet !== walletId ||
      state.session.chainId !== chainId
    ) {
      return false
    }
    if (outcome.status === 'suppressed' || outcome.status === 'blocked') {
      setState({ accountSelectionPending: false, accountError: conflictingWriteFeedback(outcome) })
      return false
    }
    if (outcome.status === 'masked') {
      setState({ accountSelectionPending: false })
      return false
    }
    if (outcome.status === 'unresolved') {
      const pending = await client.listPendingRequests({
        context: { kind: 'wallet', walletId, chainId },
        page: { limit: 50 },
      })
      if (pending.ok) {
        writeCoordinator.syncServicePendingRequests(pendingDiscoveryKey(walletId), pending.result.items)
      }
      await refreshWallets()
      const unlocked = await reloadSelectedWallet()
      const wallet = state.session.wallet
      const account = state.account
      const currentAccountId = wallet?.kind === 'unlocked' ? wallet.accountId : undefined
      const accountMatches = interaction.kind === 'disconnect'
        ? account?.kind === 'absent' && currentAccountId === undefined
        : account?.kind === 'linked' &&
          currentAccountId === account.accountId &&
          (interaction.kind === 'sample' ? account.accountId === interaction.accountId : true)
      const currentRequestPending = pending.ok && pending.result.items.some(item =>
        item.command === outcome.command &&
        (item.state === 'pending' || item.state === 'unresolved' || item.state === 'interrupted'))
      const verified = unlocked &&
        !state.accountLoading &&
        state.accountError === null &&
        wallet?.kind === 'unlocked' &&
        accountMatches &&
        (
          currentAccountId !== previousAccountId ||
          currentRequestPending ||
          (interaction.kind === 'sample' && interaction.accountId === previousAccountId) ||
          (interaction.kind === 'disconnect' && previousAccountId === undefined)
        )
      if (verified) {
        writeCoordinator.markReconciled(outcome.idempotencyKey)
        if (pending.ok) {
          writeCoordinator.syncServicePendingRequests(
            pendingDiscoveryKey(walletId),
            pending.result.items.filter(item => item.command !== outcome.command),
          )
        }
        setState({ accountSelectionPending: false, accountError: null })
        return true
      }
      if (pending.ok && !currentRequestPending) {
        writeCoordinator.markReconciled(outcome.idempotencyKey)
      }
      setState({ accountSelectionPending: false, accountError: outcome.error })
      return false
    }
    if (outcome.status !== 'completed') {
      setState({ accountSelectionPending: false, accountError: outcome.error })
      return false
    }

    setState({ accountSelectionPending: false, accountError: null })
    await refreshWallets()
    await reloadSelectedWallet()
    return true
  }

  async function lockActiveWallet(): Promise<void> {
    const walletId = state.session.selectedWallet
    if (walletId === null) return

    // Mask immediately BEFORE calling lock_wallet so private content, drafts, and errors disappear at once.
    const lockedGen = maskAndInvalidate(
      { type: 'LOCK_REQUESTED' },
      'lock',
      {
        lockPending: true,
        lockAmbiguous: false,
        unlockPending: false,
      },
    ).generation

    const outcome = await writeCoordinator.execute(
      'lock_wallet',
      { walletId },
      {
        actionKey: `lock:${walletId}`,
        conflictKeys: [`wallet-lock:${walletId}`],
      },
    )

    if (state.session.selectedWallet !== walletId || state.session.generation !== lockedGen) {
      setState({ lockPending: false })
      return
    }

    if (outcome.status === 'completed') {
      const nextSession = dispatchSession({
        type: 'LOCK_CONFIRMED',
        walletId: outcome.result.walletId,
        revision: outcome.result.revision,
      })
      versionedWallet = {
        sessionGeneration: nextSession.generation,
        revision: outcome.result.revision,
        value: outcome.result,
        needsRefetch: false,
      }
      setState({
        session: nextSession,
        lockPending: false,
        lockAmbiguous: false,
        walletError: null,
      })
      await refreshWallets()
      return
    }

    if (outcome.status === 'unresolved' || outcome.status === 'rejected') {
      const nextSession = dispatchSession({ type: 'LOCK_AMBIGUOUS' })
      setState({
        session: nextSession,
        lockPending: false,
        lockAmbiguous: true,
        walletError: outcome.error,
      })
      return
    }

    setState({ lockPending: false })
  }

  async function reconcileLockState(): Promise<boolean> {
    const walletId = state.session.selectedWallet
    if (walletId === null) {
      const listed = await refreshWallets()
      if (listed && state.session.selectedWallet === null) {
        for (const tracked of writeCoordinator.listTrackedWrites()) {
          if (tracked.command === 'lock_wallet' || tracked.command === 'unlock_wallet') {
            writeCoordinator.markReconciled(tracked.idempotencyKey)
          }
        }
        setState({ lockAmbiguous: false })
      }
      return false
    }

    const listed = await refreshWallets()
    if (!listed || state.session.selectedWallet !== walletId) {
      return false
    }

    const reload = await reloadSelectedWalletInternal(0)
    if (reload.confirmed && state.session.selectedWallet === walletId) {
      // Reconcile tracked lock/unlock writes only after authoritative reads confirm lock state.
      for (const tracked of writeCoordinator.listTrackedWrites()) {
        if (tracked.command === 'lock_wallet' || tracked.command === 'unlock_wallet') {
          writeCoordinator.markReconciled(tracked.idempotencyKey)
        }
      }
    }

    return reload.unlocked
  }

  async function unlockActiveWallet(
    unlockInteraction: UnlockInteraction = { kind: 'sample' },
  ): Promise<boolean> {
    const walletId = state.session.selectedWallet
    if (walletId === null) return false

    // Never restore old forms or drafts on unlock.
    cleanup.clearAll('lock')
    const capturedGeneration = state.session.generation
    setState({ unlockPending: true, walletError: null })

    const outcome = await writeCoordinator.execute(
      'unlock_wallet',
      { walletId, unlockInteraction },
      {
        actionKey: `unlock:${walletId}`,
        conflictKeys: [`wallet:${walletId}`],
      },
    )

    if (
      state.session.selectedWallet !== walletId ||
      state.session.generation !== capturedGeneration
    ) {
      return false
    }

    if (outcome.status === 'completed') {
      const snapshot = outcome.result
      const nextSession = dispatchSession({
        type: 'UNLOCK_CONFIRMED',
        generation: capturedGeneration,
        wallet: snapshot,
      })
      versionedWallet = {
        sessionGeneration: nextSession.generation,
        revision: snapshot.revision,
        value: snapshot,
        needsRefetch: false,
      }
      setState({
        session: nextSession,
        unlockPending: false,
        lockAmbiguous: false,
        walletError: null,
      })
      await refreshWallets()
      if (nextSession.lockState === 'unlocked') {
        await refreshPendingRequests()
        if (state.session.generation === nextSession.generation && nextSession.chainId !== null) {
          await reloadPublicAccount()
        }
      }
      return nextSession.lockState === 'unlocked'
    }

    if (outcome.status === 'unresolved') {
      const nextSession = dispatchSession({ type: 'LOCK_AMBIGUOUS' })
      setState({
        session: nextSession,
        unlockPending: false,
        lockAmbiguous: true,
        walletError: outcome.error,
      })
      return false
    }

    if (outcome.status === 'rejected') {
      setState({
        unlockPending: false,
        walletError: outcome.error,
      })
      return false
    }

    setState({ unlockPending: false })
    return false
  }

  async function handleWalletRefreshNotice(): Promise<void> {
    // Mask first on a possible backend lock or permission change, then re-read authoritative state.
    maskAndInvalidate(
      { type: 'LOCK_NOTICE' },
      'lock',
      {
        walletLoading: state.session.selectedWallet !== null,
      },
    )

    await refreshWallets()
    if (state.session.selectedWallet !== null) {
      await reloadSelectedWallet()
    }
  }

  function handleDisconnect(): void {
    maskAndInvalidate(
      { type: 'DISCONNECTED' },
      'disconnect',
      {
        walletLoading: false,
        lockPending: false,
        unlockPending: false,
        onboardingPending: false,
      },
    )
  }

  async function handleResume(
    checkCompatibility: () => Promise<boolean>,
    refreshScopedRecords?: () => Promise<void>,
  ): Promise<ReturnRefreshOutcome> {
    maskAndInvalidate(
      { type: 'RESUMED' },
      'resume',
      {
        walletLoading: state.session.selectedWallet !== null,
      },
    )

    return lifecycle.resumeAndRefresh({
      checkCompatibility,
      checkLockAndScope: async () => {
        await refreshWallets()
        if (state.session.selectedWallet === null) {
          return false
        }
        return reloadSelectedWallet()
      },
      refreshScopedRecords: async () => {
        if (refreshScopedRecords) {
          await refreshScopedRecords()
        }
      },
    })
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    refreshWallets,
    selectWallet,
    selectNetwork,
    reloadSelectedWallet,
    reloadPublicAccount,
    refreshPendingRequests,
    createWallet,
    importWallet,
    createSampleWallet,
    importSampleWallet,
    selectPublicAccount,
    lockActiveWallet,
    reconcileLockState,
    unlockActiveWallet,
    handleWalletRefreshNotice,
    handleDisconnect,
    handleResume,
    clearOnboardingError() {
      setState({ onboardingError: null })
    },
  }
}
