// Generated from ipc-schema.json. Do not edit.

/**
 * Privacy Wallet IPC 0.3.0. One application message. Transport handles are separate.
 */
export type WalletMessage = Request | Success | Failure | Channel | Refresh;
export type Request =
  | GetAppHealthRequest
  | GetCapabilitiesRequest
  | ListNetworksRequest
  | GetNetworkStatusRequest
  | ListAssetsRequest
  | ListWalletsRequest
  | CreateWalletRequest
  | ImportWalletRequest
  | GetWalletRequest
  | UnlockWalletRequest
  | LockWalletRequest
  | GetPublicAccountRequest
  | SelectPublicAccountRequest
  | GetPublicBalancesRequest
  | GetPrivateBalancesRequest
  | StartSyncRequest
  | GetSyncStatusRequest
  | GetArtifactStatusRequest
  | EnsureArtifactsRequest
  | PrepareShieldRequest
  | EstimateOperationRequest
  | CreateOperationRequest
  | ApproveOperationTokenRequest
  | StartProvingRequest
  | AuthorizeOperationRequest
  | SubmitOperationRequest
  | CancelOperationRequest
  | ListOperationsRequest
  | GetOperationRequest
  | ListTransactionsRequest
  | GetTransactionRequest
  | ListPendingRequestsRequest
  | ListContactsRequest
  | CreateContactRequest
  | UpdateContactRequest
  | DeleteContactRequest
  | GetSettingsRequest
  | UpdateSettingsRequest;
export type Version = "0.3.0";
export type Id = string;
export type UInt = string;
export type WalletSetup =
  | Sample
  | {
      kind: "protected";
      purpose: "createWallet";
      walletType: "full";
      interactionRef?: Id;
    };
export type SampleId = "sampleA" | "sampleB";
export type WalletType = "full" | "viewOnly";
export type ImportChoice =
  | Sample
  | {
      kind: "protected";
      purpose: "restoreWallet";
      walletType: WalletType;
      interactionRef?: Id;
    };
export type UnlockInteraction =
  | {
      kind: "sample";
    }
  | {
      kind: "protected";
      purpose: "unlockWallet";
      interactionRef?: Id;
    };
export type AccountSelectionInteraction =
  | {
      kind: "sample";
      accountId: Id;
    }
  | {
      kind: "protected";
      purpose: "selectAccount";
      interactionRef?: Id;
    }
  | {
      kind: "disconnect";
    };
export type SyncAction = "scan" | "refreshEligibility" | "retryProofs";
export type ShieldPrepInteraction =
  | {
      kind: "sample";
      purpose: "shieldPreparation";
    }
  | {
      kind: "protected";
      purpose: "shieldPreparation";
      interactionRef?: Id;
    };
export type Intent =
  | {
      kind: "shield";
      scope: Scope;
      assetId: Id;
      units: Positive;
      amountMode?: AmountMode;
      accountId: Id;
      destination: Private;
      spender: Public;
    }
  | {
      kind: "transfer";
      scope: Scope;
      assetId: Id;
      units: Positive;
      amountMode?: AmountMode;
      destination: Private;
      method: Method;
      feeAssetId?: Id;
      accountId?: Id;
      senderVisibility?: SenderVisibility;
    }
  | {
      kind: "unshield";
      scope: Scope;
      assetId: Id;
      units: Positive;
      amountMode?: AmountMode;
      destination: Public;
      method: Method;
      feeAssetId?: Id;
      accountId?: Id;
    };
export type Positive = string;
export type AmountMode = "fundingTotal" | "recipientNet";
export type Private =
  | {
      kind: "private";
      applicability: "universal";
      value: Id;
    }
  | {
      kind: "private";
      applicability: "restricted";
      chainId: UInt;
      value: Id;
    };
export type Method = "broadcaster" | "selfRelay";
export type SenderVisibility = "hidden" | "disclosed";
export type Destination = Public | Private;
export type Utc = string;
export type FundingSource =
  | {
      kind: "privateBalance";
    }
  | {
      kind: "publicAccount";
      accountId: Id;
    };
