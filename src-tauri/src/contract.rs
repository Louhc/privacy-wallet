//! Closed serde mappings for Privacy Wallet IPC 0.3.0.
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
    #[serde(rename = "0.3.0")]
    V0_3_0,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProtectedKind {
    #[serde(rename = "protected")]
    Protected,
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
    #[serde(rename = "select_public_account")]
    SelectPublicAccount,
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
    #[serde(rename = "prepare_shield")]
    PrepareShield,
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
    #[serde(rename = "list_pending_requests")]
    ListPendingRequests,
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
    pub const ALL: [Command; 38] = [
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
        Command::SelectPublicAccount,
        Command::GetPublicBalances,
        Command::GetPrivateBalances,
        Command::StartSync,
        Command::GetSyncStatus,
        Command::GetArtifactStatus,
        Command::EnsureArtifacts,
        Command::PrepareShield,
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
        Command::ListPendingRequests,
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub cursor: Option<String>,
    pub limit: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageResult<T> {
    pub items: Vec<T>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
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
pub struct GasAsset {
    pub chain_id: String,
    pub asset_id: String,
    pub symbol: String,
    pub decimals: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkLimits {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub max_inputs: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub min_shield_units: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub max_shield_units: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub max_payment_units: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SenderVisibility {
    #[serde(rename = "hidden")]
    Hidden,
    #[serde(rename = "disclosed")]
    Disclosed,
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
    pub deployment_id: String,
    pub protocol_version: String,
    pub gas_asset: GasAsset,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub height: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub shield_spender: Option<PublicAddress>,
    pub proof_resources: Vec<ProofRequirement>,
    pub methods: Vec<Method>,
    pub fee_assets: Vec<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub sender_visibility: Option<Vec<SenderVisibility>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub limits: Option<NetworkLimits>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum NetworkStatus {
    Unavailable(UnavailableNetworkStatus),
    Available(Box<AvailableNetworkStatus>),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Asset {
    pub chain_id: String,
    pub asset_id: String,
    pub contract: PublicAddress,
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
#[serde(tag = "applicability", deny_unknown_fields)]
pub enum PrivateAddress {
    #[serde(rename = "universal", rename_all = "camelCase")]
    Universal { kind: PrivateKind, value: String },
    #[serde(rename = "restricted", rename_all = "camelCase")]
    Restricted {
        kind: PrivateKind,
        chain_id: String,
        value: String,
    },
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
    #[serde(rename = "receive")]
    Receive,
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
    #[serde(rename = "selectAccount")]
    SelectAccount,
    #[serde(rename = "prepareShield")]
    PrepareShield,
    #[serde(rename = "contacts")]
    Contacts,
    #[serde(rename = "settings")]
    Settings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ServiceProfile {
    #[serde(rename = "railgun")]
    Railgun,
    #[serde(rename = "sample")]
    Sample,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuthorityMode {
    #[serde(rename = "simulated")]
    Simulated,
    #[serde(rename = "protected")]
    Protected,
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capabilities {
    pub contract_version: Version,
    pub profile: ServiceProfile,
    pub networks: Vec<String>,
    pub actions: Vec<Action>,
    pub methods: Vec<Method>,
    pub interactions: AuthorityMode,
    pub public_signing: AuthorityMode,
    pub private_spending: AuthorityMode,
    pub user_preparation: bool,
    pub shield_preparation: bool,
    pub create_sample: bool,
    pub import_sample: bool,
    pub create_protected: bool,
    pub restore_protected: bool,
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
    pub kind: SampleInteraction,
    pub sample_id: SampleId,
    pub wallet_type: WalletType,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FullWalletType {
    #[serde(rename = "full")]
    Full,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CreateWalletPurpose {
    #[serde(rename = "createWallet")]
    CreateWallet,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RestoreWalletPurpose {
    #[serde(rename = "restoreWallet")]
    RestoreWallet,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum UnlockWalletPurpose {
    #[serde(rename = "unlockWallet")]
    UnlockWallet,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SelectAccountPurpose {
    #[serde(rename = "selectAccount")]
    SelectAccount,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShieldPreparationPurpose {
    #[serde(rename = "shieldPreparation")]
    ShieldPreparation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OperationAuthPurpose {
    #[serde(rename = "privateSpend")]
    PrivateSpend,
    #[serde(rename = "publicSign")]
    PublicSign,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProtectedWalletSetup {
    pub kind: ProtectedKind,
    pub purpose: CreateWalletPurpose,
    pub wallet_type: FullWalletType,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub interaction_ref: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum WalletSetup {
    Sample(Sample),
    Protected(ProtectedWalletSetup),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProtectedImportChoice {
    pub kind: ProtectedKind,
    pub purpose: RestoreWalletPurpose,
    pub wallet_type: WalletType,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub interaction_ref: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ImportChoice {
    Sample(Sample),
    Protected(ProtectedImportChoice),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum UnlockInteraction {
    #[serde(rename = "sample")]
    Sample {},
    #[serde(rename = "protected", rename_all = "camelCase")]
    Protected {
        purpose: UnlockWalletPurpose,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        interaction_ref: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum AccountSelectionInteraction {
    #[serde(rename = "sample", rename_all = "camelCase")]
    Sample { account_id: String },
    #[serde(rename = "protected", rename_all = "camelCase")]
    Protected {
        purpose: SelectAccountPurpose,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        interaction_ref: Option<String>,
    },
    #[serde(rename = "disconnect")]
    Disconnect {},
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum ShieldPrepInteraction {
    #[serde(rename = "sample", rename_all = "camelCase")]
    Sample { purpose: ShieldPreparationPurpose },
    #[serde(rename = "protected", rename_all = "camelCase")]
    Protected {
        purpose: ShieldPreparationPurpose,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        interaction_ref: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum AuthorizationInteraction {
    #[serde(rename = "sample", rename_all = "camelCase")]
    Sample { purpose: OperationAuthPurpose },
    #[serde(rename = "protected", rename_all = "camelCase")]
    Protected {
        purpose: OperationAuthPurpose,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        interaction_ref: Option<String>,
    },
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OnboardedPurpose {
    #[serde(rename = "createWallet")]
    CreateWallet,
    #[serde(rename = "restoreWallet")]
    RestoreWallet,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", deny_unknown_fields)]
pub enum Onboarded {
    #[serde(rename = "completed", rename_all = "camelCase")]
    Completed {
        wallet_id: String,
        next: OnboardedNext,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        interaction_ref: Option<String>,
    },
    #[serde(rename = "pending", rename_all = "camelCase")]
    Pending {
        purpose: OnboardedPurpose,
        interaction_ref: String,
    },
    #[serde(rename = "interrupted", rename_all = "camelCase")]
    Interrupted {
        purpose: OnboardedPurpose,
        interaction_ref: String,
    },
    #[serde(rename = "declined", rename_all = "camelCase")]
    Declined {
        purpose: OnboardedPurpose,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        interaction_ref: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShieldPreparationState {
    #[serde(rename = "notRequired")]
    NotRequired,
    #[serde(rename = "required")]
    Required,
    #[serde(rename = "ready")]
    Ready,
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
        shield_preparation: ShieldPreparationState,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TokenBalanceWithoutSpender {
    pub balance: AssetValue,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TokenBalance {
    pub balance: AssetValue,
    pub allowance: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicBalancesWithoutSpender {
    pub scope: Scope,
    pub account_id: String,
    pub gas: AssetValue,
    pub tokens: Vec<TokenBalanceWithoutSpender>,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicBalancesWithSpender {
    pub scope: Scope,
    pub account_id: String,
    pub spender: PublicAddress,
    pub gas: AssetValue,
    pub tokens: Vec<TokenBalance>,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PublicBalances {
    WithoutSpender(PublicBalancesWithoutSpender),
    WithSpender(PublicBalancesWithSpender),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EligibilityStatus {
    #[serde(rename = "ready")]
    Ready,
    #[serde(rename = "checking")]
    Checking,
    #[serde(rename = "degraded")]
    Degraded,
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EligibilityReason {
    #[serde(rename = "shieldPending")]
    ShieldPending,
    #[serde(rename = "shieldBlocked")]
    ShieldBlocked,
    #[serde(rename = "proofSubmitted")]
    ProofSubmitted,
    #[serde(rename = "missingInternalProof")]
    MissingInternalProof,
    #[serde(rename = "missingExternalProof")]
    MissingExternalProof,
    #[serde(rename = "unknown")]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum UnavailableRetryReason {
    #[serde(rename = "notNeeded")]
    NotNeeded,
    #[serde(rename = "inProgress")]
    InProgress,
    #[serde(rename = "networkUnavailable")]
    NetworkUnavailable,
    #[serde(rename = "permissionDenied")]
    PermissionDenied,
    #[serde(rename = "policyBlocked")]
    PolicyBlocked,
    #[serde(rename = "awaitingExternal")]
    AwaitingExternal,
    #[serde(rename = "serviceUnavailable")]
    ServiceUnavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SyncAction {
    #[serde(rename = "scan")]
    Scan,
    #[serde(rename = "refreshEligibility")]
    RefreshEligibility,
    #[serde(rename = "retryProofs")]
    RetryProofs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EligibilityBucket {
    #[serde(rename = "incoming")]
    Incoming,
    #[serde(rename = "pendingDeposit")]
    PendingDeposit,
    #[serde(rename = "ineligible")]
    Ineligible,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EligibilityEntry {
    pub reason: EligibilityReason,
    pub units: String,
    pub bucket: EligibilityBucket,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub recovery_action: Option<SyncAction>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub unavailable_reason: Option<UnavailableRetryReason>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateAssetBalance {
    pub asset_id: String,
    pub spendable: String,
    pub incoming: String,
    pub pending_deposit: String,
    pub reserved: String,
    pub ineligible: String,
    pub eligibility: Vec<EligibilityEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateBalances {
    pub scope: Scope,
    pub eligibility_status: EligibilityStatus,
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
    pub eligibility_stage: EligibilityStatus,
    pub supported_actions: Vec<SyncAction>,
    pub updated_at: String,
    pub can_retry: bool,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub unavailable_reason: Option<UnavailableRetryReason>,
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub unavailable_reason: Option<UnavailableRetryReason>,
    pub revision: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AmountMode {
    #[serde(rename = "fundingTotal")]
    FundingTotal,
    #[serde(rename = "recipientNet")]
    RecipientNet,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum Intent {
    #[serde(rename = "shield", rename_all = "camelCase")]
    Shield {
        scope: Scope,
        asset_id: String,
        units: String,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        amount_mode: Option<AmountMode>,
        account_id: String,
        destination: PrivateAddress,
        spender: PublicAddress,
    },
    #[serde(rename = "transfer", rename_all = "camelCase")]
    Transfer {
        scope: Scope,
        asset_id: String,
        units: String,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        amount_mode: Option<AmountMode>,
        destination: PrivateAddress,
        method: Method,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        fee_asset_id: Option<String>,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        account_id: Option<String>,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        sender_visibility: Option<SenderVisibility>,
    },
    #[serde(rename = "unshield", rename_all = "camelCase")]
    Unshield {
        scope: Scope,
        asset_id: String,
        units: String,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        amount_mode: Option<AmountMode>,
        destination: PublicAddress,
        method: Method,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        fee_asset_id: Option<String>,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        account_id: Option<String>,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FeeTreatment {
    #[serde(rename = "included")]
    Included,
    #[serde(rename = "additional")]
    Additional,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum FundingSource {
    #[serde(rename = "privateBalance")]
    PrivateBalance {},
    #[serde(rename = "publicAccount", rename_all = "camelCase")]
    PublicAccount { account_id: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BroadcasterTerms {
    pub broadcaster_id: String,
    pub fee_recipient: Destination,
    pub fee_asset_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GasTerms {
    pub account_id: String,
    pub estimated_gas: AssetValue,
    pub max_gas_ceiling: AssetValue,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub approval_estimated_gas: Option<AssetValue>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub approval_max_gas_ceiling: Option<AssetValue>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceDebit {
    pub source: FundingSource,
    pub value: AssetValue,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub max_value: Option<AssetValue>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuoteFee {
    pub category: FeeCategory,
    pub value: AssetValue,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub max_value: Option<AssetValue>,
    pub payer: FundingSource,
    pub treatment: FeeTreatment,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub recipient: Option<Destination>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Beneficiary {
    #[serde(rename = "self")]
    SelfBeneficiary,
    #[serde(rename = "external")]
    External,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Quote {
    pub quote_id: String,
    pub deployment_id: String,
    pub intent: Intent,
    pub amount_mode: AmountMode,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub beneficiary: Option<Beneficiary>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub sender_visibility: Option<SenderVisibility>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub broadcaster: Option<BroadcasterTerms>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub gas_terms: Option<GasTerms>,
    pub expires_at: String,
    pub fees: Vec<QuoteFee>,
    pub debits: Vec<SourceDebit>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub expected_change: Option<Vec<AssetValue>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub estimated_holds: Option<Vec<AssetValue>>,
    pub net: AssetValue,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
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
    #[serde(rename = "receive")]
    Receive,
    #[serde(rename = "change")]
    Change,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransactionSource {
    #[serde(rename = "local")]
    Local,
    #[serde(rename = "scanned")]
    Scanned,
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub operation_id: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub attribution_id: Option<String>,
    pub scope: Scope,
    pub role: TransactionRole,
    pub source: TransactionSource,
    pub value: AssetValue,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub fee: Option<AssetValue>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub change: Option<AssetValue>,
    pub state: TransactionState,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub hash: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub confirmations: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub replacement_id: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub updated_at: Option<String>,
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
    #[serde(rename = "notRequired")]
    NotRequired,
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
    #[serde(rename = "interrupted")]
    Interrupted,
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub percent: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OperationAuthorization {
    pub private_spend: AuthorizationState,
    pub public_sign: AuthorizationState,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub next_purpose: Option<OperationAuthPurpose>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub interaction_ref: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Operation {
    pub operation_id: String,
    pub quote: Quote,
    pub state: OpState,
    pub allowed_next: Vec<AllowedNext>,
    pub authorization: OperationAuthorization,
    pub reserved: Vec<AssetValue>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub expected_change: Option<Vec<AssetValue>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub proof_count: Option<String>,
    pub transaction_ids: Vec<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub progress: Option<Progress>,
    pub updated_at: String,
    pub revision: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShieldPreparationStatus {
    #[serde(rename = "ready")]
    Ready,
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "declined")]
    Declined,
    #[serde(rename = "interrupted")]
    Interrupted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShieldPreparation {
    pub scope: Scope,
    pub account_id: String,
    pub purpose: ShieldPreparationPurpose,
    pub status: ShieldPreparationStatus,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub interaction_ref: Option<String>,
    pub revision: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PendingCommand {
    #[serde(rename = "create_wallet")]
    CreateWallet,
    #[serde(rename = "import_wallet")]
    ImportWallet,
    #[serde(rename = "unlock_wallet")]
    UnlockWallet,
    #[serde(rename = "lock_wallet")]
    LockWallet,
    #[serde(rename = "select_public_account")]
    SelectPublicAccount,
    #[serde(rename = "start_sync")]
    StartSync,
    #[serde(rename = "ensure_artifacts")]
    EnsureArtifacts,
    #[serde(rename = "prepare_shield")]
    PrepareShield,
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
    #[serde(rename = "create_contact")]
    CreateContact,
    #[serde(rename = "update_contact")]
    UpdateContact,
    #[serde(rename = "delete_contact")]
    DeleteContact,
    #[serde(rename = "update_settings")]
    UpdateSettings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InteractionPurpose {
    #[serde(rename = "createWallet")]
    CreateWallet,
    #[serde(rename = "restoreWallet")]
    RestoreWallet,
    #[serde(rename = "unlockWallet")]
    UnlockWallet,
    #[serde(rename = "selectAccount")]
    SelectAccount,
    #[serde(rename = "shieldPreparation")]
    ShieldPreparation,
    #[serde(rename = "privateSpend")]
    PrivateSpend,
    #[serde(rename = "publicSign")]
    PublicSign,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum PendingRequestContext {
    #[serde(rename = "onboarding", rename_all = "camelCase")]
    Onboarding {
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        recovery_ref: Option<String>,
    },
    #[serde(rename = "wallet", rename_all = "camelCase")]
    Wallet {
        wallet_id: String,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        chain_id: Option<String>,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        recovery_ref: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum BlockedScope {
    #[serde(rename = "onboarding")]
    Onboarding {},
    #[serde(rename = "wallet", rename_all = "camelCase")]
    Wallet { wallet_id: String },
    #[serde(rename = "network", rename_all = "camelCase")]
    Network {
        scope: Scope,
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        reserved: Option<Vec<AssetValue>>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum ResultReference {
    #[serde(rename = "wallet", rename_all = "camelCase")]
    Wallet { wallet_id: String },
    #[serde(rename = "account", rename_all = "camelCase")]
    Account { scope: Scope, account_id: String },
    #[serde(rename = "operation", rename_all = "camelCase")]
    Operation { scope: Scope, operation_id: String },
    #[serde(rename = "transaction", rename_all = "camelCase")]
    Transaction {
        scope: Scope,
        transaction_id: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PendingCategory {
    #[serde(rename = "interaction")]
    Interaction,
    #[serde(rename = "write")]
    Write,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PendingState {
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "unresolved")]
    Unresolved,
    #[serde(rename = "interrupted")]
    Interrupted,
    #[serde(rename = "resolved")]
    Resolved,
    #[serde(rename = "notAccepted")]
    NotAccepted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PendingNextAction {
    #[serde(rename = "wait")]
    Wait,
    #[serde(rename = "reconcile")]
    Reconcile,
    #[serde(rename = "readOperation")]
    ReadOperation,
    #[serde(rename = "readWallet")]
    ReadWallet,
    #[serde(rename = "cancelOrRetry")]
    CancelOrRetry,
    #[serde(rename = "newReview")]
    NewReview,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PendingRequest {
    pub recovery_ref: String,
    pub category: PendingCategory,
    pub command: PendingCommand,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub purpose: Option<InteractionPurpose>,
    pub state: PendingState,
    pub blocked_scope: BlockedScope,
    pub next_action: PendingNextAction,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub result_ref: Option<ResultReference>,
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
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
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "stale")]
    Stale,
    #[serde(rename = "blocked")]
    Blocked,
    #[serde(rename = "interrupted")]
    Interrupted,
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
    pub setup: WalletSetup,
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
    pub import_choice: ImportChoice,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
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
    pub unlock_interaction: UnlockInteraction,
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub spender: Option<PublicAddress>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SelectPublicAccountArgs {
    pub scope: Scope,
    pub interaction: AccountSelectionInteraction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartSyncArgs {
    pub scope: Scope,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
    pub action: Option<SyncAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrepareShieldArgs {
    pub scope: Scope,
    pub account_id: String,
    pub interaction: ShieldPrepInteraction,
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
    pub authorization_interaction: AuthorizationInteraction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum ListOperationsFilters {
    #[serde(rename = "browse", rename_all = "camelCase")]
    Browse {
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "reject_null"
        )]
        state: Option<OpState>,
    },
    #[serde(rename = "creationKey", rename_all = "camelCase")]
    CreationKey { key: String },
    #[serde(rename = "recoveryRef", rename_all = "camelCase")]
    RecoveryRef { recovery_ref: String },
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
    Found { operation: Box<Operation> },
    #[serde(rename = "unresolved")]
    Unresolved {},
    #[serde(rename = "notAccepted")]
    NotAccepted {},
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListTransactionsArgs {
    pub scope: Scope,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "reject_null"
    )]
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
pub struct ListPendingRequestsArgs {
    pub context: PendingRequestContext,
    pub page: Page,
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
    #[serde(rename = "select_public_account")]
    SelectPublicAccount(WriteRequestEnvelope<SelectPublicAccountArgs>),
    #[serde(rename = "get_public_balances")]
    GetPublicBalances(ReadRequestEnvelope<GetPublicBalancesArgs>),
    #[serde(rename = "get_private_balances")]
    GetPrivateBalances(ReadRequestEnvelope<ScopeArgs>),
    #[serde(rename = "start_sync")]
    StartSync(WriteRequestEnvelope<StartSyncArgs>),
    #[serde(rename = "get_sync_status")]
    GetSyncStatus(ReadRequestEnvelope<ScopeArgs>),
    #[serde(rename = "get_artifact_status")]
    GetArtifactStatus(ReadRequestEnvelope<ResourceArgs>),
    #[serde(rename = "ensure_artifacts")]
    EnsureArtifacts(WriteRequestEnvelope<ResourceArgs>),
    #[serde(rename = "prepare_shield")]
    PrepareShield(WriteRequestEnvelope<PrepareShieldArgs>),
    #[serde(rename = "estimate_operation")]
    EstimateOperation(ReadRequestEnvelope<EstimateOperationArgs>),
    #[serde(rename = "create_operation")]
    CreateOperation(Box<WriteRequestEnvelope<CreateOperationArgs>>),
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
    #[serde(rename = "list_pending_requests")]
    ListPendingRequests(ReadRequestEnvelope<ListPendingRequestsArgs>),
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
            Request::SelectPublicAccount(_) => Command::SelectPublicAccount,
            Request::GetPublicBalances(_) => Command::GetPublicBalances,
            Request::GetPrivateBalances(_) => Command::GetPrivateBalances,
            Request::StartSync(_) => Command::StartSync,
            Request::GetSyncStatus(_) => Command::GetSyncStatus,
            Request::GetArtifactStatus(_) => Command::GetArtifactStatus,
            Request::EnsureArtifacts(_) => Command::EnsureArtifacts,
            Request::PrepareShield(_) => Command::PrepareShield,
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
            Request::ListPendingRequests(_) => Command::ListPendingRequests,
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
            Request::SelectPublicAccount(env) => &env.request_id,
            Request::GetPublicBalances(env) => &env.request_id,
            Request::GetPrivateBalances(env) => &env.request_id,
            Request::StartSync(env) => &env.request_id,
            Request::GetSyncStatus(env) => &env.request_id,
            Request::GetArtifactStatus(env) => &env.request_id,
            Request::EnsureArtifacts(env) => &env.request_id,
            Request::PrepareShield(env) => &env.request_id,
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
            Request::ListPendingRequests(env) => &env.request_id,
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
    #[serde(rename = "select_public_account")]
    SelectPublicAccount(SuccessEnvelope<Account>),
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
    #[serde(rename = "prepare_shield")]
    PrepareShield(SuccessEnvelope<ShieldPreparation>),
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
    #[serde(rename = "list_pending_requests")]
    ListPendingRequests(SuccessEnvelope<PageResult<PendingRequest>>),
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
            Success::SelectPublicAccount(_) => Command::SelectPublicAccount,
            Success::GetPublicBalances(_) => Command::GetPublicBalances,
            Success::GetPrivateBalances(_) => Command::GetPrivateBalances,
            Success::StartSync(_) => Command::StartSync,
            Success::GetSyncStatus(_) => Command::GetSyncStatus,
            Success::GetArtifactStatus(_) => Command::GetArtifactStatus,
            Success::EnsureArtifacts(_) => Command::EnsureArtifacts,
            Success::PrepareShield(_) => Command::PrepareShield,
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
            Success::ListPendingRequests(_) => Command::ListPendingRequests,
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
    Success(Box<Success>),
    Failure(Failure),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum WalletMessage {
    Request(Box<Request>),
    Success(Box<Success>),
    Failure(Failure),
    Channel(Channel),
    Refresh(Refresh),
}
