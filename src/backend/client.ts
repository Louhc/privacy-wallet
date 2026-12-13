import type {
  Account,
  AccountSelectionInteraction,
  Action,
  AmountMode,
  Approval,
  Artifact,
  Asset,
  AuthorityMode,
  AuthorizationInteraction,
  AuthorizationStatus,
  BlockedScope,
  BroadcasterTerms,
  Capabilities,
  Channel,
  Command,
  Contact,
  Destination,
  EligibilityEntry,
  EligibilityReason,
  EligibilityStatus,
  Error as WireError,
  Failure,
  FeeTreatment,
  FundingSource,
  GasAsset,
  GasTerms,
  Id,
  ImportChoice,
  Intent,
  InteractionPurpose,
  Label,
  Lookup,
  Method,
  Network,
  NetworkLimits,
  NetworkStatus,
  Onboarded,
  OpState,
  Operation,
  OperationAuthorization,
  OperationAuthPurpose,
  Page,
  PendingRequest,
  PendingRequestContext,
  Positive,
  Private,
  PrivateBalances,
  Progress,
  ProofRequirement,
  Public,
  PublicBalances,
  Quote,
  QuoteFee,
  Refresh,
  Request,
  Resource,
  ResultReference,
  Sample,
  Scope,
  SenderVisibility,
  ServiceProfile,
  Settings,
  ShieldPreparation,
  ShieldPreparationState,
  ShieldPrepInteraction,
  SourceDebit,
  Success,
  Sync,
  SyncAction,
  Transaction,
  UInt,
  UnavailableRetryReason,
  UnlockInteraction,
  Utc,
  Value,
  Version,
  Wallet,
  WalletMessage,
  WalletSetup,
  WalletSummary,
  WalletType,
} from './generated/messages'

export type {
  Account,
  AccountSelectionInteraction,
  Action,
  AmountMode,
  Approval,
  Artifact,
  Asset,
  AuthorityMode,
  AuthorizationInteraction,
  AuthorizationStatus,
  BlockedScope,
  BroadcasterTerms,
  Capabilities,
  Channel,
  Command,
  Contact,
  Destination,
  EligibilityEntry,
  EligibilityReason,
  EligibilityStatus,
  Failure,
  FeeTreatment,
  FundingSource,
  GasAsset,
  GasTerms,
  Id,
  ImportChoice,
  Intent,
  InteractionPurpose,
  Label,
  Lookup,
  Method,
  Network,
  NetworkLimits,
  NetworkStatus,
  Onboarded,
  OpState,
  Operation,
  OperationAuthorization,
  OperationAuthPurpose,
  Page,
  PendingRequest,
  PendingRequestContext,
  Positive,
  Private,
  PrivateBalances,
  Progress,
  ProofRequirement,
  Public,
  PublicBalances,
  Quote,
  QuoteFee,
  Refresh,
  Request,
  Resource,
  ResultReference,
  Sample,
  Scope,
  SenderVisibility,
  ServiceProfile,
  Settings,
  ShieldPreparation,
  ShieldPreparationState,
  ShieldPrepInteraction,
  SourceDebit,
  Success,
  Sync,
  SyncAction,
  Transaction,
  UInt,
  UnavailableRetryReason,
  UnlockInteraction,
  Utc,
  Value,
  Version,
  Wallet,
  WalletMessage,
  WalletSetup,
  WalletSummary,
  WalletType,
}

export const CONTRACT_VERSION: Version = '0.3.0'

export type SafeError = WireError

export type RequestByCommand<C extends Command> = Extract<Request, { command: C }>
export type SuccessByCommand<C extends Command> = Extract<Success, { command: C }>
export type CommandArgs<C extends Command> = RequestByCommand<C>['args']
export type CommandResult<C extends Command> = SuccessByCommand<C>['result']

export type WriteCommand = Extract<Request, { idempotencyKey: string }>['command']
export type ReadCommand = Exclude<Command, WriteCommand>
export type ProgressCommand = 'start_sync' | 'ensure_artifacts' | 'start_proving' | 'submit_operation'

export interface ClientSuccess<C extends Command> {
  ok: true
  command: C
  requestId: Id
  result: CommandResult<C>
}

export interface ClientFailure<C extends Command> {
  ok: false
  command: C
  requestId: Id
  error: SafeError
}

export type ClientResponse<C extends Command> = ClientSuccess<C> | ClientFailure<C>

export type ProgressObserver = (progress: Progress) => void
export type RefreshObserver = (refresh: Refresh) => void
export type Unsubscribe = () => void

export interface ReadCallOptions {
  requestId?: Id
}

export interface WriteCallOptions {
  requestId?: Id
  idempotencyKey: Id
}

export interface ProgressWriteCallOptions extends WriteCallOptions {
  onProgress?: ProgressObserver
}