export type FeeTreatment = "included" | "additional";
export type AuthorizationInteraction =
  | {
      kind: "sample";
      purpose: OperationAuthPurpose;
    }
  | {
      kind: "protected";
      purpose: OperationAuthPurpose;
      interactionRef?: Id;
    };
export type OperationAuthPurpose = "privateSpend" | "publicSign";
export type OpState =
  | "created"
  | "approvalRequired"
  | "approving"
  | "proving"
  | "awaitingAuthorization"
  | "ready"
  | "submitting"
  | "uncertain"
  | "pending"
  | "completed"
  | "reviewRequired"
  | "cancelling"
  | "cancelled"
  | "failed"
  | "reversed";
export type PendingRequestContext =
  | {
      kind: "onboarding";
      recoveryRef?: Id;
    }
  | {
      kind: "wallet";
      walletId: Id;
      chainId?: UInt;
      recoveryRef?: Id;
    };
export type Label = string;
export type Success =
  | GetAppHealthSuccess
  | GetCapabilitiesSuccess
  | ListNetworksSuccess
  | GetNetworkStatusSuccess
  | ListAssetsSuccess
  | ListWalletsSuccess
  | CreateWalletSuccess
  | ImportWalletSuccess
  | GetWalletSuccess
  | UnlockWalletSuccess
  | LockWalletSuccess
  | GetPublicAccountSuccess
  | SelectPublicAccountSuccess
  | GetPublicBalancesSuccess
  | GetPrivateBalancesSuccess
  | StartSyncSuccess
  | GetSyncStatusSuccess
  | GetArtifactStatusSuccess
  | EnsureArtifactsSuccess
  | PrepareShieldSuccess
  | EstimateOperationSuccess
  | CreateOperationSuccess
  | ApproveOperationTokenSuccess
  | StartProvingSuccess
  | AuthorizeOperationSuccess
  | SubmitOperationSuccess
  | CancelOperationSuccess
  | ListOperationsSuccess
  | GetOperationSuccess
  | ListTransactionsSuccess
  | GetTransactionSuccess
  | ListPendingRequestsSuccess
  | ListContactsSuccess
  | CreateContactSuccess
  | UpdateContactSuccess
  | DeleteContactSuccess
  | GetSettingsSuccess
  | UpdateSettingsSuccess;
export type ServiceProfile = "railgun" | "sample";
export type Action =
  | "view"
  | "receive"
  | "shield"
  | "transfer"
  | "unshield"
  | "approve"
  | "prove"
  | "authorize"
  | "submit"
  | "cancel"
  | "sync"
  | "prepare"
  | "selectAccount"
  | "prepareShield"
  | "contacts"
  | "settings";
export type AuthorityMode = "simulated" | "protected" | "unavailable";
export type NetworkStatus =
  | {
      chainId: UInt;
      available: false;
    }
  | {
      chainId: UInt;
      available: true;
      deploymentId: Id;
      protocolVersion: Id;
      gasAsset: GasAsset;
      height?: UInt;
      shieldSpender?: Public;
      proofResources: ProofRequirement[];
      methods: Method[];
      feeAssets: Id[];
      /**
       * @minItems 1
       */
      senderVisibility?: SenderVisibility[];
      limits?: NetworkLimits;
    };
export type Onboarded =
  | {
      status: "completed";
      walletId: Id;
      next: "unlock" | "refresh" | "sync";
      interactionRef?: Id;
    }
  | {
      status: "pending" | "interrupted";
      purpose: "createWallet" | "restoreWallet";
      interactionRef: Id;
    }
  | {
      status: "declined";
      purpose: "createWallet" | "restoreWallet";
      interactionRef?: Id;
    };
export type Wallet =
  | {
      kind: "locked";
      walletId: Id;
      revision: UInt;
    }
  | {
      kind: "unlocked";
      walletId: Id;
      walletType: WalletType;
      allowed: Action[];
      addresses: Private[];
      accountId?: Id;
      revision: UInt;
    };
export type Account =
  | {
      kind: "absent";
    }
  | {
      kind: "linked";
      accountId: Id;
      address: Public;
      signerAvailable: boolean;
      shieldPreparation: ShieldPreparationState;
    };
