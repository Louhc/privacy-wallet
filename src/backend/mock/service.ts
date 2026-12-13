import {
  CONTRACT_VERSION,
  type Account,
  type Action,
  type Artifact,
  type Asset,
  type BackendClient,
  type Capabilities,
  type Command,
  type CommandArgs,
  type CommandResult,
  type Failure,
  type Id,
  type NetworkStatus,
  type Page,
  type Progress,
  type ProgressCommand,
  type ProgressWriteCallOptions,
  type ProofRequirement,
  type Public,
  type ReadCallOptions,
  type ReadCommand,
  type Request,
  type RequestByCommand,
  type Resource,
  type SafeError,
  type Scope,
  type Success,
  type Sync,
  type Transaction,
  type UInt,
  type WriteCallOptions,
  type WriteCommand,
} from '../client'
import { validateFailure, validateSuccess } from '../generated/validators'
import {
  ALL_COMMANDS,
  buildRequestEnvelope,
  createTypedBackendClient,
  isProgressCommand,
  isWriteCommand,
  mapTransportError,
  nextRequestId,
  parseProgressChannel,
  parseRefreshEvent,
  parseReply,
  validateOutgoingRequest,
} from '../validation'
import {
  createDefaultHoldingsFixtures,
  createDefaultSampleNetworks,
  createPreparedWalletHoldings,
  type MockNetworkRecord,
  type MockPrivateBalancesRecord,
  type MockPublicAccountRecord,
  type MockPublicBalancesRecord,
  type MockReservationRecord,
} from './fixtures/holdings'
import {
  createDefaultSampleWallets,
  type MockWalletRecord,
} from './fixtures/wallets'
import {
  handleGetNetworkStatus,
  handleListAssets,
  handleListNetworks,
  updateNetworkAssetsInStore,
  updateNetworkStatusInStore,
  type DiscoveryStoreContext,
} from './discovery'
import {
  applyReceiptAttributionInStore,
  getPrivateReservationsInStore,
  handleGetPrivateBalances,
  privateBalancesKey,
  receiptBucketForTransactionState,
  releasePrivateReservationInStore,
  reservePrivateFundsInStore,
  type PrivateBalancesStoreContext,
} from './private-balances'
import {
  handleGetPublicAccount,
  handleGetPublicBalances,
  publicAccountKey,
  publicBalancesKey,
  setPublicAllowanceInStore,
  type PublicBalancesStoreContext,
} from './public-balances'
import {
  artifactStateKey,
  completeSyncInStore,
  failSyncInStore,
  handleEnsureArtifacts,
  handleGetArtifactStatus,
  handleGetSyncStatus,
  handleStartSync,
  isScopeReadyForPrivateSpend,
  setArtifactStateInStore,
  setSyncStateInStore,
  syncStateKey,
  type ReadinessStoreContext,
} from './readiness'
import {
  createDefaultOperationsFixtures,
} from './fixtures/operations'
import {
  handleListOperations,
  type OperationQueryStoreContext,
} from './operation-queries'
import {
  handleCreateOperation,
  handleEstimateOperation,
  type ExecutionStore,
  type PendingExternalShieldReceipt,
  type ShieldPreparationOutcome,
} from './execution'
import { acknowledgeBalanceRead, handleCancelOperation, handleGetOperation, refreshScope } from './recovery'
import { handleAuthorizeOperation, handleSubmitOperation } from './submission'
import {
  handleApproveOperationToken,
  handlePrepareShield,
  settleApprovalInStore,
  type ApprovalOutcome,
} from './shield'
import {
  getOperationScope,
  toOperationSnapshot,
  type MockOperationRecord,
} from './operations'
import {
  defaultBroadcasterConfig,
  getQuoteFromStore,
  storeQuoteInStore,
  type MockBroadcasterConfig,
  type MockQuoteRecord,
  type QuoteStoreContext,
} from './quotes'
import {
  createWriteReceiptStore,
  type OperationScopeResolver,
  type WriteReceiptStore,
} from './receipts'
import {
  createMockRuntime,
  MockDroppedReplyError,
  type MockDeliveryFault,
  type MockRuntime,
} from './runtime'
import {
  handleGetTransaction,
  handleListTransactions,
  normalizeTransaction,
  recordTransactionInStore,
  replaceTransactionInStore,
  reverseTransactionInStore,
  updateTransactionStateInStore,
  type TransactionStoreContext,
  type UpdateTransactionStatePatch,
} from './transactions'
import {
  enforceWalletAutoLocks,
  handleCreateWallet,
  handleGetWallet,
  handleImportWallet,
  handleListWallets,
  handleLockWallet,
  handleUnlockWallet,
  type UnlockPolicyMode,
  type WalletStoreContext,
} from './wallets'

export type { MockWalletRecord } from './fixtures/wallets'
export type {
  MockNetworkRecord,
  MockPrivateBalancesRecord,
  MockPublicAccountRecord,
  MockPublicBalancesRecord,
  MockReservationRecord,
} from './fixtures/holdings'
export type { MockOperationRecord } from './operations'
export type { MockBroadcasterConfig, MockQuoteRecord } from './quotes'
export type { ShieldPreparationOutcome } from './execution'

export interface MockServiceSeed {
  callerId?: string
  health?: 'ready' | 'unavailable'
  capabilities?: Capabilities
  networks?: MockNetworkRecord[]
  wallets?: MockWalletRecord[]
  publicAccounts?: MockPublicAccountRecord[]
  publicBalances?: MockPublicBalancesRecord[]
  privateBalances?: MockPrivateBalancesRecord[]
  syncStates?: Sync[]
  artifacts?: Artifact[]
  operations?: MockOperationRecord[]
  transactions?: Transaction[]
}

export interface MockServiceOptions {
  runtime?: MockRuntime
  seed?: MockServiceSeed
}

export interface MockRequestContext {
  callerId: string
  channelId?: string
}

export type MockCommandHandler<C extends Command = Command> = (
  request: RequestByCommand<C>,
  context: MockRequestContext,
) => Promise<CommandResult<C> | SafeError> | CommandResult<C> | SafeError

interface CursorBinding {
  callerId: string
  command: Command
  scopeKey: string
  filterKey: string
  orderKey: string
  offset: number
}

const DEFAULT_CALLER_ID = 'demo-caller'

function defaultCapabilities(): Capabilities {
  return {
    contractVersion: CONTRACT_VERSION,
    profile: 'railgun',
    networks: ['1001'],
    actions: [
      'view',
      'receive',
      'shield',
      'transfer',
      'unshield',
      'approve',
      'prove',
      'authorize',
      'submit',
      'cancel',
      'sync',
      'prepare',
      'selectAccount',
      'prepareShield',
      'contacts',
      'settings',
    ],
    methods: ['broadcaster', 'selfRelay'],
    interactions: 'simulated',
    publicSigning: 'simulated',
    privateSpending: 'simulated',
    userPreparation: true,
    shieldPreparation: false,
    createSample: true,
    importSample: true,
    createProtected: false,
    restoreProtected: false,
  }
}

function defaultNetworks(): MockNetworkRecord[] {
  return createDefaultSampleNetworks()
}

