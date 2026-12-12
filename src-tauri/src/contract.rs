//! Closed serde mappings for Privacy Wallet IPC 0.2.0.
//!
//! No wallet business logic belongs in this module. Validate messages against
//! `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` before
//! accepting untrusted payloads.

use serde::{de, Deserialize, Deserializer, Serialize, Serializer};

fn reject_null<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TrueOnly;

impl Serialize for TrueOnly {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_bool(true)
    }
}

impl<'de> Deserialize<'de> for TrueOnly {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        if bool::deserialize(deserializer)? {
            Ok(Self)
        } else {
            Err(de::Error::custom("expected boolean true"))
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FalseOnly;

impl Serialize for FalseOnly {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_bool(false)
    }
}

impl<'de> Deserialize<'de> for FalseOnly {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        if !bool::deserialize(deserializer)? {
            Ok(Self)
        } else {
            Err(de::Error::custom("expected boolean false"))
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Version {
    #[serde(rename = "0.2.0")]
    V0_2_0,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RequestKind {
    #[serde(rename = "request")]
    Request,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SuccessKind {
    #[serde(rename = "success")]
    Success,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FailureKind {
    #[serde(rename = "failure")]
    Failure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProgressKind {
    #[serde(rename = "progress")]
    Progress,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RefreshKind {
    #[serde(rename = "refresh")]
    Refresh,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PublicKind {
    #[serde(rename = "public")]
    Public,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PrivateKind {
    #[serde(rename = "private")]
    Private,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LockedKind {
    #[serde(rename = "locked")]
    Locked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum UnlockedKind {
    #[serde(rename = "unlocked")]
    Unlocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SampleInteraction {
    #[serde(rename = "sample")]
    Sample,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum Command {
    #[serde(rename = "get_app_health")]
    GetAppHealth,
    #[serde(rename = "get_capabilities")]
    GetCapabilities,
    #[serde(rename = "list_networks")]
    ListNetworks,
    #[serde(rename = "get_network_status")]
    GetNetworkStatus,
    #[serde(rename = "list_assets")]
    ListAssets,
    #[serde(rename = "list_wallets")]
    ListWallets,
    #[serde(rename = "create_wallet")]
    CreateWallet,
    #[serde(rename = "import_wallet")]
    ImportWallet,
    #[serde(rename = "get_wallet")]
    GetWallet,
    #[serde(rename = "unlock_wallet")]
    UnlockWallet,
    #[serde(rename = "lock_wallet")]
    LockWallet,
    #[serde(rename = "get_public_account")]
    GetPublicAccount,
    #[serde(rename = "get_public_balances")]
    GetPublicBalances,
    #[serde(rename = "get_private_balances")]
    GetPrivateBalances,
    #[serde(rename = "start_sync")]
    StartSync,
    #[serde(rename = "get_sync_status")]
    GetSyncStatus,
    #[serde(rename = "get_artifact_status")]
    GetArtifactStatus,
    #[serde(rename = "ensure_artifacts")]
    EnsureArtifacts,
    #[serde(rename = "estimate_operation")]
    EstimateOperation,
    #[serde(rename = "create_operation")]
    CreateOperation,
    #[serde(rename = "approve_operation_token")]
    ApproveOperationToken,
    #[serde(rename = "start_proving")]
    StartProving,
    #[serde(rename = "authorize_operation")]
    AuthorizeOperation,
    #[serde(rename = "submit_operation")]
    SubmitOperation,
    #[serde(rename = "cancel_operation")]
    CancelOperation,
    #[serde(rename = "list_operations")]
    ListOperations,
    #[serde(rename = "get_operation")]
    GetOperation,
    #[serde(rename = "list_transactions")]
    ListTransactions,
    #[serde(rename = "get_transaction")]
    GetTransaction,
    #[serde(rename = "list_contacts")]
    ListContacts,
    #[serde(rename = "create_contact")]
    CreateContact,
    #[serde(rename = "update_contact")]
    UpdateContact,
    #[serde(rename = "delete_contact")]
    DeleteContact,
    #[serde(rename = "get_settings")]
    GetSettings,
    #[serde(rename = "update_settings")]
    UpdateSettings,
}

impl Command {
    pub const ALL: [Command; 35] = [
        Command::GetAppHealth,
        Command::GetCapabilities,
        Command::ListNetworks,
        Command::GetNetworkStatus,
        Command::ListAssets,
        Command::ListWallets,
        Command::CreateWallet,
        Command::ImportWallet,
        Command::GetWallet,
        Command::UnlockWallet,
        Command::LockWallet,
        Command::GetPublicAccount,
        Command::GetPublicBalances,
        Command::GetPrivateBalances,
        Command::StartSync,
        Command::GetSyncStatus,
        Command::GetArtifactStatus,
        Command::EnsureArtifacts,
        Command::EstimateOperation,
        Command::CreateOperation,
        Command::ApproveOperationToken,
        Command::StartProving,
        Command::AuthorizeOperation,
        Command::SubmitOperation,
        Command::CancelOperation,
        Command::ListOperations,
        Command::GetOperation,
        Command::ListTransactions,
        Command::GetTransaction,
        Command::ListContacts,
        Command::CreateContact,
        Command::UpdateContact,
        Command::DeleteContact,
        Command::GetSettings,
        Command::UpdateSettings,
    ];
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scope {
    pub wallet_id: String,
    pub chain_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Page {
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub cursor: Option<String>,
    pub limit: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageResult<T> {
    pub items: Vec<T>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Network {
    pub chain_id: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProofRequirement {
    pub resource_id: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnavailableNetworkStatus {
    pub chain_id: String,
    pub available: FalseOnly,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AvailableNetworkStatus {
    pub chain_id: String,
    pub available: TrueOnly,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub height: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub shield_spender: Option<PublicAddress>,
    pub proof_resources: Vec<ProofRequirement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum NetworkStatus {
    Unavailable(UnavailableNetworkStatus),
    Available(AvailableNetworkStatus),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Asset {
    pub chain_id: String,
    pub asset_id: String,
    pub symbol: String,
    pub decimals: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetValue {
    pub chain_id: String,
    pub asset_id: String,
    pub units: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicAddress {
    pub kind: PublicKind,
    pub chain_id: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateAddress {
    pub kind: PrivateKind,
    pub chain_id: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Destination {
    Public(PublicAddress),
    Private(PrivateAddress),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum WalletType {
    #[serde(rename = "full")]
    Full,
    #[serde(rename = "viewOnly")]
    ViewOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Method {
    #[serde(rename = "broadcaster")]
    Broadcaster,
    #[serde(rename = "selfRelay")]
    SelfRelay,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Action {
    #[serde(rename = "view")]
    View,
    #[serde(rename = "shield")]
    Shield,
    #[serde(rename = "transfer")]
    Transfer,
    #[serde(rename = "unshield")]
    Unshield,
    #[serde(rename = "approve")]
    Approve,
    #[serde(rename = "prove")]
    Prove,
    #[serde(rename = "authorize")]
    Authorize,
    #[serde(rename = "submit")]
    Submit,
    #[serde(rename = "cancel")]
    Cancel,
    #[serde(rename = "sync")]
    Sync,
    #[serde(rename = "prepare")]
    Prepare,
    #[serde(rename = "contacts")]
    Contacts,
    #[serde(rename = "settings")]
    Settings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SigningMode {
    #[serde(rename = "simulated")]
    Simulated,
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capabilities {
    pub contract_version: Version,
    pub networks: Vec<String>,
    pub actions: Vec<Action>,
    pub methods: Vec<Method>,
    pub signing: SigningMode,
    pub user_preparation: bool,
    pub create_sample: bool,
    pub import_sample: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SampleId {
    #[serde(rename = "sampleA")]
    SampleA,
    #[serde(rename = "sampleB")]
    SampleB,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Sample {
    pub sample_id: SampleId,
    pub wallet_type: WalletType,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WalletSummary {
    pub wallet_id: String,
    pub locked: bool,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LockedWallet {
    pub kind: LockedKind,
    pub wallet_id: String,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnlockedWallet {
    pub kind: UnlockedKind,
    pub wallet_id: String,
    pub wallet_type: WalletType,
    pub allowed: Vec<Action>,
    pub addresses: Vec<PrivateAddress>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub account_id: Option<String>,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Wallet {
    Locked(LockedWallet),
    Unlocked(UnlockedWallet),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OnboardedNext {
    #[serde(rename = "unlock")]
    Unlock,
    #[serde(rename = "refresh")]
    Refresh,
    #[serde(rename = "sync")]
    Sync,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Onboarded {
    pub wallet_id: String,
    pub next: OnboardedNext,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum Account {
    #[serde(rename = "absent")]
    Absent {},
    #[serde(rename = "linked", rename_all = "camelCase")]
    Linked {
        account_id: String,
        address: PublicAddress,
        signer_available: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TokenBalance {
    pub balance: AssetValue,
    pub allowance: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicBalances {
    pub scope: Scope,
    pub account_id: String,
    pub spender: PublicAddress,
    pub gas: AssetValue,
    pub tokens: Vec<TokenBalance>,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateAssetBalance {
    pub asset_id: String,
    pub spendable: String,
    pub incoming: String,
    pub pending_deposit: String,
    pub reserved: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateBalances {
    pub scope: Scope,
    pub assets: Vec<PrivateAssetBalance>,
    pub revision: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SyncStage {
    #[serde(rename = "idle")]
    Idle,
    #[serde(rename = "syncing")]
    Syncing,
    #[serde(rename = "ready")]
    Ready,
    #[serde(rename = "stale")]
    Stale,
    #[serde(rename = "failed")]
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SyncStatus {
    pub scope: Scope,
    pub origin: String,
    pub current: String,
    pub target: String,
    pub stage: SyncStage,
    pub updated_at: String,
    pub can_retry: bool,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Resource {
    pub scope: Scope,
    pub resource_id: String,
    pub version: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ArtifactStage {
    #[serde(rename = "missing")]
    Missing,
    #[serde(rename = "fetching")]
    Fetching,
    #[serde(rename = "verifying")]
    Verifying,
    #[serde(rename = "verified")]
    Verified,
    #[serde(rename = "failed")]
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Artifact {
    pub resource_ref: Resource,
    pub stage: ArtifactStage,
    pub can_retry: bool,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum Intent {
    #[serde(rename = "shield", rename_all = "camelCase")]
    Shield {
        scope: Scope,
        asset_id: String,
        units: String,
        account_id: String,
        destination: PrivateAddress,
        spender: PublicAddress,
    },
    #[serde(rename = "transfer", rename_all = "camelCase")]
    Transfer {
        scope: Scope,
        asset_id: String,
        units: String,
        destination: PrivateAddress,
        method: Method,
    },
    #[serde(rename = "unshield", rename_all = "camelCase")]
    Unshield {
        scope: Scope,
        asset_id: String,
        units: String,
        destination: PublicAddress,
        method: Method,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Approval {
    pub account_id: String,
    pub spender: PublicAddress,
    pub asset_id: String,
    pub units: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FeeCategory {
    #[serde(rename = "gas")]
    Gas,
    #[serde(rename = "submission")]
    Submission,
    #[serde(rename = "protocol")]
    Protocol,
    #[serde(rename = "approval")]
    Approval,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuoteFee {
    pub category: FeeCategory,
    pub value: AssetValue,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Quote {
    pub quote_id: String,
    pub intent: Intent,
    pub expires_at: String,
    pub fees: Vec<QuoteFee>,
    pub net: AssetValue,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub approval: Option<Approval>,
    pub resources: Vec<Resource>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransactionRole {
    #[serde(rename = "approval")]
    Approval,
    #[serde(rename = "deposit")]
    Deposit,
    #[serde(rename = "transfer")]
    Transfer,
    #[serde(rename = "unshield")]
    Unshield,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransactionState {
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "unknown")]
    Unknown,
    #[serde(rename = "included")]
    Included,
    #[serde(rename = "confirmed")]
    Confirmed,
    #[serde(rename = "failed")]
    Failed,
    #[serde(rename = "replaced")]
    Replaced,
    #[serde(rename = "dropped")]
    Dropped,
    #[serde(rename = "reversed")]
    Reversed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Transaction {
    pub transaction_id: String,
    pub operation_id: String,
    pub scope: Scope,
    pub role: TransactionRole,
    pub state: TransactionState,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub confirmations: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub replacement_id: Option<String>,
    pub revision: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OpState {
    #[serde(rename = "created")]
    Created,
    #[serde(rename = "approvalRequired")]
    ApprovalRequired,
    #[serde(rename = "approving")]
    Approving,
    #[serde(rename = "proving")]
    Proving,
    #[serde(rename = "awaitingAuthorization")]
    AwaitingAuthorization,
    #[serde(rename = "ready")]
    Ready,
    #[serde(rename = "submitting")]
    Submitting,
    #[serde(rename = "uncertain")]
    Uncertain,
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "completed")]
    Completed,
    #[serde(rename = "reviewRequired")]
    ReviewRequired,
    #[serde(rename = "cancelling")]
    Cancelling,
    #[serde(rename = "cancelled")]
    Cancelled,
    #[serde(rename = "failed")]
    Failed,
    #[serde(rename = "reversed")]
    Reversed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AllowedNext {
    #[serde(rename = "approve")]
    Approve,
    #[serde(rename = "prove")]
    Prove,
    #[serde(rename = "authorize")]
    Authorize,
    #[serde(rename = "submit")]
    Submit,
    #[serde(rename = "cancel")]
    Cancel,
    #[serde(rename = "refresh")]
    Refresh,
    #[serde(rename = "review")]
    Review,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuthorizationState {
    #[serde(rename = "none")]
    None,
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "granted")]
    Granted,
    #[serde(rename = "declined")]
    Declined,
    #[serde(rename = "invalidated")]
    Invalidated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProgressStage {
    #[serde(rename = "queued")]
    Queued,
    #[serde(rename = "syncing")]
    Syncing,
    #[serde(rename = "fetching")]
    Fetching,
    #[serde(rename = "verifying")]
    Verifying,
    #[serde(rename = "proving")]
    Proving,
    #[serde(rename = "submitting")]
    Submitting,
    #[serde(rename = "waiting")]
    Waiting,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Progress {
    pub stage: ProgressStage,
    pub sequence: String,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub percent: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Operation {
    pub operation_id: String,
    pub quote: Quote,
    pub state: OpState,
    pub allowed_next: Vec<AllowedNext>,
    pub authorization: AuthorizationState,
    pub reserved: Vec<AssetValue>,
    pub transaction_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub progress: Option<Progress>,
    pub updated_at: String,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Contact {
    pub contact_id: String,
    pub label: String,
    pub destinations: Vec<Destination>,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub network: String,
    pub auto_lock_seconds: String,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub preferred_method: Option<Method>,
    pub revision: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ErrorCode {
    #[serde(rename = "unavailable")]
    Unavailable,
    #[serde(rename = "incompatible")]
    Incompatible,
    #[serde(rename = "invalid")]
    Invalid,
    #[serde(rename = "locked")]
    Locked,
    #[serde(rename = "denied")]
    Denied,
    #[serde(rename = "notReady")]
    NotReady,
    #[serde(rename = "insufficient")]
    Insufficient,
    #[serde(rename = "expired")]
    Expired,
    #[serde(rename = "changed")]
    Changed,
    #[serde(rename = "conflict")]
    Conflict,
    #[serde(rename = "unknownOutcome")]
    UnknownOutcome,
    #[serde(rename = "unsupported")]
    Unsupported,
    #[serde(rename = "notFound")]
    NotFound,
    #[serde(rename = "declined")]
    Declined,
    #[serde(rename = "failed")]
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ErrorMessage {
    #[serde(rename = "refresh")]
    Refresh,
    #[serde(rename = "unlock")]
    Unlock,
    #[serde(rename = "checkInput")]
    CheckInput,
    #[serde(rename = "review")]
    Review,
    #[serde(rename = "wait")]
    Wait,
    #[serde(rename = "contactSupport")]
    ContactSupport,
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RetryGuidance {
    #[serde(rename = "never")]
    Never,
    #[serde(rename = "readAgain")]
    ReadAgain,
    #[serde(rename = "reconcile")]
    Reconcile,
    #[serde(rename = "newReview")]
    NewReview,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SafeError {
    pub code: ErrorCode,
    pub message: ErrorMessage,
    pub retry: RetryGuidance,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RefreshTopic {
    #[serde(rename = "wallet")]
    Wallet,
    #[serde(rename = "balances")]
    Balances,
    #[serde(rename = "operations")]
    Operations,
    #[serde(rename = "network")]
    Network,
    #[serde(rename = "sync")]
    Sync,
    #[serde(rename = "resources")]
    Resources,
    #[serde(rename = "contacts")]
    Contacts,
    #[serde(rename = "settings")]
    Settings,
    #[serde(rename = "capabilities")]
    Capabilities,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Refresh {
    pub kind: RefreshKind,
    pub version: Version,
    pub topic: RefreshTopic,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Channel {
    pub kind: ProgressKind,
    pub version: Version,
    pub progress: Progress,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Failure {
    pub kind: FailureKind,
    pub version: Version,
    pub command: Command,
    pub request_id: String,
    pub error: SafeError,
}

// Command-specific argument and result payloads

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EmptyArgs {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum HealthStatus {
    #[serde(rename = "ready")]
    Ready,
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppHealthResult {
    pub status: HealthStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageArgs {
    pub page: Page,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChainIdArgs {
    pub chain_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListAssetsArgs {
    pub chain_id: String,
    pub page: Page,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateWalletArgs {
    pub setup: Sample,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScanOrigin {
    pub chain_id: String,
    pub height: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportWalletArgs {
    pub import_choice: Sample,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub scan_origin: Option<ScanOrigin>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WalletIdArgs {
    pub wallet_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnlockWalletArgs {
    pub wallet_id: String,
    pub unlock_interaction: SampleInteraction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScopeArgs {
    pub scope: Scope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetPublicBalancesArgs {
    pub scope: Scope,
    pub account_id: String,
    pub spender: PublicAddress,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResourceArgs {
    pub resource_ref: Resource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EstimateOperationArgs {
    pub intent: Intent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateOperationArgs {
    pub intent: Intent,
    pub confirmed_quote: Quote,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApproveOperationTokenArgs {
    pub operation_id: String,
    pub approval_consent: Approval,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OperationIdArgs {
    pub operation_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthorizeOperationArgs {
    pub operation_id: String,
    pub authorization_interaction: SampleInteraction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum ListOperationsFilters {
    #[serde(rename = "browse", rename_all = "camelCase")]
    Browse {
        #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
        state: Option<OpState>,
    },
    #[serde(rename = "creationKey", rename_all = "camelCase")]
    CreationKey { key: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListOperationsArgs {
    pub scope: Scope,
    pub filters: ListOperationsFilters,
    pub page: Page,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum ListOperationsResult {
    #[serde(rename = "page", rename_all = "camelCase")]
    Page { page: PageResult<Operation> },
    #[serde(rename = "found", rename_all = "camelCase")]
    Found { operation: Operation },
    #[serde(rename = "unresolved")]
    Unresolved {},
    #[serde(rename = "notAccepted")]
    NotAccepted {},
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListTransactionsArgs {
    pub scope: Scope,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "reject_null")]
    pub operation_id: Option<String>,
    pub page: Page,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransactionIdArgs {
    pub transaction_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WalletContext {
    pub wallet_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteContactContext {
    pub wallet_id: String,
    pub expected_revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListContactsArgs {
    pub context: WalletContext,
    pub page: Page,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewContact {
    pub label: String,
    pub destinations: Vec<Destination>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateContactArgs {
    pub context: WalletContext,
    pub contact: NewContact,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContactChanges {
    pub label: String,
    pub destinations: Vec<Destination>,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateContactArgs {
    pub context: WalletContext,
    pub contact_id: String,
    pub changes: ContactChanges,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteContactArgs {
    pub context: DeleteContactContext,
    pub contact_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteContactResult {
    pub contact_id: String,
    pub deleted: TrueOnly,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetSettingsArgs {
    pub context: WalletContext,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateSettingsArgs {
    pub context: WalletContext,
    pub changes: Settings,
}

// Closed Request and Success envelopes

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadRequestEnvelope<T> {
    pub kind: RequestKind,
    pub version: Version,
    pub request_id: String,
    pub args: T,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WriteRequestEnvelope<T> {
    pub kind: RequestKind,
    pub version: Version,
    pub request_id: String,
    pub idempotency_key: String,
    pub args: T,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SuccessEnvelope<T> {
    pub kind: SuccessKind,
    pub version: Version,
    pub request_id: String,
    pub result: T,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "command")]
pub enum Request {
    #[serde(rename = "get_app_health")]
    GetAppHealth(ReadRequestEnvelope<EmptyArgs>),
    #[serde(rename = "get_capabilities")]
    GetCapabilities(ReadRequestEnvelope<EmptyArgs>),
    #[serde(rename = "list_networks")]
    ListNetworks(ReadRequestEnvelope<PageArgs>),
    #[serde(rename = "get_network_status")]
    GetNetworkStatus(ReadRequestEnvelope<ChainIdArgs>),
    #[serde(rename = "list_assets")]
    ListAssets(ReadRequestEnvelope<ListAssetsArgs>),
    #[serde(rename = "list_wallets")]
    ListWallets(ReadRequestEnvelope<PageArgs>),
    #[serde(rename = "create_wallet")]
    CreateWallet(WriteRequestEnvelope<CreateWalletArgs>),
    #[serde(rename = "import_wallet")]
    ImportWallet(WriteRequestEnvelope<ImportWalletArgs>),
    #[serde(rename = "get_wallet")]
    GetWallet(ReadRequestEnvelope<WalletIdArgs>),
    #[serde(rename = "unlock_wallet")]
    UnlockWallet(WriteRequestEnvelope<UnlockWalletArgs>),
    #[serde(rename = "lock_wallet")]
    LockWallet(WriteRequestEnvelope<WalletIdArgs>),
    #[serde(rename = "get_public_account")]
    GetPublicAccount(ReadRequestEnvelope<ScopeArgs>),
    #[serde(rename = "get_public_balances")]
    GetPublicBalances(ReadRequestEnvelope<GetPublicBalancesArgs>),
    #[serde(rename = "get_private_balances")]
    GetPrivateBalances(ReadRequestEnvelope<ScopeArgs>),
    #[serde(rename = "start_sync")]
    StartSync(WriteRequestEnvelope<ScopeArgs>),
    #[serde(rename = "get_sync_status")]
    GetSyncStatus(ReadRequestEnvelope<ScopeArgs>),
    #[serde(rename = "get_artifact_status")]
    GetArtifactStatus(ReadRequestEnvelope<ResourceArgs>),
    #[serde(rename = "ensure_artifacts")]
    EnsureArtifacts(WriteRequestEnvelope<ResourceArgs>),
    #[serde(rename = "estimate_operation")]
    EstimateOperation(ReadRequestEnvelope<EstimateOperationArgs>),
    #[serde(rename = "create_operation")]
    CreateOperation(WriteRequestEnvelope<CreateOperationArgs>),
    #[serde(rename = "approve_operation_token")]
    ApproveOperationToken(WriteRequestEnvelope<ApproveOperationTokenArgs>),
    #[serde(rename = "start_proving")]
    StartProving(WriteRequestEnvelope<OperationIdArgs>),
    #[serde(rename = "authorize_operation")]
    AuthorizeOperation(WriteRequestEnvelope<AuthorizeOperationArgs>),
    #[serde(rename = "submit_operation")]
    SubmitOperation(WriteRequestEnvelope<OperationIdArgs>),
    #[serde(rename = "cancel_operation")]
    CancelOperation(WriteRequestEnvelope<OperationIdArgs>),
    #[serde(rename = "list_operations")]
    ListOperations(ReadRequestEnvelope<ListOperationsArgs>),
    #[serde(rename = "get_operation")]
    GetOperation(ReadRequestEnvelope<OperationIdArgs>),
    #[serde(rename = "list_transactions")]
    ListTransactions(ReadRequestEnvelope<ListTransactionsArgs>),
    #[serde(rename = "get_transaction")]
    GetTransaction(ReadRequestEnvelope<TransactionIdArgs>),
    #[serde(rename = "list_contacts")]
    ListContacts(ReadRequestEnvelope<ListContactsArgs>),
    #[serde(rename = "create_contact")]
    CreateContact(WriteRequestEnvelope<CreateContactArgs>),
    #[serde(rename = "update_contact")]
    UpdateContact(WriteRequestEnvelope<UpdateContactArgs>),
    #[serde(rename = "delete_contact")]
    DeleteContact(WriteRequestEnvelope<DeleteContactArgs>),
    #[serde(rename = "get_settings")]
    GetSettings(ReadRequestEnvelope<GetSettingsArgs>),
    #[serde(rename = "update_settings")]
    UpdateSettings(WriteRequestEnvelope<UpdateSettingsArgs>),
}

impl Request {
    pub fn command(&self) -> Command {
        match self {
            Request::GetAppHealth(_) => Command::GetAppHealth,
            Request::GetCapabilities(_) => Command::GetCapabilities,
            Request::ListNetworks(_) => Command::ListNetworks,
            Request::GetNetworkStatus(_) => Command::GetNetworkStatus,
            Request::ListAssets(_) => Command::ListAssets,
            Request::ListWallets(_) => Command::ListWallets,
            Request::CreateWallet(_) => Command::CreateWallet,
            Request::ImportWallet(_) => Command::ImportWallet,
            Request::GetWallet(_) => Command::GetWallet,
            Request::UnlockWallet(_) => Command::UnlockWallet,
            Request::LockWallet(_) => Command::LockWallet,
            Request::GetPublicAccount(_) => Command::GetPublicAccount,
            Request::GetPublicBalances(_) => Command::GetPublicBalances,
            Request::GetPrivateBalances(_) => Command::GetPrivateBalances,
            Request::StartSync(_) => Command::StartSync,
            Request::GetSyncStatus(_) => Command::GetSyncStatus,
            Request::GetArtifactStatus(_) => Command::GetArtifactStatus,
            Request::EnsureArtifacts(_) => Command::EnsureArtifacts,
            Request::EstimateOperation(_) => Command::EstimateOperation,
            Request::CreateOperation(_) => Command::CreateOperation,
            Request::ApproveOperationToken(_) => Command::ApproveOperationToken,
            Request::StartProving(_) => Command::StartProving,
            Request::AuthorizeOperation(_) => Command::AuthorizeOperation,
            Request::SubmitOperation(_) => Command::SubmitOperation,
            Request::CancelOperation(_) => Command::CancelOperation,
            Request::ListOperations(_) => Command::ListOperations,
            Request::GetOperation(_) => Command::GetOperation,
            Request::ListTransactions(_) => Command::ListTransactions,
            Request::GetTransaction(_) => Command::GetTransaction,
            Request::ListContacts(_) => Command::ListContacts,
            Request::CreateContact(_) => Command::CreateContact,
            Request::UpdateContact(_) => Command::UpdateContact,
            Request::DeleteContact(_) => Command::DeleteContact,
            Request::GetSettings(_) => Command::GetSettings,
            Request::UpdateSettings(_) => Command::UpdateSettings,
        }
    }

    pub fn request_id(&self) -> &str {
        match self {
            Request::GetAppHealth(env) => &env.request_id,
            Request::GetCapabilities(env) => &env.request_id,
            Request::ListNetworks(env) => &env.request_id,
            Request::GetNetworkStatus(env) => &env.request_id,
            Request::ListAssets(env) => &env.request_id,
            Request::ListWallets(env) => &env.request_id,
            Request::CreateWallet(env) => &env.request_id,
            Request::ImportWallet(env) => &env.request_id,
            Request::GetWallet(env) => &env.request_id,
            Request::UnlockWallet(env) => &env.request_id,
            Request::LockWallet(env) => &env.request_id,
            Request::GetPublicAccount(env) => &env.request_id,
            Request::GetPublicBalances(env) => &env.request_id,
            Request::GetPrivateBalances(env) => &env.request_id,
            Request::StartSync(env) => &env.request_id,
            Request::GetSyncStatus(env) => &env.request_id,
            Request::GetArtifactStatus(env) => &env.request_id,
            Request::EnsureArtifacts(env) => &env.request_id,
            Request::EstimateOperation(env) => &env.request_id,
            Request::CreateOperation(env) => &env.request_id,
            Request::ApproveOperationToken(env) => &env.request_id,
            Request::StartProving(env) => &env.request_id,
            Request::AuthorizeOperation(env) => &env.request_id,
            Request::SubmitOperation(env) => &env.request_id,
            Request::CancelOperation(env) => &env.request_id,
            Request::ListOperations(env) => &env.request_id,
            Request::GetOperation(env) => &env.request_id,
            Request::ListTransactions(env) => &env.request_id,
            Request::GetTransaction(env) => &env.request_id,
            Request::ListContacts(env) => &env.request_id,
            Request::CreateContact(env) => &env.request_id,
            Request::UpdateContact(env) => &env.request_id,
            Request::DeleteContact(env) => &env.request_id,
            Request::GetSettings(env) => &env.request_id,
            Request::UpdateSettings(env) => &env.request_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "command")]
pub enum Success {
    #[serde(rename = "get_app_health")]
    GetAppHealth(SuccessEnvelope<AppHealthResult>),
    #[serde(rename = "get_capabilities")]
    GetCapabilities(SuccessEnvelope<Capabilities>),
    #[serde(rename = "list_networks")]
    ListNetworks(SuccessEnvelope<PageResult<Network>>),
    #[serde(rename = "get_network_status")]
    GetNetworkStatus(SuccessEnvelope<NetworkStatus>),
    #[serde(rename = "list_assets")]
    ListAssets(SuccessEnvelope<PageResult<Asset>>),
    #[serde(rename = "list_wallets")]
    ListWallets(SuccessEnvelope<PageResult<WalletSummary>>),
    #[serde(rename = "create_wallet")]
    CreateWallet(SuccessEnvelope<Onboarded>),
    #[serde(rename = "import_wallet")]
    ImportWallet(SuccessEnvelope<Onboarded>),
    #[serde(rename = "get_wallet")]
    GetWallet(SuccessEnvelope<Wallet>),
    #[serde(rename = "unlock_wallet")]
    UnlockWallet(SuccessEnvelope<Wallet>),
    #[serde(rename = "lock_wallet")]
    LockWallet(SuccessEnvelope<LockedWallet>),
    #[serde(rename = "get_public_account")]
    GetPublicAccount(SuccessEnvelope<Account>),
    #[serde(rename = "get_public_balances")]
    GetPublicBalances(SuccessEnvelope<PublicBalances>),
    #[serde(rename = "get_private_balances")]
    GetPrivateBalances(SuccessEnvelope<PrivateBalances>),
    #[serde(rename = "start_sync")]
    StartSync(SuccessEnvelope<SyncStatus>),
    #[serde(rename = "get_sync_status")]
    GetSyncStatus(SuccessEnvelope<SyncStatus>),
    #[serde(rename = "get_artifact_status")]
    GetArtifactStatus(SuccessEnvelope<Artifact>),
    #[serde(rename = "ensure_artifacts")]
    EnsureArtifacts(SuccessEnvelope<Artifact>),
    #[serde(rename = "estimate_operation")]
    EstimateOperation(SuccessEnvelope<Quote>),
    #[serde(rename = "create_operation")]
    CreateOperation(SuccessEnvelope<Operation>),
    #[serde(rename = "approve_operation_token")]
    ApproveOperationToken(SuccessEnvelope<Operation>),
    #[serde(rename = "start_proving")]
    StartProving(SuccessEnvelope<Operation>),
    #[serde(rename = "authorize_operation")]
    AuthorizeOperation(SuccessEnvelope<Operation>),
    #[serde(rename = "submit_operation")]
    SubmitOperation(SuccessEnvelope<Operation>),
    #[serde(rename = "cancel_operation")]
    CancelOperation(SuccessEnvelope<Operation>),
    #[serde(rename = "list_operations")]
    ListOperations(SuccessEnvelope<ListOperationsResult>),
    #[serde(rename = "get_operation")]
    GetOperation(SuccessEnvelope<Operation>),
    #[serde(rename = "list_transactions")]
    ListTransactions(SuccessEnvelope<PageResult<Transaction>>),
    #[serde(rename = "get_transaction")]
    GetTransaction(SuccessEnvelope<Transaction>),
    #[serde(rename = "list_contacts")]
    ListContacts(SuccessEnvelope<PageResult<Contact>>),
    #[serde(rename = "create_contact")]
    CreateContact(SuccessEnvelope<Contact>),
    #[serde(rename = "update_contact")]
    UpdateContact(SuccessEnvelope<Contact>),
    #[serde(rename = "delete_contact")]
    DeleteContact(SuccessEnvelope<DeleteContactResult>),
    #[serde(rename = "get_settings")]
    GetSettings(SuccessEnvelope<Settings>),
    #[serde(rename = "update_settings")]
    UpdateSettings(SuccessEnvelope<Settings>),
}

impl Success {
    pub fn command(&self) -> Command {
        match self {
            Success::GetAppHealth(_) => Command::GetAppHealth,
            Success::GetCapabilities(_) => Command::GetCapabilities,
            Success::ListNetworks(_) => Command::ListNetworks,
            Success::GetNetworkStatus(_) => Command::GetNetworkStatus,
            Success::ListAssets(_) => Command::ListAssets,
            Success::ListWallets(_) => Command::ListWallets,
            Success::CreateWallet(_) => Command::CreateWallet,
            Success::ImportWallet(_) => Command::ImportWallet,
            Success::GetWallet(_) => Command::GetWallet,
            Success::UnlockWallet(_) => Command::UnlockWallet,
            Success::LockWallet(_) => Command::LockWallet,
            Success::GetPublicAccount(_) => Command::GetPublicAccount,
            Success::GetPublicBalances(_) => Command::GetPublicBalances,
            Success::GetPrivateBalances(_) => Command::GetPrivateBalances,
            Success::StartSync(_) => Command::StartSync,
            Success::GetSyncStatus(_) => Command::GetSyncStatus,
            Success::GetArtifactStatus(_) => Command::GetArtifactStatus,
            Success::EnsureArtifacts(_) => Command::EnsureArtifacts,
            Success::EstimateOperation(_) => Command::EstimateOperation,
            Success::CreateOperation(_) => Command::CreateOperation,
            Success::ApproveOperationToken(_) => Command::ApproveOperationToken,
            Success::StartProving(_) => Command::StartProving,
            Success::AuthorizeOperation(_) => Command::AuthorizeOperation,
            Success::SubmitOperation(_) => Command::SubmitOperation,
            Success::CancelOperation(_) => Command::CancelOperation,
            Success::ListOperations(_) => Command::ListOperations,
            Success::GetOperation(_) => Command::GetOperation,
            Success::ListTransactions(_) => Command::ListTransactions,
            Success::GetTransaction(_) => Command::GetTransaction,
            Success::ListContacts(_) => Command::ListContacts,
            Success::CreateContact(_) => Command::CreateContact,
            Success::UpdateContact(_) => Command::UpdateContact,
            Success::DeleteContact(_) => Command::DeleteContact,
            Success::GetSettings(_) => Command::GetSettings,
            Success::UpdateSettings(_) => Command::UpdateSettings,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CommandReply {
    Success(Success),
    Failure(Failure),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum WalletMessage {
    Request(Request),
    Success(Success),
    Failure(Failure),
    Channel(Channel),
    Refresh(Refresh),
}