export type ShieldPreparationState = "notRequired" | "required" | "ready";
export type PublicBalances =
  | {
      scope: Scope;
      accountId: Id;
      gas: Value;
      tokens: {
        balance: Value;
      }[];
      revision: UInt;
    }
  | {
      scope: Scope;
      accountId: Id;
      spender: Public;
      gas: Value;
      tokens: {
        balance: Value;
        allowance: UInt;
      }[];
      revision: UInt;
    };
export type EligibilityStatus = "ready" | "checking" | "degraded" | "unavailable";
export type EligibilityReason =
  "shieldPending" | "shieldBlocked" | "proofSubmitted" | "missingInternalProof" | "missingExternalProof" | "unknown";
export type UnavailableRetryReason =
  | "notNeeded"
  | "inProgress"
  | "networkUnavailable"
  | "permissionDenied"
  | "policyBlocked"
  | "awaitingExternal"
  | "serviceUnavailable";
export type AuthorizationStatus =
  "notRequired" | "none" | "pending" | "granted" | "declined" | "invalidated" | "interrupted";
export type Lookup =
  | {
      kind: "found";
      operation: Operation;
    }
  | {
      kind: "unresolved";
    }
  | {
      kind: "notAccepted";
    };
export type PendingCommand =
  | "create_wallet"
  | "import_wallet"
  | "unlock_wallet"
  | "lock_wallet"
  | "select_public_account"
  | "start_sync"
  | "ensure_artifacts"
  | "prepare_shield"
  | "create_operation"
  | "approve_operation_token"
  | "start_proving"
  | "authorize_operation"
  | "submit_operation"
  | "cancel_operation"
  | "create_contact"
  | "update_contact"
  | "delete_contact"
  | "update_settings";
export type InteractionPurpose =
  | "createWallet"
  | "restoreWallet"
  | "unlockWallet"
  | "selectAccount"
  | "shieldPreparation"
  | "privateSpend"
  | "publicSign";
export type BlockedScope =
  | {
      kind: "onboarding";
    }
  | {
      kind: "wallet";
      walletId: Id;
    }
  | {
      kind: "network";
      scope: Scope;
      reserved?: Value[];
    };
export type ResultReference =
  | {
      kind: "wallet";
      walletId: Id;
    }
  | {
      kind: "account";
      scope: Scope;
      accountId: Id;
    }
  | {
      kind: "operation";
      scope: Scope;
      operationId: Id;
    }
  | {
      kind: "transaction";
      scope: Scope;
      transactionId: Id;
    };
export type Command =
  | "get_app_health"
  | "get_capabilities"
  | "list_networks"
  | "get_network_status"
  | "list_assets"
  | "list_wallets"
  | "create_wallet"
  | "import_wallet"
  | "get_wallet"
  | "unlock_wallet"
  | "lock_wallet"
  | "get_public_account"
  | "select_public_account"
  | "get_public_balances"
  | "get_private_balances"
  | "start_sync"
  | "get_sync_status"
  | "get_artifact_status"
  | "ensure_artifacts"
  | "prepare_shield"
  | "estimate_operation"
  | "create_operation"
  | "approve_operation_token"
  | "start_proving"
  | "authorize_operation"
  | "submit_operation"
  | "cancel_operation"
  | "list_operations"
  | "get_operation"
  | "list_transactions"
  | "get_transaction"
  | "list_pending_requests"
  | "list_contacts"
  | "create_contact"
  | "update_contact"
  | "delete_contact"
  | "get_settings"
  | "update_settings";