function defaultWallets(callerId: string, nowMs: number): MockWalletRecord[] {
  return createDefaultSampleWallets(callerId, nowMs)
}

function isSafeError(value: unknown): value is SafeError {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    Object.keys(record).length === 3 &&
    typeof record['code'] === 'string' &&
    typeof record['message'] === 'string' &&
    typeof record['retry'] === 'string'
  )
}

export class MockWalletService {
  readonly runtime: MockRuntime
  readonly receipts: WriteReceiptStore
  private readonly seed: MockServiceSeed
  private defaultCallerId = DEFAULT_CALLER_ID
  private health: 'ready' | 'unavailable' = 'ready'
  private capabilities: Capabilities = defaultCapabilities()
  private networks = new Map<string, MockNetworkRecord>()
  private wallets = new Map<string, MockWalletRecord>()
  private unlockPolicies = new Map<string, UnlockPolicyMode>()
  private publicAccounts = new Map<string, Account>()
  private publicBalances = new Map<string, MockPublicBalancesRecord>()
  private privateBalances = new Map<string, MockPrivateBalancesRecord>()
  private syncStates = new Map<string, Sync>()
  private syncProgressSteps = new Map<string, Progress[]>()
  private artifacts = new Map<string, Artifact>()
  private artifactProgressSteps = new Map<string, Progress[]>()
  private quotes = new Map<Id, MockQuoteRecord>()
  private operations = new Map<Id, MockOperationRecord>()
  private transactions = new Map<Id, Transaction>()
  private cursors = new Map<string, CursorBinding>()
  private cursorSeq = 0
  private readonly customHandlers = new Map<Command, MockCommandHandler>()
  private operationScopeResolver?: OperationScopeResolver
  private readonly walletStore: WalletStoreContext
  private readonly discoveryStore: DiscoveryStoreContext
  private readonly publicBalancesStore: PublicBalancesStoreContext
  private readonly privateBalancesStore: PrivateBalancesStoreContext
  private readonly readinessStore: ReadinessStoreContext
  private readonly quoteStore: QuoteStoreContext
  private readonly transactionStore: TransactionStoreContext
  private readonly operationQueryStore: OperationQueryStoreContext
  private readonly executionStore: ExecutionStore
  private executionSeq = 0
  private nextSubmissionOutcome: 'pending' | 'uncertain' = 'pending'
  private nextApprovalOutcome: ApprovalOutcome = 'pending'
  private nextShieldPreparationOutcome: ShieldPreparationOutcome = { status: 'ready' }
  private broadcasters = new Map<UInt, MockBroadcasterConfig>()
  private pendingExternalReceipts: PendingExternalShieldReceipt[] = []

  constructor(options?: MockServiceOptions) {
    this.runtime = options?.runtime ?? createMockRuntime()
    this.receipts = createWriteReceiptStore(() => this.runtime.nowUtc())
    this.seed = options?.seed ? structuredClone(options.seed) : {}
    this.walletStore = {
      wallets: this.wallets,
      unlockPolicies: this.unlockPolicies,
      getCapabilities: () => this.capabilities,
      getNetworkStatus: chainId => this.networks.get(chainId)?.status,
      nowMs: () => this.runtime.nowMs(),
      emitRefresh: topic => this.runtime.emitRefresh(topic),
      assertWalletAccess: (callerId, walletId, opts) =>
        this.assertWalletAccess(callerId, walletId, opts),
      paginate: (items, page, binding) => this.paginate(items, page, binding),
    }
    this.discoveryStore = {
      networks: this.networks,
      getCapabilities: () => this.capabilities,
      emitRefresh: topic => this.runtime.emitRefresh(topic),
      paginate: (items, page, binding) => this.paginate(items, page, binding),
    }
    this.publicBalancesStore = {
      publicAccounts: this.publicAccounts,
      publicBalances: this.publicBalances,
      enforceAutoLocks: () => {
        this.enforceAutoLocks()
      },
      getNetworkStatus: chainId => this.networks.get(chainId)?.status,
      emitRefresh: topic => this.runtime.emitRefresh(topic),
      assertWalletAccess: (callerId, walletId, opts) =>
        this.assertWalletAccess(callerId, walletId, opts),
    }
    this.privateBalancesStore = {
      privateBalances: this.privateBalances,
      enforceAutoLocks: () => {
        this.enforceAutoLocks()
      },
      getNetworkStatus: chainId => this.networks.get(chainId)?.status,
      emitRefresh: topic => this.runtime.emitRefresh(topic),
      assertWalletAccess: (callerId, walletId, opts) =>
        this.assertWalletAccess(callerId, walletId, opts),
    }
    this.readinessStore = {
      syncStates: this.syncStates,
      syncProgressSteps: this.syncProgressSteps,
      artifacts: this.artifacts,
      artifactProgressSteps: this.artifactProgressSteps,
      enforceAutoLocks: () => {
        this.enforceAutoLocks()
      },
      getCapabilities: () => this.capabilities,
      getNetworkStatus: chainId => this.networks.get(chainId)?.status,
      getPrivateEligibilityStatus: scope => {
        const record = this.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
        if (!record || record.unavailable) return null
        return record.eligibilityStatus ?? 'ready'
      },
      nowUtc: () => this.runtime.nowUtc(),
      emitProgress: (channelId, progress) => this.runtime.emitProgress(channelId, progress),
      emitRefresh: topic => this.runtime.emitRefresh(topic),
      assertWalletAccess: (callerId, walletId, opts) =>
        this.assertWalletAccess(callerId, walletId, opts),
    }
    this.quoteStore = {
      quotes: this.quotes,
    }
    this.transactionStore = {
      transactions: this.transactions,
      operations: this.operations,
      enforceAutoLocks: () => {
        this.enforceAutoLocks()
      },
      nowUtc: () => this.runtime.nowUtc(),
      emitRefresh: topic => this.runtime.emitRefresh(topic),
      assertWalletAccess: (callerId, walletId, opts) =>
        this.assertWalletAccess(callerId, walletId, opts),
      paginate: (items, page, binding) => this.paginate(items, page, binding),
    }
    this.operationQueryStore = {
      operations: this.operations,
      receipts: this.receipts,
      enforceAutoLocks: () => {
        this.enforceAutoLocks()
      },
      assertWalletAccess: (callerId, walletId, opts) =>
        this.assertWalletAccess(callerId, walletId, opts),
      paginate: (items, page, binding) => this.paginate(items, page, binding),
    }
    this.executionStore = {
      ...this.transactionStore,
      ...this.quoteStore,
      wallets: this.wallets,
      networks: this.networks,
      privateStore: this.privateBalancesStore,
      publicStore: this.publicBalancesStore,
      readiness: this.readinessStore,
      pendingBalanceReads: new Map(),
      nowMs: () => this.runtime.nowMs(),
      nextId: prefix => {
        let id: string
        do {
          id = `${prefix}-${++this.executionSeq}`
        } while (this.quotes.has(id) || this.operations.has(id) || this.transactions.has(id))
        return id
      },
      getBroadcaster: chainId =>
        structuredClone(this.broadcasters.get(chainId) ?? defaultBroadcasterConfig()),
      takeSubmissionOutcome: () => {
        const outcome = this.nextSubmissionOutcome
        this.nextSubmissionOutcome = 'pending'
        return outcome
      },
      takeApprovalOutcome: () => {
        const outcome = this.nextApprovalOutcome
        this.nextApprovalOutcome = 'pending'
        return outcome
      },
      takeShieldPreparationOutcome: () => {
        const outcome = structuredClone(this.nextShieldPreparationOutcome)
        this.nextShieldPreparationOutcome = { status: 'ready' }
        return outcome
      },
      enqueueExternalShieldReceipt: receipt => {
        this.enqueueExternalReceipt(receipt)
      },
      emitProgress: (channelId, progress) => this.runtime.emitProgress(channelId, progress),
      emitRefresh: topic => this.runtime.emitRefresh(topic),
    }
    this.initializeFromSeed()
    this.runtime.onReset(() => {
      this.initializeFromSeed()
    })
    this.runtime.onClockChange(() => {
      this.enforceAutoLocks()
    })
  }