export interface BackendClient {
  read<C extends ReadCommand>(
    command: C,
    args: CommandArgs<C>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<C>>

  write<C extends WriteCommand>(
    command: C,
    args: CommandArgs<C>,
    options: C extends ProgressCommand ? ProgressWriteCallOptions : WriteCallOptions,
  ): Promise<ClientResponse<C>>

  onRefresh(observer: RefreshObserver): Unsubscribe

  // Startup and discovery
  getAppHealth(options?: ReadCallOptions): Promise<ClientResponse<'get_app_health'>>
  getCapabilities(options?: ReadCallOptions): Promise<ClientResponse<'get_capabilities'>>
  listNetworks(
    args: CommandArgs<'list_networks'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_networks'>>
  getNetworkStatus(
    args: CommandArgs<'get_network_status'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_network_status'>>
  listAssets(
    args: CommandArgs<'list_assets'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_assets'>>

  // Wallet lifecycle and holdings
  listWallets(
    args: CommandArgs<'list_wallets'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_wallets'>>
  createWallet(
    args: CommandArgs<'create_wallet'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'create_wallet'>>
  importWallet(
    args: CommandArgs<'import_wallet'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'import_wallet'>>
  getWallet(
    args: CommandArgs<'get_wallet'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_wallet'>>
  unlockWallet(
    args: CommandArgs<'unlock_wallet'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'unlock_wallet'>>
  lockWallet(
    args: CommandArgs<'lock_wallet'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'lock_wallet'>>
  getPublicAccount(
    args: CommandArgs<'get_public_account'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_public_account'>>
  selectPublicAccount(
    args: CommandArgs<'select_public_account'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'select_public_account'>>
  getPublicBalances(
    args: CommandArgs<'get_public_balances'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_public_balances'>>
  getPrivateBalances(
    args: CommandArgs<'get_private_balances'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_private_balances'>>

  // Synchronization and proving resources
  startSync(
    args: CommandArgs<'start_sync'>,
    options: ProgressWriteCallOptions,
  ): Promise<ClientResponse<'start_sync'>>
  getSyncStatus(
    args: CommandArgs<'get_sync_status'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_sync_status'>>
  getArtifactStatus(
    args: CommandArgs<'get_artifact_status'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_artifact_status'>>
  ensureArtifacts(
    args: CommandArgs<'ensure_artifacts'>,
    options: ProgressWriteCallOptions,
  ): Promise<ClientResponse<'ensure_artifacts'>>

  // Execution and reconciliation
  prepareShield(
    args: CommandArgs<'prepare_shield'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'prepare_shield'>>
  estimateOperation(
    args: CommandArgs<'estimate_operation'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'estimate_operation'>>
  createOperation(
    args: CommandArgs<'create_operation'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'create_operation'>>
  approveOperationToken(
    args: CommandArgs<'approve_operation_token'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'approve_operation_token'>>
  startProving(
    args: CommandArgs<'start_proving'>,
    options: ProgressWriteCallOptions,
  ): Promise<ClientResponse<'start_proving'>>
  authorizeOperation(
    args: CommandArgs<'authorize_operation'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'authorize_operation'>>
  submitOperation(
    args: CommandArgs<'submit_operation'>,
    options: ProgressWriteCallOptions,
  ): Promise<ClientResponse<'submit_operation'>>
  cancelOperation(
    args: CommandArgs<'cancel_operation'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'cancel_operation'>>
  listOperations(
    args: CommandArgs<'list_operations'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_operations'>>
  getOperation(
    args: CommandArgs<'get_operation'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_operation'>>
  listTransactions(
    args: CommandArgs<'list_transactions'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_transactions'>>
  getTransaction(
    args: CommandArgs<'get_transaction'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_transaction'>>
  listPendingRequests(
    args: CommandArgs<'list_pending_requests'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_pending_requests'>>

  // Contacts and preferences
  listContacts(
    args: CommandArgs<'list_contacts'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'list_contacts'>>
  createContact(
    args: CommandArgs<'create_contact'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'create_contact'>>
  updateContact(
    args: CommandArgs<'update_contact'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'update_contact'>>
  deleteContact(
    args: CommandArgs<'delete_contact'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'delete_contact'>>
  getSettings(
    args: CommandArgs<'get_settings'>,
    options?: ReadCallOptions,
  ): Promise<ClientResponse<'get_settings'>>
  updateSettings(
    args: CommandArgs<'update_settings'>,
    options: WriteCallOptions,
  ): Promise<ClientResponse<'update_settings'>>
}

export {
  createWriteCoordinator,
  paymentConflictKey,
  walletPaymentBlockKey,
  type CoordinatedWriteOptions,
  type CoordinatedWriteResult,
  type ServicePendingBlock,
  type TrackedWrite,
  type TrackedWriteStatus,
  type WriteCoordinator,
} from './write-coordinator'