export interface GetAppHealthRequest {
  kind: "request";
  version: Version;
  command: "get_app_health";
  requestId: Id;
  args: {};
}
export interface GetCapabilitiesRequest {
  kind: "request";
  version: Version;
  command: "get_capabilities";
  requestId: Id;
  args: {};
}
export interface ListNetworksRequest {
  kind: "request";
  version: Version;
  command: "list_networks";
  requestId: Id;
  args: {
    page: Page;
  };
}
export interface Page {
  cursor?: Id;
  limit: number;
}
export interface GetNetworkStatusRequest {
  kind: "request";
  version: Version;
  command: "get_network_status";
  requestId: Id;
  args: {
    chainId: UInt;
  };
}
export interface ListAssetsRequest {
  kind: "request";
  version: Version;
  command: "list_assets";
  requestId: Id;
  args: {
    chainId: UInt;
    page: Page;
  };
}
export interface ListWalletsRequest {
  kind: "request";
  version: Version;
  command: "list_wallets";
  requestId: Id;
  args: {
    page: Page;
  };
}
export interface CreateWalletRequest {
  kind: "request";
  version: Version;
  command: "create_wallet";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    setup: WalletSetup;
  };
}
export interface Sample {
  kind: "sample";
  sampleId: SampleId;
  walletType: WalletType;
}
export interface ImportWalletRequest {
  kind: "request";
  version: Version;
  command: "import_wallet";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    importChoice: ImportChoice;
    scanOrigin?: {
      chainId: UInt;
      height: UInt;
    };
  };
}
export interface GetWalletRequest {
  kind: "request";
  version: Version;
  command: "get_wallet";
  requestId: Id;
  args: {
    walletId: Id;
  };
}
export interface UnlockWalletRequest {
  kind: "request";
  version: Version;
  command: "unlock_wallet";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    walletId: Id;
    unlockInteraction: UnlockInteraction;
  };
}
export interface LockWalletRequest {
  kind: "request";
  version: Version;
  command: "lock_wallet";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    walletId: Id;
  };
}
export interface GetPublicAccountRequest {
  kind: "request";
  version: Version;
  command: "get_public_account";
  requestId: Id;
  args: {
    scope: Scope;
  };
}
export interface Scope {
  walletId: Id;
  chainId: UInt;
}
export interface SelectPublicAccountRequest {
  kind: "request";
  version: Version;
  command: "select_public_account";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    scope: Scope;
    interaction: AccountSelectionInteraction;
  };
}
export interface GetPublicBalancesRequest {
  kind: "request";
  version: Version;
  command: "get_public_balances";
  requestId: Id;
  args: {
    scope: Scope;
    accountId: Id;
    spender?: Public;
  };
}
export interface Public {
  kind: "public";
  chainId: UInt;
  value: Id;
}
export interface GetPrivateBalancesRequest {
  kind: "request";
  version: Version;
  command: "get_private_balances";
  requestId: Id;
  args: {
    scope: Scope;
  };
}
export interface StartSyncRequest {
  kind: "request";
  version: Version;
  command: "start_sync";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    scope: Scope;
    action?: SyncAction;
  };
}
export interface GetSyncStatusRequest {
  kind: "request";
  version: Version;
  command: "get_sync_status";
  requestId: Id;
  args: {
    scope: Scope;
  };
}
export interface GetArtifactStatusRequest {
  kind: "request";
  version: Version;
  command: "get_artifact_status";
  requestId: Id;
  args: {
    resourceRef: Resource;
  };
}
export interface Resource {
  scope: Scope;
  resourceId: Id;
  version: Id;
}
export interface EnsureArtifactsRequest {
  kind: "request";
  version: Version;
  command: "ensure_artifacts";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    resourceRef: Resource;
  };
}
export interface PrepareShieldRequest {
  kind: "request";
  version: Version;
  command: "prepare_shield";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    scope: Scope;
    accountId: Id;
    interaction: ShieldPrepInteraction;
  };
}
export interface EstimateOperationRequest {
  kind: "request";
  version: Version;
  command: "estimate_operation";
  requestId: Id;
  args: {
    intent: Intent;
  };
}
export interface CreateOperationRequest {
  kind: "request";
  version: Version;
  command: "create_operation";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    intent: Intent;
    confirmedQuote: Quote;
  };
}
export interface Quote {
  quoteId: Id;
  deploymentId: Id;
  intent: Intent;
  amountMode: AmountMode;
  beneficiary?: "self" | "external";
  senderVisibility?: SenderVisibility;
  broadcaster?: BroadcasterTerms;
  gasTerms?: GasTerms;
  expiresAt: Utc;
  fees: QuoteFee[];
  /**
   * @minItems 1
   */
  debits: SourceDebit[];
  expectedChange?: Value[];
  estimatedHolds?: Value[];
  net: Value;
  approval?: Approval;
  resources: Resource[];
}
export interface BroadcasterTerms {
  broadcasterId: Id;
  feeRecipient: Destination;
  feeAssetId: Id;
}
export interface GasTerms {
  accountId: Id;
  estimatedGas: Value;
  maxGasCeiling: Value;
  approvalEstimatedGas?: Value;
  approvalMaxGasCeiling?: Value;
}
export interface Value {
  chainId: UInt;
  assetId: Id;
  units: UInt;
}
export interface QuoteFee {
  category: "gas" | "submission" | "protocol" | "approval";
  value: Value;
  maxValue?: Value;
  payer: FundingSource;
  treatment: FeeTreatment;
  recipient?: Destination;
}
export interface SourceDebit {
  source: FundingSource;
  value: Value;
  maxValue?: Value;
}
export interface Approval {
  accountId: Id;
  spender: Public;
  assetId: Id;
  units: Positive;
}
export interface ApproveOperationTokenRequest {
  kind: "request";
  version: Version;
  command: "approve_operation_token";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    operationId: Id;
    approvalConsent: Approval;
  };
}
export interface StartProvingRequest {
  kind: "request";
  version: Version;
  command: "start_proving";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    operationId: Id;
  };
}
export interface AuthorizeOperationRequest {
  kind: "request";
  version: Version;
  command: "authorize_operation";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    operationId: Id;
    authorizationInteraction: AuthorizationInteraction;
  };
}
export interface SubmitOperationRequest {
  kind: "request";
  version: Version;
  command: "submit_operation";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    operationId: Id;
  };
}
export interface CancelOperationRequest {
  kind: "request";
  version: Version;
  command: "cancel_operation";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    operationId: Id;
  };
}
export interface ListOperationsRequest {
  kind: "request";
  version: Version;
  command: "list_operations";
  requestId: Id;
  args: {
    scope: Scope;
    filters:
      | {
          kind: "browse";
          state?: OpState;
        }
      | {
          kind: "creationKey";
          key: Id;
        }
      | {
          kind: "recoveryRef";
          recoveryRef: Id;
        };
    page: Page;
  };
}
export interface GetOperationRequest {
  kind: "request";
  version: Version;
  command: "get_operation";
  requestId: Id;
  args: {
    operationId: Id;
  };
}
export interface ListTransactionsRequest {
  kind: "request";
  version: Version;
  command: "list_transactions";
  requestId: Id;
  args: {
    scope: Scope;
    operationId?: Id;
    page: Page;
  };
}
export interface GetTransactionRequest {
  kind: "request";
  version: Version;
  command: "get_transaction";
  requestId: Id;
  args: {
    transactionId: Id;
  };
}
export interface ListPendingRequestsRequest {
  kind: "request";
  version: Version;
  command: "list_pending_requests";
  requestId: Id;
  args: {
    context: PendingRequestContext;
    page: Page;
  };
}
export interface ListContactsRequest {
  kind: "request";
  version: Version;
  command: "list_contacts";
  requestId: Id;
  args: {
    context: {
      walletId: Id;
    };
    page: Page;
  };
}
export interface CreateContactRequest {
  kind: "request";
  version: Version;
  command: "create_contact";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    context: {
      walletId: Id;
    };
    contact: {
      label: Label;
      /**
       * @minItems 1
       */
      destinations: Destination[];
    };
  };
}
export interface UpdateContactRequest {
  kind: "request";
  version: Version;
  command: "update_contact";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    context: {
      walletId: Id;
    };
    contactId: Id;
    changes: {
      label: Label;
      /**
       * @minItems 1
       */
      destinations: Destination[];
      revision: UInt;
    };
  };
}
export interface DeleteContactRequest {
  kind: "request";
  version: Version;
  command: "delete_contact";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    context: {
      walletId: Id;
      expectedRevision: UInt;
    };
    contactId: Id;
  };
}
export interface GetSettingsRequest {
  kind: "request";
  version: Version;
  command: "get_settings";
  requestId: Id;
  args: {
    context: {
      walletId: Id;
    };
  };
}
export interface UpdateSettingsRequest {
  kind: "request";
  version: Version;
  command: "update_settings";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    context: {
      walletId: Id;
    };
    changes: Settings;
  };
}
export interface Settings {
  network: UInt;
  autoLockSeconds: Positive;
  preferredMethod?: Method;
  revision: UInt;
}
export interface GetAppHealthSuccess {
  kind: "success";
  version: Version;
  command: "get_app_health";
  requestId: Id;
  result: {
    status: "ready" | "unavailable";
  };
}
export interface GetCapabilitiesSuccess {
  kind: "success";
  version: Version;
  command: "get_capabilities";
  requestId: Id;
  result: Capabilities;
}
export interface Capabilities {
  contractVersion: Version;
  profile: ServiceProfile;
  networks: UInt[];
  actions: Action[];
  methods: Method[];
  interactions: AuthorityMode;
  publicSigning: AuthorityMode;
  privateSpending: AuthorityMode;
  userPreparation: boolean;
  shieldPreparation: boolean;
  createSample: boolean;
  importSample: boolean;
  createProtected: boolean;
  restoreProtected: boolean;
}
export interface ListNetworksSuccess {
  kind: "success";
  version: Version;
  command: "list_networks";
  requestId: Id;
  result: {
    /**
     * @maxItems 50
     */
    items: Network[];
    nextCursor?: Id;
  };
}
export interface Network {
  chainId: UInt;
  label: Label;
}
export interface GetNetworkStatusSuccess {
  kind: "success";
  version: Version;
  command: "get_network_status";
  requestId: Id;
  result: NetworkStatus;
}
export interface GasAsset {
  chainId: UInt;
  assetId: Id;
  symbol: Label;
  decimals: UInt;
}
export interface ProofRequirement {
  resourceId: Id;
  version: Id;
}
export interface NetworkLimits {
  maxInputs?: Positive;
  minShieldUnits?: Positive;
  maxShieldUnits?: Positive;
  maxPaymentUnits?: Positive;
}
export interface ListAssetsSuccess {
  kind: "success";
  version: Version;
  command: "list_assets";
  requestId: Id;
  result: {
    /**
     * @maxItems 50
     */
    items: Asset[];
    nextCursor?: Id;
  };
}
export interface Asset {
  chainId: UInt;
  assetId: Id;
  contract: Public;
  symbol: Label;
  decimals: UInt;
}
export interface ListWalletsSuccess {
  kind: "success";
  version: Version;
  command: "list_wallets";
  requestId: Id;
  result: {
    /**
     * @maxItems 50
     */
    items: WalletSummary[];
    nextCursor?: Id;
  };
}
export interface WalletSummary {
  walletId: Id;
  locked: boolean;
  revision: UInt;
}
export interface CreateWalletSuccess {
  kind: "success";
  version: Version;
  command: "create_wallet";
  requestId: Id;
  result: Onboarded;
}
export interface ImportWalletSuccess {
  kind: "success";
  version: Version;
  command: "import_wallet";
  requestId: Id;
  result: Onboarded;
}
export interface GetWalletSuccess {
  kind: "success";
  version: Version;
  command: "get_wallet";
  requestId: Id;
  result: Wallet;
}
export interface UnlockWalletSuccess {
  kind: "success";
  version: Version;
  command: "unlock_wallet";
  requestId: Id;
  result: Wallet;
}
export interface LockWalletSuccess {
  kind: "success";
  version: Version;
  command: "lock_wallet";
  requestId: Id;
  result: {
    kind: "locked";
    walletId: Id;
    revision: UInt;
  };
}
export interface GetPublicAccountSuccess {
  kind: "success";
  version: Version;
  command: "get_public_account";
  requestId: Id;
  result: Account;
}
export interface SelectPublicAccountSuccess {
  kind: "success";
  version: Version;
  command: "select_public_account";
  requestId: Id;
  result: Account;
}
export interface GetPublicBalancesSuccess {
  kind: "success";
  version: Version;
  command: "get_public_balances";
  requestId: Id;
  result: PublicBalances;
}
export interface GetPrivateBalancesSuccess {
  kind: "success";
  version: Version;
  command: "get_private_balances";
  requestId: Id;
  result: PrivateBalances;
}
export interface PrivateBalances {
  scope: Scope;
  eligibilityStatus: EligibilityStatus;
  assets: {
    assetId: Id;
    spendable: UInt;
    incoming: UInt;
    pendingDeposit: UInt;
    reserved: UInt;
    ineligible: UInt;
    eligibility: EligibilityEntry[];
  }[];
  revision: UInt;
}
export interface EligibilityEntry {
  reason: EligibilityReason;
  units: Positive;
  bucket: "incoming" | "pendingDeposit" | "ineligible";
  recoveryAction?: SyncAction;
  unavailableReason?: UnavailableRetryReason;
}
export interface StartSyncSuccess {
  kind: "success";
  version: Version;
  command: "start_sync";
  requestId: Id;
  result: Sync;
}
export interface Sync {
  scope: Scope;
  origin: UInt;
  current: UInt;
  target: UInt;
  stage: "idle" | "syncing" | "ready" | "stale" | "failed";
  eligibilityStage: EligibilityStatus;
  supportedActions: SyncAction[];
  updatedAt: Utc;
  canRetry: boolean;
  unavailableReason?: UnavailableRetryReason;
  revision: UInt;
}
export interface GetSyncStatusSuccess {
  kind: "success";
  version: Version;
  command: "get_sync_status";
  requestId: Id;
  result: Sync;
}
export interface GetArtifactStatusSuccess {
  kind: "success";
  version: Version;
  command: "get_artifact_status";
  requestId: Id;
  result: Artifact;
}
export interface Artifact {
  resourceRef: Resource;
  stage: "missing" | "fetching" | "verifying" | "verified" | "failed";
  canRetry: boolean;
  unavailableReason?: UnavailableRetryReason;
  revision: UInt;
}
export interface EnsureArtifactsSuccess {
  kind: "success";
  version: Version;
  command: "ensure_artifacts";
  requestId: Id;
  result: Artifact;
}
export interface PrepareShieldSuccess {
  kind: "success";
  version: Version;
  command: "prepare_shield";
  requestId: Id;
  result: ShieldPreparation;
}
export interface ShieldPreparation {
  scope: Scope;
  accountId: Id;
  purpose: "shieldPreparation";
  status: "ready" | "pending" | "declined" | "interrupted";
  interactionRef?: Id;
  revision: UInt;
}
export interface EstimateOperationSuccess {
  kind: "success";
  version: Version;
  command: "estimate_operation";
  requestId: Id;
  result: Quote;
}
export interface CreateOperationSuccess {
  kind: "success";
  version: Version;
  command: "create_operation";
  requestId: Id;
  result: Operation;
}
export interface Operation {
  operationId: Id;
  quote: Quote;
  state: OpState;
  allowedNext: ("approve" | "prove" | "authorize" | "submit" | "cancel" | "refresh" | "review")[];
  authorization: OperationAuthorization;
  reserved: Value[];
  expectedChange?: Value[];
  proofCount?: UInt;
  transactionIds: Id[];
  progress?: Progress;
  updatedAt: Utc;
  revision: UInt;
}
export interface OperationAuthorization {
  privateSpend: AuthorizationStatus;
  publicSign: AuthorizationStatus;
  nextPurpose?: OperationAuthPurpose;
  interactionRef?: Id;
}
export interface Progress {
  stage: "queued" | "syncing" | "fetching" | "verifying" | "proving" | "submitting" | "waiting";
  sequence: UInt;
  percent?: number;
}
export interface ApproveOperationTokenSuccess {
  kind: "success";
  version: Version;
  command: "approve_operation_token";
  requestId: Id;
  result: Operation;
}
export interface StartProvingSuccess {
  kind: "success";
  version: Version;
  command: "start_proving";
  requestId: Id;
  result: Operation;
}
export interface AuthorizeOperationSuccess {
  kind: "success";
  version: Version;
  command: "authorize_operation";
  requestId: Id;
  result: Operation;
}
export interface SubmitOperationSuccess {
  kind: "success";
  version: Version;
  command: "submit_operation";
  requestId: Id;
  result: Operation;
}
export interface CancelOperationSuccess {
  kind: "success";
  version: Version;
  command: "cancel_operation";
  requestId: Id;
  result: Operation;
}
export interface ListOperationsSuccess {
  kind: "success";
  version: Version;
  command: "list_operations";
  requestId: Id;
  result:
    | {
        kind: "page";
        page: {
          /**
           * @maxItems 50
           */
          items: Operation[];
          nextCursor?: Id;
        };
      }
    | Lookup;
}
export interface GetOperationSuccess {
  kind: "success";
  version: Version;
  command: "get_operation";
  requestId: Id;
  result: Operation;
}
export interface ListTransactionsSuccess {
  kind: "success";
  version: Version;
  command: "list_transactions";
  requestId: Id;
  result: {
    /**
     * @maxItems 50
     */
    items: Transaction[];
    nextCursor?: Id;
  };
}
export interface Transaction {
  transactionId: Id;
  operationId?: Id;
  attributionId?: Id;
  scope: Scope;
  role: "approval" | "deposit" | "transfer" | "unshield" | "receive" | "change";
  source: "local" | "scanned";
  value: Value;
  fee?: Value;
  change?: Value;
  state: "pending" | "unknown" | "included" | "confirmed" | "failed" | "replaced" | "dropped" | "reversed";
  hash?: Id;
  confirmations?: UInt;
  replacementId?: Id;
  updatedAt?: Utc;
  revision: UInt;
}
export interface GetTransactionSuccess {
  kind: "success";
  version: Version;
  command: "get_transaction";
  requestId: Id;
  result: Transaction;
}
export interface ListPendingRequestsSuccess {
  kind: "success";
  version: Version;
  command: "list_pending_requests";
  requestId: Id;
  result: {
    /**
     * @maxItems 50
     */
    items: PendingRequest[];
    nextCursor?: Id;
  };
}
export interface PendingRequest {
  recoveryRef: Id;
  category: "interaction" | "write";
  command: PendingCommand;
  purpose?: InteractionPurpose;
  state: "pending" | "unresolved" | "interrupted" | "resolved" | "notAccepted";
  blockedScope: BlockedScope;
  nextAction: "wait" | "reconcile" | "readOperation" | "readWallet" | "cancelOrRetry" | "newReview";
  resultRef?: ResultReference;
  updatedAt: Utc;
  revision: UInt;
}
export interface ListContactsSuccess {
  kind: "success";
  version: Version;
  command: "list_contacts";
  requestId: Id;
  result: {
    /**
     * @maxItems 50
     */
    items: Contact[];
    nextCursor?: Id;
  };
}
export interface Contact {
  contactId: Id;
  label: Label;
  /**
   * @minItems 1
   */
  destinations: Destination[];
  revision: UInt;
}
export interface CreateContactSuccess {
  kind: "success";
  version: Version;
  command: "create_contact";
  requestId: Id;
  result: Contact;
}
export interface UpdateContactSuccess {
  kind: "success";
  version: Version;
  command: "update_contact";
  requestId: Id;
  result: Contact;
}
export interface DeleteContactSuccess {
  kind: "success";
  version: Version;
  command: "delete_contact";
  requestId: Id;
  result: {
    contactId: Id;
    deleted: true;
  };
}
export interface GetSettingsSuccess {
  kind: "success";
  version: Version;
  command: "get_settings";
  requestId: Id;
  result: Settings;
}
export interface UpdateSettingsSuccess {
  kind: "success";
  version: Version;
  command: "update_settings";
  requestId: Id;
  result: Settings;
}
export interface Failure {
  kind: "failure";
  version: Version;
  command: Command;
  requestId: Id;
  error: Error;
}
export interface Error {
  code:
    | "unavailable"
    | "incompatible"
    | "invalid"
    | "locked"
    | "denied"
    | "notReady"
    | "insufficient"
    | "expired"
    | "changed"
    | "conflict"
    | "unknownOutcome"
    | "unsupported"
    | "notFound"
    | "declined"
    | "failed"
    | "pending"
    | "stale"
    | "blocked"
    | "interrupted";
  message: "refresh" | "unlock" | "checkInput" | "review" | "wait" | "contactSupport" | "unavailable";
  retry: "never" | "readAgain" | "reconcile" | "newReview";
}
export interface Channel {
  kind: "progress";
  version: Version;
  progress: Progress;
}
export interface Refresh {
  kind: "refresh";
  version: Version;
  topic:
    "wallet" | "balances" | "operations" | "network" | "sync" | "resources" | "contacts" | "settings" | "capabilities";
}