  private initializeFromSeed(): void {
    this.defaultCallerId = this.seed.callerId ?? DEFAULT_CALLER_ID
    this.health = this.seed.health ?? 'ready'
    this.capabilities = structuredClone(this.seed.capabilities ?? defaultCapabilities())

    this.networks.clear()
    for (const record of structuredClone(this.seed.networks ?? defaultNetworks())) {
      this.networks.set(record.network.chainId, record)
    }

    this.wallets.clear()
    this.unlockPolicies.clear()
    const nowMs = this.runtime.nowMs()
    const nowUtc = this.runtime.nowUtc()
    const seededWallets =
      this.seed.wallets !== undefined
        ? structuredClone(this.seed.wallets)
        : defaultWallets(this.defaultCallerId, nowMs)
    for (const wallet of seededWallets) {
      if (wallet.lastActiveMs === undefined && !wallet.locked) {
        wallet.lastActiveMs = nowMs
      }
      this.wallets.set(wallet.walletId, wallet)
    }

    const defaultHoldings = createDefaultHoldingsFixtures(seededWallets, nowUtc)

    this.publicAccounts.clear()
    for (const entry of structuredClone(
      this.seed.publicAccounts ?? defaultHoldings.publicAccounts,
    )) {
      this.publicAccounts.set(publicAccountKey(entry.walletId, entry.chainId), entry.account)
    }

    this.publicBalances.clear()
    for (const entry of structuredClone(
      this.seed.publicBalances ?? defaultHoldings.publicBalances,
    )) {
      this.publicBalances.set(
        publicBalancesKey(entry.walletId, entry.chainId, entry.accountId),
        entry,
      )
    }

    this.privateBalances.clear()
    for (const entry of structuredClone(
      this.seed.privateBalances ?? defaultHoldings.privateBalances,
    )) {
      this.privateBalances.set(privateBalancesKey(entry.walletId, entry.chainId), entry)
    }

    this.syncStates.clear()
    this.syncProgressSteps.clear()
    for (const sync of structuredClone(this.seed.syncStates ?? defaultHoldings.syncStates)) {
      this.syncStates.set(syncStateKey(sync.scope), sync)
    }

    this.artifacts.clear()
    this.artifactProgressSteps.clear()
    for (const artifact of structuredClone(this.seed.artifacts ?? defaultHoldings.artifacts)) {
      this.artifacts.set(artifactStateKey(artifact.resourceRef), artifact)
    }

    const defaultOperations = createDefaultOperationsFixtures(seededWallets, nowMs)
    this.quotes.clear()
    this.executionStore.pendingBalanceReads.clear()
    this.nextSubmissionOutcome = 'pending'
    this.nextApprovalOutcome = 'pending'
    this.nextShieldPreparationOutcome = { status: 'ready' }
    this.broadcasters.clear()
    this.pendingExternalReceipts = []
    this.operations.clear()
    for (const op of structuredClone(this.seed.operations ?? defaultOperations.operations)) {
      this.operations.set(op.operationId, op)
      const expiresAtMs = Date.parse(op.quote.expiresAt)
      this.quotes.set(op.quote.quoteId, {
        quoteId: op.quote.quoteId,
        quote: structuredClone(op.quote),
        createdAtUtc: op.updatedAt,
        expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : nowMs,
      })
    }

    this.transactions.clear()
    for (const tx of structuredClone(this.seed.transactions ?? defaultOperations.transactions)) {
      this.transactions.set(tx.transactionId, normalizeTransaction(tx))
    }

    // Ensure prepared operation reservations exist in privateBalances without altering
    // already-seeded spendable buckets or duplicating pre-existing reservation entries.
    if (this.seed.privateBalances === undefined && this.seed.operations === undefined) {
      for (const res of defaultOperations.reservations) {
        const balanceRecord = this.privateBalances.get(
          privateBalancesKey(res.walletId, res.chainId),
        )
        if (!balanceRecord) continue
        const exists = balanceRecord.reservations.some(
          existing =>
            existing.operationId === res.operationId &&
            existing.assetId === res.assetId &&
            existing.walletId === res.walletId &&
            existing.chainId === res.chainId,
        )
        if (exists) continue
        balanceRecord.reservations.push(structuredClone(res))
        const assetRow = balanceRecord.assets.find(row => row.assetId === res.assetId)
        if (assetRow) {
          assetRow.reserved = (BigInt(assetRow.reserved) + BigInt(res.units)).toString()
        }
      }
    }

    this.cursors.clear()
    this.cursorSeq = 0
    this.receipts.clear()
  }

  private ensureHoldingsForWallet(walletId: string): void {
    const wallet = this.wallets.get(walletId)
    if (!wallet) return
    const prepared = createPreparedWalletHoldings({
      walletId: wallet.walletId,
      ...(wallet.accountId !== undefined ? { accountId: wallet.accountId } : {}),
      nowUtc: this.runtime.nowUtc(),
    })
    for (const entry of prepared.publicAccounts) {
      const key = publicAccountKey(entry.walletId, entry.chainId)
      if (!this.publicAccounts.has(key)) {
        this.publicAccounts.set(key, entry.account)
      }
    }
    for (const entry of prepared.publicBalances) {
      const key = publicBalancesKey(entry.walletId, entry.chainId, entry.accountId)
      if (!this.publicBalances.has(key)) {
        this.publicBalances.set(key, entry)
      }
    }
    for (const entry of prepared.privateBalances) {
      const key = privateBalancesKey(entry.walletId, entry.chainId)
      if (!this.privateBalances.has(key)) {
        this.privateBalances.set(key, entry)
      }
    }
    for (const sync of prepared.syncStates) {
      const key = syncStateKey(sync.scope)
      if (!this.syncStates.has(key)) {
        this.syncStates.set(key, sync)
      }
    }
    for (const artifact of prepared.artifacts) {
      const key = artifactStateKey(artifact.resourceRef)
      if (!this.artifacts.has(key)) {
        this.artifacts.set(key, artifact)
      }
    }
  }

