// Generated from ipc-schema.json. Do not edit.

/**
 * Privacy Wallet IPC 0.2.0. One application message. Transport handles are separate.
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
  | GetPublicBalancesRequest
  | GetPrivateBalancesRequest
  | StartSyncRequest
  | GetSyncStatusRequest
  | GetArtifactStatusRequest
  | EnsureArtifactsRequest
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
  | ListContactsRequest
  | CreateContactRequest
  | UpdateContactRequest
  | DeleteContactRequest
  | GetSettingsRequest
  | UpdateSettingsRequest;
export type Version = "0.2.0";
export type Id = string;
export type UInt = string;
export type WalletType = "full" | "viewOnly";
export type Intent =
  | {
      kind: "shield";
      scope: Scope;
      assetId: Id;
      units: Positive;
      accountId: Id;
      destination: Private;
      spender: Public;
    }
  | {
      kind: "transfer";
      scope: Scope;
      assetId: Id;
      units: Positive;
      destination: Private;
      method: Method;
    }
  | {
      kind: "unshield";
      scope: Scope;
      assetId: Id;
      units: Positive;
      destination: Public;
      method: Method;
    };
export type Positive = string;
export type Method = "broadcaster" | "selfRelay";
export type Utc = string;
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
export type Label = string;
export type Destination = Public | Private;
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
  | GetPublicBalancesSuccess
  | GetPrivateBalancesSuccess
  | StartSyncSuccess
  | GetSyncStatusSuccess
  | GetArtifactStatusSuccess
  | EnsureArtifactsSuccess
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
  | ListContactsSuccess
  | CreateContactSuccess
  | UpdateContactSuccess
  | DeleteContactSuccess
  | GetSettingsSuccess
  | UpdateSettingsSuccess;
export type Action =
  | "view"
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
  | "contacts"
  | "settings";
export type NetworkStatus =
  | {
      chainId: UInt;
      available: false;
    }
  | {
      chainId: UInt;
      available: true;
      height?: UInt;
      shieldSpender?: Public;
      proofResources: ProofRequirement[];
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
    };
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
  | "get_public_balances"
  | "get_private_balances"
  | "start_sync"
  | "get_sync_status"
  | "get_artifact_status"
  | "ensure_artifacts"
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
    setup: Sample;
  };
}
export interface Sample {
  sampleId: "sampleA" | "sampleB";
  walletType: WalletType;
}
export interface ImportWalletRequest {
  kind: "request";
  version: Version;
  command: "import_wallet";
  requestId: Id;
  idempotencyKey: Id;
  args: {
    importChoice: Sample;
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
    unlockInteraction: "sample";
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
export interface GetPublicBalancesRequest {
  kind: "request";
  version: Version;
  command: "get_public_balances";
  requestId: Id;
  args: {
    scope: Scope;
    accountId: Id;
    spender: Public;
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
export interface EstimateOperationRequest {
  kind: "request";
  version: Version;
  command: "estimate_operation";
  requestId: Id;
  args: {
    intent: Intent;
  };
}
export interface Private {
  kind: "private";
  chainId: UInt;
  value: Id;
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
  intent: Intent;
  expiresAt: Utc;
  fees: {
    category: "gas" | "submission" | "protocol" | "approval";
    value: Value;
  }[];
  net: Value;
  approval?: Approval;
  resources: Resource[];
}
export interface Value {
  chainId: UInt;
  assetId: Id;
  units: UInt;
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
    authorizationInteraction: "sample";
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
  networks: UInt[];
  actions: Action[];
  methods: Method[];
  signing: "simulated" | "unavailable";
  userPreparation: boolean;
  createSample: boolean;
  importSample: boolean;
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
export interface ProofRequirement {
  resourceId: Id;
  version: Id;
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
export interface Onboarded {
  walletId: Id;
  next: "unlock" | "refresh" | "sync";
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
export interface GetPublicBalancesSuccess {
  kind: "success";
  version: Version;
  command: "get_public_balances";
  requestId: Id;
  result: PublicBalances;
}
export interface PublicBalances {
  scope: Scope;
  accountId: Id;
  spender: Public;
  gas: Value;
  tokens: {
    balance: Value;
    allowance: UInt;
  }[];
  revision: UInt;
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
  assets: {
    assetId: Id;
    spendable: UInt;
    incoming: UInt;
    pendingDeposit: UInt;
    reserved: UInt;
  }[];
  revision: UInt;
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
  updatedAt: Utc;
  canRetry: boolean;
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
  revision: UInt;
}
export interface EnsureArtifactsSuccess {
  kind: "success";
  version: Version;
  command: "ensure_artifacts";
  requestId: Id;
  result: Artifact;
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
  authorization: "none" | "pending" | "granted" | "declined" | "invalidated";
  reserved: Value[];
  transactionIds: Id[];
  progress?: Progress;
  updatedAt: Utc;
  revision: UInt;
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
  operationId: Id;
  scope: Scope;
  role: "approval" | "deposit" | "transfer" | "unshield";
  state: "pending" | "unknown" | "included" | "confirmed" | "failed" | "replaced" | "dropped" | "reversed";
  hash?: Id;
  confirmations?: UInt;
  replacementId?: Id;
  revision: UInt;
}
export interface GetTransactionSuccess {
  kind: "success";
  version: Version;
  command: "get_transaction";
  requestId: Id;
  result: Transaction;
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
    | "failed";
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