  setOperationScopeResolver(resolver: OperationScopeResolver): void {
    this.operationScopeResolver = resolver
  }

  setNextSubmissionOutcome(outcome: 'pending' | 'uncertain'): void {
    this.nextSubmissionOutcome = outcome
  }

  setNextApprovalOutcome(outcome: ApprovalOutcome): void {
    this.nextApprovalOutcome = outcome
  }

  setNextShieldPreparationOutcome(
    status: ShieldPreparationOutcome['status'],
    options?: { interactionRef?: Id },
  ): void {
    this.nextShieldPreparationOutcome = {
      status,
      ...(options?.interactionRef !== undefined ? { interactionRef: options.interactionRef } : {}),
    }
  }

  setNetworkBroadcaster(
    chainId: UInt,
    config: MockBroadcasterConfig,
    options?: { emitRefresh?: boolean },
  ): void {
    this.broadcasters.set(chainId, structuredClone(config))
    if (options?.emitRefresh) {
      this.runtime.emitRefresh('network')
    }
  }

  getNetworkBroadcaster(chainId: UInt): MockBroadcasterConfig {
    return structuredClone(this.broadcasters.get(chainId) ?? defaultBroadcasterConfig())
  }

  private deliverExternalReceiptToWallet(receipt: PendingExternalShieldReceipt): boolean {
    const scope: Scope = { walletId: receipt.targetWalletId, chainId: receipt.chainId }
    const balanceRecord = this.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
    if (!balanceRecord || balanceRecord.unavailable === true) return false
    const tx: Transaction = {
      transactionId: this.executionStore.nextId('tx'),
      attributionId: receipt.attributionId,
      scope: structuredClone(scope),
      role: 'receive',
      source: 'scanned',
      value: structuredClone(receipt.value),
      state: 'included',
      updatedAt: this.runtime.nowUtc(),
      revision: '1',
    }
    this.recordTransaction(tx, { attachToOperation: false, emitRefresh: false })
    return true
  }

  private enqueueExternalReceipt(receipt: PendingExternalShieldReceipt): void {
    const targetScope: Scope = { walletId: receipt.targetWalletId, chainId: receipt.chainId }
    const sync = this.syncStates.get(syncStateKey(targetScope))
    if (sync?.stage === 'ready' && this.deliverExternalReceiptToWallet(receipt)) {
      return
    }
    const alreadyQueued = this.pendingExternalReceipts.some(
      existing =>
        existing.targetWalletId === receipt.targetWalletId &&
        existing.chainId === receipt.chainId &&
        existing.attributionId === receipt.attributionId,
    )
    if (!alreadyQueued) {
      this.pendingExternalReceipts.push(structuredClone(receipt))
    }
  }

  private deliverExternalReceiptsForScope(scope: Scope): void {
    const remaining: PendingExternalShieldReceipt[] = []
    for (const receipt of this.pendingExternalReceipts) {
      if (receipt.targetWalletId === scope.walletId && receipt.chainId === scope.chainId) {
        if (!this.deliverExternalReceiptToWallet(receipt)) {
          remaining.push(receipt)
        }
      } else {
        remaining.push(receipt)
      }
    }
    this.pendingExternalReceipts = remaining
  }

  /**
   * Applies one authoritative approval settlement to a prepared Shield operation.
   * Only `confirmed` applies the reviewed-spender allowance; an unknown outcome never does.
   */
  settleApprovalTransaction(
    operationId: Id,
    state: Extract<Transaction['state'], 'included' | 'confirmed' | 'failed' | 'dropped'>,
    options?: { allowanceUnits?: UInt },
  ): boolean {
    return settleApprovalInStore(this.executionStore, operationId, state, options)
  }

  rotateShieldSpender(chainId: UInt, value: string): boolean {
    const record = this.networks.get(chainId)
    if (!record || !record.status.available) return false
    return this.setNetworkStatus(chainId, {
      ...structuredClone(record.status),
      shieldSpender: { kind: 'public', chainId, value },
    }, { emitRefresh: true })
  }

  listOperationSummaries(): { operationId: Id; kind: string; state: string }[] {
    return [...this.operations.values()].map(op => ({
      operationId: op.operationId,
      kind: op.quote.intent.kind,
      state: op.state,
    }))
  }

  private resolveOperationScope(operationId: string): Scope | undefined {
    const custom = this.operationScopeResolver?.(operationId)
    if (custom) return custom
    const op = this.operations.get(operationId)
    return op ? getOperationScope(op) : undefined
  }

  getQuoteRecord(quoteId: Id): MockQuoteRecord | undefined {
    return getQuoteFromStore(this.quoteStore, quoteId)
  }

  setQuoteRecord(record: MockQuoteRecord): void {
    storeQuoteInStore(this.quoteStore, record)
  }

  getOperationRecord(operationId: Id): MockOperationRecord | undefined {
    const op = this.operations.get(operationId)
    return op ? structuredClone(op) : undefined
  }

  setOperationRecord(record: MockOperationRecord, options?: { emitRefresh?: boolean }): void {
    this.operations.set(record.operationId, structuredClone(record))
    if (options?.emitRefresh) {
      this.runtime.emitRefresh('operations')
    }
  }

  listOperationRecords(scope?: Scope): ReturnType<typeof toOperationSnapshot>[] {
    const out: ReturnType<typeof toOperationSnapshot>[] = []
    for (const op of this.operations.values()) {
      const opScope = getOperationScope(op)
      if (scope && (opScope.walletId !== scope.walletId || opScope.chainId !== scope.chainId)) {
        continue
      }
      out.push(toOperationSnapshot(op))
    }
    return out
  }

  getTransactionRecord(transactionId: Id): Transaction | undefined {
    const tx = this.transactions.get(transactionId)
    return tx ? normalizeTransaction(tx) : undefined
  }

  recordTransaction(
    tx: Transaction,
    options?: { attachToOperation?: boolean; emitRefresh?: boolean },
  ): Transaction {
    const recorded = recordTransactionInStore(this.transactionStore, tx, options)
    if (tx.source === 'scanned' && tx.role === 'receive' && tx.attributionId !== undefined) {
      const target = receiptBucketForTransactionState(tx.state)
      if (target !== null) {
        const parsedRev = /^(0|[1-9][0-9]*)$/.test(tx.revision) ? BigInt(tx.revision) : 1n
        applyReceiptAttributionInStore(this.privateBalancesStore, tx.scope, {
          attributionId: tx.attributionId,
          assetId: tx.value.assetId,
          units: tx.value.units,
          bucket: target === 'reversed' ? 'pendingDeposit' : target,
          revision: parsedRev,
          reversed: target === 'reversed',
          ...(options?.emitRefresh !== undefined ? { emitRefresh: options.emitRefresh } : {}),
        })
      }
    }
    return recorded
  }

  updateTransactionState(
    transactionId: Id,
    patch: UpdateTransactionStatePatch,
    options?: { emitRefresh?: boolean },
  ): Transaction | undefined {
    return updateTransactionStateInStore(this.transactionStore, transactionId, patch, options)
  }

  replaceTransaction(
    originalTransactionId: Id,
    replacement: Omit<Transaction, 'operationId' | 'scope' | 'role'> & {
      operationId?: Id
      scope?: Scope
      role?: Transaction['role']
    },
    options?: { emitRefresh?: boolean },
  ): { original: Transaction; replacement: Transaction } | undefined {
    return replaceTransactionInStore(
      this.transactionStore,
      originalTransactionId,
      replacement,
      options,
    )
  }

  reverseTransaction(
    transactionId: Id,
    options?: { emitRefresh?: boolean },
  ): Transaction | undefined {
    return reverseTransactionInStore(this.transactionStore, transactionId, options)
  }

  reset(): void {
    this.runtime.reset()
  }

  setHealth(status: 'ready' | 'unavailable'): void {
    this.health = status
  }

  setCapabilities(capabilities: Capabilities): void {
    this.capabilities = structuredClone(capabilities)
  }

  getCapabilitiesSnapshot(): Capabilities {
    return structuredClone(this.capabilities)
  }

  setNetworkRecord(record: MockNetworkRecord, options?: { emitRefresh?: boolean }): void {
    this.networks.set(record.network.chainId, structuredClone(record))
    if (options?.emitRefresh) {
      this.runtime.emitRefresh('network')
    }
  }

  setNetworkStatus(
    chainId: UInt,
    status: NetworkStatus,
    options?: { emitRefresh?: boolean },
  ): boolean {
    return updateNetworkStatusInStore(this.discoveryStore, chainId, status, options)
  }

  setNetworkAssets(
    chainId: UInt,
    assets: readonly Asset[],
    options?: { emitRefresh?: boolean },
  ): boolean {
    return updateNetworkAssetsInStore(this.discoveryStore, chainId, assets, options)
  }

  setPublicAccount(walletId: string, chainId: UInt, account: Account): void {
    this.publicAccounts.set(publicAccountKey(walletId, chainId), structuredClone(account))
  }

  setPublicBalances(record: MockPublicBalancesRecord): void {
    this.publicBalances.set(
      publicBalancesKey(record.walletId, record.chainId, record.accountId),
      structuredClone(record),
    )
  }

  setPublicAllowance(
    scope: Scope,
    accountId: string,
    spender: Public,
    assetId: string,
    units: UInt,
    options?: { emitRefresh?: boolean },
  ): boolean {
    return setPublicAllowanceInStore(
      this.publicBalancesStore,
      scope,
      accountId,
      spender,
      assetId,
      units,
      options,
    )
  }

  setPrivateBalances(record: MockPrivateBalancesRecord): void {
    this.privateBalances.set(
      privateBalancesKey(record.walletId, record.chainId),
      structuredClone(record),
    )
  }

  reservePrivateFunds(
    scope: Scope,
    operationId: string,
    assetId: string,
    units: UInt,
    options?: { emitRefresh?: boolean },
  ): SafeError | null {
    return reservePrivateFundsInStore(
      this.privateBalancesStore,
      scope,
      operationId,
      assetId,
      units,
      options,
    )
  }

  releasePrivateReservation(
    scope: Scope,
    operationId: string,
    options?: { emitRefresh?: boolean },
  ): number {
    return releasePrivateReservationInStore(
      this.privateBalancesStore,
      scope,
      operationId,
      options,
    )
  }

  getPrivateReservations(scope: Scope, assetId?: string): MockReservationRecord[] {
    return getPrivateReservationsInStore(this.privateBalancesStore, scope, assetId)
  }

  setSyncState(
    scope: Scope,
    patch: Partial<Omit<Sync, 'scope' | 'revision'>> & { revision?: UInt },
    options?: { emitRefresh?: boolean },
  ): Sync {
    return setSyncStateInStore(this.readinessStore, scope, patch, options)
  }

  completeSync(scope: Scope, options?: { emitRefresh?: boolean }): Sync {
    const synced = completeSyncInStore(this.readinessStore, scope, options)
    this.deliverExternalReceiptsForScope(scope)
    return synced
  }

  failSync(scope: Scope, canRetry: boolean, options?: { emitRefresh?: boolean }): Sync {
    return failSyncInStore(this.readinessStore, scope, canRetry, options)
  }

  setSyncProgressSteps(scope: Scope, steps: readonly Progress[]): void {
    this.syncProgressSteps.set(syncStateKey(scope), steps.map(step => structuredClone(step)))
  }

  setArtifactState(
    resourceRef: Resource,
    patch: { stage: Artifact['stage']; canRetry?: boolean; revision?: UInt },
    options?: { emitRefresh?: boolean },
  ): Artifact {
    return setArtifactStateInStore(this.readinessStore, resourceRef, patch, options)
  }

  verifyArtifact(resourceRef: Resource, options?: { emitRefresh?: boolean }): Artifact {
    return setArtifactStateInStore(
      this.readinessStore,
      resourceRef,
      { stage: 'verified', canRetry: false },
      { emitRefresh: options?.emitRefresh ?? true },
    )
  }

  failArtifact(
    resourceRef: Resource,
    canRetry: boolean,
    options?: { emitRefresh?: boolean },
  ): Artifact {
    return setArtifactStateInStore(
      this.readinessStore,
      resourceRef,
      { stage: 'failed', canRetry },
      { emitRefresh: options?.emitRefresh ?? true },
    )
  }

  setArtifactProgressSteps(resourceRef: Resource, steps: readonly Progress[]): void {
    this.artifactProgressSteps.set(
      artifactStateKey(resourceRef),
      steps.map(step => structuredClone(step)),
    )
  }

  isScopeReadyForPrivateSpend(
    scope: Scope,
    extraRequirements: readonly ProofRequirement[] = [],
  ): boolean {
    return isScopeReadyForPrivateSpend(this.readinessStore, scope, extraRequirements)
  }

  setWalletRecord(wallet: MockWalletRecord): void {
    const copy = structuredClone(wallet)
    if (copy.lastActiveMs === undefined && !copy.locked) {
      copy.lastActiveMs = this.runtime.nowMs()
    }
    this.wallets.set(copy.walletId, copy)
  }

  getWalletRecord(walletId: string): MockWalletRecord | undefined {
    const wallet = this.wallets.get(walletId)
    return wallet ? structuredClone(wallet) : undefined
  }

  setWalletPermissions(
    walletId: string,
    allowed: readonly Action[],
    options?: { emitRefresh?: boolean },
  ): void {
    const wallet = this.wallets.get(walletId)
    if (!wallet) return
    wallet.allowed = [...allowed]
    wallet.revision += 1n
    if (options?.emitRefresh) {
      this.runtime.emitRefresh('wallet')
    }
  }

  setWalletAutoLock(walletId: string, autoLockSeconds: number | undefined): void {
    const wallet = this.wallets.get(walletId)
    if (!wallet) return
    if (autoLockSeconds === undefined) {
      delete wallet.autoLockSeconds
    } else {
      wallet.autoLockSeconds = autoLockSeconds
    }
    if (!wallet.locked) {
      wallet.lastActiveMs = this.runtime.nowMs()
    }
  }

  setUnlockPolicy(walletId: string, mode: UnlockPolicyMode): void {
    this.unlockPolicies.set(walletId, mode)
  }

  enforceAutoLocks(): string[] {
    return enforceWalletAutoLocks(this.walletStore)
  }

  registerHandler<C extends Command>(command: C, handler: MockCommandHandler<C>): void {
    this.customHandlers.set(command, handler as unknown as MockCommandHandler)
  }

  assertWalletAccess(
    callerId: string,
    walletId: string,
    options?: { requireUnlocked?: boolean; requireAction?: Action; chainId?: string },
  ): MockWalletRecord | SafeError {
    if (options?.chainId !== undefined && !this.capabilities.networks.includes(options.chainId)) {
      return { code: 'unsupported', message: 'checkInput', retry: 'never' }
    }
    const wallet = this.wallets.get(walletId)
    if (!wallet) {
      return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
    }
    if (wallet.ownerCallerId !== callerId) {
      return { code: 'denied', message: 'refresh', retry: 'never' }
    }
    if (options?.requireUnlocked && wallet.locked) {
      return { code: 'locked', message: 'unlock', retry: 'never' }
    }
    if (options?.requireAction !== undefined) {
      if (!this.capabilities.actions.includes(options.requireAction)) {
        return { code: 'unsupported', message: 'unavailable', retry: 'never' }
      }
      if (!wallet.allowed.includes(options.requireAction)) {
        return { code: 'denied', message: 'refresh', retry: 'never' }
      }
    }
    return wallet
  }

  paginate<T>(
    items: readonly T[],
    page: Page,
    binding: Omit<CursorBinding, 'offset'>,
  ): { items: T[]; nextCursor?: string } | SafeError {
    if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > 50) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }

    let offset = 0
    if (page.cursor !== undefined) {
      const stored = this.cursors.get(page.cursor)
      if (
        !stored ||
        stored.callerId !== binding.callerId ||
        stored.command !== binding.command ||
        stored.scopeKey !== binding.scopeKey ||
        stored.filterKey !== binding.filterKey ||
        stored.orderKey !== binding.orderKey ||
        stored.offset > items.length
      ) {
        return { code: 'invalid', message: 'refresh', retry: 'readAgain' }
      }
      offset = stored.offset
    }

    const slice = structuredClone(items.slice(offset, offset + page.limit)) as T[]
    const nextOffset = offset + slice.length
    if (nextOffset < items.length) {
      this.cursorSeq += 1
      const token = `cur-${this.cursorSeq}`
      this.cursors.set(token, { ...binding, offset: nextOffset })
      return { items: slice, nextCursor: token }
    }
    return { items: slice }
  }

  async handleRawRequest(raw: unknown, context?: Partial<MockRequestContext>): Promise<unknown> {
    const callerId = context?.callerId ?? this.defaultCallerId

    if (!validateOutgoingRequest(raw)) {
      return this.buildSafeInvalidEnvelope(raw)
    }

    const request = structuredClone(raw)
    const fault = this.runtime.consumeFault(request.command)
    let deferredWriteDelay: Extract<MockDeliveryFault, { kind: 'delay' }> | undefined
    let dropAfterAccept = false

    if (fault) {
      if (fault.kind === 'drop') {
        if (fault.afterAccept && isWriteCommand(request.command)) {
          dropAfterAccept = true
        } else {
          throw new MockDroppedReplyError()
        }
      } else if (fault.kind === 'delay') {
        if (isWriteCommand(request.command)) {
          deferredWriteDelay = fault
        } else {
          await this.runtime.waitForDelay(fault)
        }
      } else if (fault.kind === 'malformed') {
        return structuredClone(fault.payload)
      } else if (fault.kind === 'failure') {
        return this.finalizeFailure(request.command, request.requestId, fault.error)
      }
    }

    const reqContext: MockRequestContext =
      context?.channelId !== undefined ? { callerId, channelId: context.channelId } : { callerId }
    const outcome = isWriteCommand(request.command)
      ? await this.dispatchWrite(request as RequestByCommand<WriteCommand>, reqContext, deferredWriteDelay)
      : await this.dispatch(request, reqContext)

    if (dropAfterAccept) {
      throw new MockDroppedReplyError()
    }

    if (isSafeError(outcome)) {
      return this.finalizeFailure(request.command, request.requestId, outcome)
    }
    return this.finalizeSuccess(request.command, request.requestId, outcome)
  }

  private authorizeWrite(
    request: RequestByCommand<WriteCommand>,
    callerId: string,
  ): SafeError | null {
    this.enforceAutoLocks()
    if (this.health !== 'ready') {
      return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
    }

    switch (request.command) {
      case 'create_wallet':
        return (request.args.setup.kind === 'sample' &&
          this.capabilities.interactions === 'simulated' &&
          this.capabilities.createSample) ||
          (request.args.setup.kind === 'protected' &&
            this.capabilities.interactions === 'protected' &&
            this.capabilities.createProtected)
          ? null
          : { code: 'unsupported', message: 'unavailable', retry: 'never' }

      case 'import_wallet':
        return (request.args.importChoice.kind === 'sample' &&
          this.capabilities.interactions === 'simulated' &&
          this.capabilities.importSample) ||
          (request.args.importChoice.kind === 'protected' &&
            this.capabilities.interactions === 'protected' &&
            this.capabilities.restoreProtected)
          ? null
          : { code: 'unsupported', message: 'unavailable', retry: 'never' }

      case 'unlock_wallet':
      case 'lock_wallet': {
        const access = this.assertWalletAccess(callerId, request.args.walletId)
        return isSafeError(access) ? access : null
      }

      case 'start_sync': {
        const access = this.assertWalletAccess(callerId, request.args.scope.walletId, {
          requireUnlocked: true,
          requireAction: 'sync',
          chainId: request.args.scope.chainId,
        })
        return isSafeError(access) ? access : null
      }

      case 'select_public_account': {
        const access = this.assertWalletAccess(callerId, request.args.scope.walletId, {
          requireUnlocked: true,
          requireAction: 'selectAccount',
          chainId: request.args.scope.chainId,
        })
        return isSafeError(access) ? access : null
      }

      case 'prepare_shield': {
        if (!this.capabilities.shieldPreparation) {
          return { code: 'unsupported', message: 'unavailable', retry: 'never' }
        }
        const access = this.assertWalletAccess(callerId, request.args.scope.walletId, {
          requireUnlocked: true,
          requireAction: 'prepareShield',
          chainId: request.args.scope.chainId,
        })
        return isSafeError(access) ? access : null
      }

      case 'ensure_artifacts': {
        if (!this.capabilities.userPreparation) {
          return { code: 'unsupported', message: 'unavailable', retry: 'never' }
        }
        const access = this.assertWalletAccess(callerId, request.args.resourceRef.scope.walletId, {
          requireUnlocked: true,
          requireAction: 'prepare',
          chainId: request.args.resourceRef.scope.chainId,
        })
        return isSafeError(access) ? access : null
      }

      case 'create_operation': {
        const requiredAction: Action = request.args.intent.kind
        const access = this.assertWalletAccess(callerId, request.args.intent.scope.walletId, {
          requireUnlocked: true,
          requireAction: requiredAction,
          chainId: request.args.intent.scope.chainId,
        })
        return isSafeError(access) ? access : null
      }

      case 'approve_operation_token':
      case 'start_proving':
      case 'authorize_operation':
      case 'submit_operation':
      case 'cancel_operation': {
        const actionMap: Record<
          | 'approve_operation_token'
          | 'start_proving'
          | 'authorize_operation'
          | 'submit_operation'
          | 'cancel_operation',
          Action
        > = {
          approve_operation_token: 'approve',
          start_proving: 'prove',
          authorize_operation: 'authorize',
          submit_operation: 'submit',
          cancel_operation: 'cancel',
        }
        const requiredAction = actionMap[request.command]
        if (!this.capabilities.actions.includes(requiredAction)) {
          return { code: 'unsupported', message: 'unavailable', retry: 'never' }
        }
        const resolvedScope = this.resolveOperationScope(request.args.operationId)
        if (resolvedScope) {
          const access = this.assertWalletAccess(callerId, resolvedScope.walletId, {
            requireUnlocked: true,
            requireAction: requiredAction,
            chainId: resolvedScope.chainId,
          })
          if (isSafeError(access)) return access
          // Receipt replay must respect revoked payment permissions as well as
          // the transition permission. Cancellation remains independently available.
          const intent = this.operations.get(request.args.operationId)?.quote.intent
          if (intent && (request.command === 'authorize_operation' || request.command === 'submit_operation')) {
            if (!access.allowed.includes(intent.kind) || !this.capabilities.actions.includes(intent.kind)) {
              return { code: 'denied', message: 'refresh', retry: 'never' }
            }
          }
          return null
        }
        return null
      }

      case 'create_contact':
      case 'update_contact':
      case 'delete_contact': {
        const access = this.assertWalletAccess(callerId, request.args.context.walletId, {
          requireUnlocked: true,
          requireAction: 'contacts',
        })
        return isSafeError(access) ? access : null
      }

      case 'update_settings': {
        const access = this.assertWalletAccess(callerId, request.args.context.walletId, {
          requireUnlocked: true,
          requireAction: 'settings',
        })
        return isSafeError(access) ? access : null
      }
    }
  }

  private async dispatchWrite(
    request: RequestByCommand<WriteCommand>,
    context: MockRequestContext,
    deferredDelay?: Extract<MockDeliveryFault, { kind: 'delay' }>,
  ): Promise<unknown> {
    return this.receipts.execute({
      callerId: context.callerId,
      command: request.command,
      idempotencyKey: request.idempotencyKey,
      args: request.args,
      resolveOperationScope: operationId => this.resolveOperationScope(operationId),
      authorize: () => this.authorizeWrite(request, context.callerId),
      run: async () => {
        if (deferredDelay) {
          await this.runtime.waitForDelay(deferredDelay)
          const denied = this.authorizeWrite(request, context.callerId)
          if (denied) return denied
        }
        return this.dispatch(request, context)
      },
    })
  }

  private async dispatch(request: Request, context: MockRequestContext): Promise<unknown> {
    const custom = this.customHandlers.get(request.command)
    if (custom) {
      return custom(request, context)
    }

    if (request.command === 'get_app_health') {
      return { status: this.health }
    }

    if (this.health !== 'ready') {
      return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' } satisfies SafeError
    }

    switch (request.command) {
      case 'get_capabilities':
        return structuredClone(this.capabilities)

      case 'list_networks':
        return handleListNetworks(this.discoveryStore, request, context.callerId)

      case 'get_network_status':
        return handleGetNetworkStatus(this.discoveryStore, request)

      case 'list_assets':
        return handleListAssets(this.discoveryStore, request, context.callerId)

      case 'list_wallets':
        return handleListWallets(this.walletStore, request, context.callerId)

      case 'create_wallet': {
        const result = handleCreateWallet(this.walletStore, request, context.callerId)
        if (!isSafeError(result) && result.status === 'completed') {
          this.ensureHoldingsForWallet(result.walletId)
        }
        return result
      }

      case 'import_wallet': {
        const result = handleImportWallet(this.walletStore, request, context.callerId)
        if (!isSafeError(result) && result.status === 'completed') {
          this.ensureHoldingsForWallet(result.walletId)
        }
        return result
      }

      case 'get_wallet':
        return handleGetWallet(this.walletStore, request, context.callerId)

      case 'unlock_wallet':
        return handleUnlockWallet(this.walletStore, request, context.callerId)

      case 'lock_wallet':
        return handleLockWallet(this.walletStore, request, context.callerId)

      case 'get_public_account':
        return handleGetPublicAccount(this.publicBalancesStore, request, context.callerId)

      case 'select_public_account': {
        const { scope, interaction } = request.args
        if (
          (interaction.kind === 'protected' && this.capabilities.interactions !== 'protected') ||
          (interaction.kind === 'sample' && this.capabilities.interactions !== 'simulated')
        ) {
          return { code: 'unsupported', message: 'unavailable', retry: 'never' }
        }
        const wallet = this.wallets.get(scope.walletId)
        if (!wallet) return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
        const key = publicAccountKey(scope.walletId, scope.chainId)
        if (interaction.kind === 'disconnect') {
          this.publicAccounts.set(key, { kind: 'absent' })
          delete wallet.accountId
          wallet.revision += 1n
          this.runtime.emitRefresh('wallet')
          this.runtime.emitRefresh('balances')
          return { kind: 'absent' }
        }
        if (interaction.kind === 'protected') {
          const baseAccountId = wallet.accountId?.replace(/-selected$/, '') ??
            `sample-acct-${wallet.walletId}`
          const accountId = `${baseAccountId}-selected`
          const selected: Account = {
            kind: 'linked',
            accountId,
            address: {
              kind: 'public',
              chainId: scope.chainId,
              value: `sample-pub-addr-${accountId}`,
            },
            signerAvailable: this.capabilities.publicSigning !== 'unavailable',
            shieldPreparation: this.capabilities.shieldPreparation ? 'required' : 'notRequired',
          }
          this.publicAccounts.set(key, selected)
          wallet.accountId = accountId
          wallet.revision += 1n
          this.runtime.emitRefresh('balances')
          return structuredClone(selected)
        }
        const account = this.publicAccounts.get(key)
        if (account?.kind !== 'linked' || account.accountId !== interaction.accountId) {
          return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
        }
        wallet.accountId = account.accountId
        return structuredClone(account)
      }

      case 'get_public_balances': {
        const result = handleGetPublicBalances(this.publicBalancesStore, request, context.callerId)
        if (!isSafeError(result)) acknowledgeBalanceRead(this.executionStore, result.scope, 'public')
        return result
      }

      case 'get_private_balances': {
        const result = handleGetPrivateBalances(this.privateBalancesStore, request, context.callerId)
        if (!isSafeError(result)) acknowledgeBalanceRead(this.executionStore, result.scope, 'private')
        return result
      }

      case 'start_sync':
        return handleStartSync(this.readinessStore, request, context.callerId, context.channelId)

      case 'get_sync_status':
        return handleGetSyncStatus(this.readinessStore, request, context.callerId)

      case 'get_artifact_status':
        return handleGetArtifactStatus(this.readinessStore, request, context.callerId)

      case 'ensure_artifacts':
        return handleEnsureArtifacts(
          this.readinessStore,
          request,
          context.callerId,
          context.channelId,
        )

      case 'prepare_shield':
        return handlePrepareShield(this.executionStore, request, context.callerId)

      case 'estimate_operation':
        return handleEstimateOperation(this.executionStore, request, context.callerId)

      case 'create_operation':
        return handleCreateOperation(this.executionStore, request, context.callerId)

      case 'get_operation':
        return handleGetOperation(this.executionStore, request, context.callerId)

      case 'approve_operation_token':
        return handleApproveOperationToken(this.executionStore, request, context.callerId)

      case 'authorize_operation':
        return handleAuthorizeOperation(this.executionStore, request, context.callerId)

      case 'submit_operation':
        return handleSubmitOperation(this.executionStore, request, context.callerId, context.channelId)

      case 'cancel_operation':
        return handleCancelOperation(this.executionStore, request, context.callerId)

      case 'list_operations':
        refreshScope(this.executionStore, request.args.scope, context.callerId)
        return handleListOperations(this.operationQueryStore, request, context.callerId)

      case 'list_transactions':
        return handleListTransactions(this.transactionStore, request, context.callerId)

      case 'get_transaction':
        return handleGetTransaction(this.transactionStore, request, context.callerId)

      case 'list_pending_requests': {
        const { context: pendingContext, page } = request.args
        if (pendingContext.kind === 'wallet') {
          const access = this.assertWalletAccess(context.callerId, pendingContext.walletId, {
            requireUnlocked: true,
            requireAction: 'view',
            ...(pendingContext.chainId !== undefined ? { chainId: pendingContext.chainId } : {}),
          })
          if (isSafeError(access)) return access
        }
        const scopeKey = pendingContext.kind === 'onboarding'
          ? `onboarding:${context.callerId}`
          : `wallet:${context.callerId}:${pendingContext.walletId}:${pendingContext.chainId ?? '*'}`
        return this.paginate([], page, {
          callerId: context.callerId,
          command: 'list_pending_requests',
          scopeKey,
          filterKey: pendingContext.recoveryRef ?? '*',
          orderKey: 'pending-request-order',
        })
      }

      default:
        return { code: 'unsupported', message: 'unavailable', retry: 'never' } satisfies SafeError
    }
  }

  private finalizeSuccess(command: Command, requestId: string, result: unknown): Success | Failure {
    const candidate = {
      kind: 'success',
      version: CONTRACT_VERSION,
      command,
      requestId,
      result: structuredClone(result),
    }
    if (validateSuccess(candidate)) {
      return candidate
    }
    return this.finalizeFailure(command, requestId, {
      code: 'failed',
      message: 'refresh',
      retry: 'readAgain',
    })
  }

  private finalizeFailure(command: Command, requestId: string, error: SafeError): Failure {
    const candidate: Failure = {
      kind: 'failure',
      version: CONTRACT_VERSION,
      command,
      requestId,
      error: {
        code: error.code,
        message: error.message,
        retry: error.retry,
      },
    }
    if (!validateFailure(candidate)) {
      return {
        kind: 'failure',
        version: CONTRACT_VERSION,
        command,
        requestId,
        error: { code: 'failed', message: 'unavailable', retry: 'never' },
      }
    }
    return candidate
  }

  private buildSafeInvalidEnvelope(raw: unknown): Failure {
    const maybeObj = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const rawCmd = maybeObj['command']
    const command: Command =
      typeof rawCmd === 'string' && (ALL_COMMANDS as readonly string[]).includes(rawCmd)
        ? (rawCmd as Command)
        : 'get_app_health'
    const rawReqId = maybeObj['requestId']
    const requestId =
      typeof rawReqId === 'string' && rawReqId.length > 0 && !/\s/.test(rawReqId)
        ? rawReqId
        : 'invalid-request'
    return this.finalizeFailure(command, requestId, {
      code: 'invalid',
      message: 'checkInput',
      retry: 'never',
    })
  }
}

export function createMockService(options?: MockServiceOptions): MockWalletService {
  return new MockWalletService(options)
}

export interface MockClientOptions {
  callerId?: string
}

export function createMockClient(
  service: MockWalletService = createMockService(),
  clientOptions?: MockClientOptions,
): BackendClient {
  const callerId = clientOptions?.callerId ?? DEFAULT_CALLER_ID

  async function send<C extends Command>(
    command: C,
    args: CommandArgs<C>,
    options?: ReadCallOptions | WriteCallOptions | ProgressWriteCallOptions,
  ) {
    const requestId = options?.requestId ?? nextRequestId('mock')
    const idempotencyKey =
      options !== undefined && 'idempotencyKey' in options ? options.idempotencyKey : undefined
    const envelope = buildRequestEnvelope(command, args, requestId, idempotencyKey)

    if (!validateOutgoingRequest(envelope)) {
      return {
        ok: false as const,
        command,
        requestId,
        error: mapTransportError(command, 'invalidRequest'),
      }
    }

    const onProgress =
      isProgressCommand(command) && options !== undefined && 'onProgress' in options
        ? options.onProgress
        : undefined
    let channelId: string | undefined
    let disposeChannel: (() => void) | undefined

    if (onProgress) {
      channelId = nextRequestId('chan')
      disposeChannel = service.runtime.registerChannel(channelId, rawFrame => {
        const progress = parseProgressChannel(rawFrame)
        if (progress) {
          onProgress(progress)
        }
      })
    }

    try {
      const context: Partial<MockRequestContext> =
        channelId !== undefined ? { callerId, channelId } : { callerId }
      const rawReply = await service.handleRawRequest(envelope, context)
      const listOperationsFilterKind =
        command === 'list_operations'
          ? (args as CommandArgs<'list_operations'>).filters.kind
          : undefined
      return parseReply(
        rawReply,
        listOperationsFilterKind !== undefined
          ? { command, requestId, listOperationsFilterKind }
          : { command, requestId },
      )
    } catch (error) {
      const reason = error instanceof MockDroppedReplyError ? 'timeout' : 'transport'
      return {
        ok: false as const,
        command,
        requestId,
        error: mapTransportError(command, reason),
      }
    } finally {
      disposeChannel?.()
    }
  }

  return createTypedBackendClient({
    read: <C extends ReadCommand>(
      command: C,
      args: CommandArgs<C>,
      options?: ReadCallOptions,
    ) => send(command, args, options),

    write: <C extends WriteCommand>(
      command: C,
      args: CommandArgs<C>,
      options: C extends ProgressCommand ? ProgressWriteCallOptions : WriteCallOptions,
    ) => send(command, args, options),

    onRefresh: observer =>
      service.runtime.subscribeRefresh(rawNotice => {
        const notice = parseRefreshEvent(rawNotice)
        if (notice) {
          observer(notice)
        }
      }),
  })
}
