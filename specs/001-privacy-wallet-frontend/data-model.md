# Privacy Wallet data model

[Contract](contracts/ipc-schema.json) · [Message semantics](contracts/README.md) · [User scenarios](spec.md)

This document defines relationships and invariants for IPC `0.3.0`. Field names and
serialized shapes come from the single authoritative schema. The simulated service
owns its records in memory. The UI keeps only the current session's view. Native
ownership belongs to Rust Core.

## Field references

The schema defines serialized types, required fields and union branches. The
paths below link implementation tasks to their invariants. `[]` selects an array
element. Session, WriteReceipt and Reservation are internal records only.
Use the [discovery rules](contracts/README.md#discovery-before-review) to obtain
network and deployment parameters. Never source them from a UI default.

| Field paths | Invariant |
| --- | --- |
| `Page.cursor`, `Page.limit` | Require limit 1–50. Omit the initial cursor and bind subsequent opaque cursors to caller, scope, filters and order. |
| `Session.generation`, `Session.selectedWallet`, `Session.chainId` | UI only. Advance generation on invalidation. Accept private replies only for the selected wallet, chain and generation. |
| `Scope.walletId`, `Scope.chainId` | Require both IDs. Check ownership for every read, write, recovery reference and replay. |
| `Progress.stage`, `Progress.sequence`, `Progress.percent` | Order sequences within one channel only. Show stage alone when percent is absent. Otherwise require an integer from 0 to 100. |
| `WriteReceipt.scope`, `WriteReceipt.idempotencyKey`, `WriteReceipt.command`, `WriteReceipt.normalizedRequest`, `WriteReceipt.outcome` | Service only. Scope includes caller and applicable wallet/network across all 18 writes. Bind key to command, normalized arguments and logical outcome atomically. Exclude delivery ID and channel. |
| `Capabilities.contractVersion`, `Capabilities.profile`, `Capabilities.interactions`, `Capabilities.publicSigning`, `Capabilities.privateSpending`, `Capabilities.shieldPreparation`, `Capabilities.createProtected`, `Capabilities.restoreProtected` | Require exact `0.3.0` match. Keep `interactions`, `publicSigning` and `privateSpending` independent (`simulated`, `protected`, `unavailable`). Reject simulated authority in desktop builds and never infer private spending from a linked public signer. |
| `WalletSummary.walletId`, `WalletSummary.locked`, `WalletSummary.revision` | Boolean lock indicator for selection only. |
| `Wallet.kind`, `Wallet.walletId`, `Wallet.walletType`, `Wallet.allowed`, `Wallet.addresses`, `Wallet.accountId`, `Wallet.revision` | Use the locked/unlocked tag. Locked returns only tag, ID and revision. The optional account link, receive addresses and permissions are available only in the unlocked branch. |
| `Sample.kind`, `Sample.sampleId`, `Sample.walletType`, `WalletSetup`, `ImportChoice`, `UnlockInteraction` | Closed `sample` versus `protected` interaction tags with explicit `purpose` and optional opaque `interactionRef`. Protected create accepts only `full`; protected restore accepts `full` or `viewOnly`. Never carry credentials or phrases. |
| `Onboarded.status`, `Onboarded.walletId`, `Onboarded.next`, `Onboarded.purpose`, `Onboarded.interactionRef` | `completed` requires `walletId` and `next`; `pending` and `interrupted` require `purpose` and `interactionRef`; `declined` carries `purpose` without fabricating a wallet. |
| `Network.chainId`, `Network.label` | Use chain identity, never a display label, to select a network. |
| `GasAsset.chainId`, `GasAsset.assetId`, `GasAsset.symbol`, `GasAsset.decimals`, `Asset.chainId`, `Asset.assetId`, `Asset.contract`, `Asset.symbol`, `Asset.decimals` | Map each ERC-20 `Asset` to its chain, token `contract` (`Public`) and precision while keeping native `GasAsset` distinct. Support equal symbols on distinct contracts. Limit the UI to 0–18 fractional digits inclusive before scaling. |
| `NetworkStatus.chainId`, `NetworkStatus.available`, `NetworkStatus.deploymentId`, `NetworkStatus.protocolVersion`, `NetworkStatus.gasAsset`, `NetworkStatus.height`, `NetworkStatus.shieldSpender`, `NetworkStatus.proofResources`, `NetworkStatus.methods`, `NetworkStatus.feeAssets`, `NetworkStatus.senderVisibility`, `NetworkStatus.limits` | Match requested chain. Unavailable returns no configuration. Available requires deployment, protocol version, native gas asset, common proof requirements, methods and fee assets. Detect changed `deploymentId` even when `chainId` and symbols match. Omitted `shieldSpender` disables only Shield and allowance paths. |
| `ProofRequirement.resourceId`, `ProofRequirement.version` | Pair each ID with the exact version. Bind to current scope to construct a Resource. An empty list means no common requirements. |
| `Account.kind`, `Account.accountId`, `Account.address`, `Account.signerAvailable`, `Account.shieldPreparation`, `AccountSelectionInteraction`, `ShieldPreparation` | Only the `linked` variant carries `accountId`, `address`, `signerAvailable` and `shieldPreparation` (`notRequired`, `required`, `ready`). `select_public_account` supports selection or `disconnect`. `prepare_shield` returns `ShieldPreparation` status only, never a Shield secret. |
| `PublicBalances.scope`, `PublicBalances.accountId`, `PublicBalances.spender`, `PublicBalances.gas`, `PublicBalances.tokens`, `PublicBalances.tokens[].balance`, `PublicBalances.tokens[].allowance`, `PublicBalances.revision` | Pair `spender` strictly with per-token `allowance`: when `spender` is omitted, return gas and token balances with no `allowance` fields; when `spender` is present, require `allowance` on every token row. |
| `Value.chainId`, `Value.assetId`, `Value.units` | Use unsigned decimal strings for units and chain. Always preserve asset identity, including for fees, debits, change and reservations. |
| `PrivateBalances.scope`, `PrivateBalances.eligibilityStatus`, `PrivateBalances.assets`, `PrivateBalances.assets[].assetId`, `PrivateBalances.assets[].spendable`, `PrivateBalances.assets[].incoming`, `PrivateBalances.assets[].pendingDeposit`, `PrivateBalances.assets[].reserved`, `PrivateBalances.assets[].ineligible`, `PrivateBalances.assets[].eligibility`, `EligibilityEntry` | One row per scoped asset across five disjoint buckets (`spendable`, `incoming`, `pendingDeposit`, `reserved`, `ineligible`). `EligibilityEntry` items (`shieldPending`, `shieldBlocked`, `proofSubmitted`, `missingInternalProof`, `missingExternalProof`, `unknown`) explain `incoming`, `pendingDeposit` or `ineligible` buckets with optional `recoveryAction` or `unavailableReason` and never add to totals. |
| `Reservation.operationId`, `Reservation.assetId`, `Reservation.units` | Service only. Reserve complete eligible inputs including fee inputs atomically while keeping note data, Merkle paths and nullifiers internal. Aggregate holds in `Operation.reserved` may exceed actual debits. |
| `Sync.scope`, `Sync.origin`, `Sync.current`, `Sync.target`, `Sync.stage`, `Sync.eligibilityStage`, `Sync.supportedActions`, `Sync.updatedAt`, `Sync.canRetry`, `Sync.unavailableReason`, `Sync.revision` | Track scan `stage` separately from PPOI `eligibilityStage`. Offer only service-declared `supportedActions` (`scan`, `refreshEligibility`, `retryProofs`) via `start_sync(scope, action?)` and report `unavailableReason` when retry is blocked. |
| `Resource.scope`, `Resource.resourceId`, `Resource.version`, `Artifact.resourceRef`, `Artifact.stage`, `Artifact.canRetry`, `Artifact.unavailableReason`, `Artifact.revision` | Require selected scope and exact verified ID/version. Respect retry permission, expose safe `unavailableReason` when blocked, and reject stale revisions. |
| `Public.kind`, `Public.chainId`, `Public.value`, `Private.kind`, `Private.applicability`, `Private.chainId`, `Private.value` | Distinguish `Public` addresses from `Private` destinations with `universal` (no `chainId`) or `restricted` (required matching `chainId`) applicability. Validate full encoding in the service. |
| `Intent.kind`, `Intent.scope`, `Intent.assetId`, `Intent.units`, `Intent.amountMode`, `Intent.destination`, `Intent.accountId`, `Intent.spender`, `Intent.method`, `Intent.feeAssetId`, `Intent.senderVisibility` | Positive base units. Shield binds payer `accountId`, `spender` and `Private` beneficiary. Transfer binds `Method`, `Private` destination and optional `feeAssetId`, `accountId` and `senderVisibility`. Unshield binds `Method`, `Public` destination and optional `feeAssetId` and `accountId`. |
| `Quote.quoteId`, `Quote.deploymentId`, `Quote.intent`, `Quote.amountMode`, `Quote.beneficiary`, `Quote.senderVisibility`, `Quote.broadcaster`, `Quote.gasTerms`, `Quote.expiresAt`, `Quote.fees`, `Quote.debits`, `Quote.expectedChange`, `Quote.estimatedHolds`, `Quote.net`, `Quote.approval`, `Quote.resources` | Bind full intent, deployment, amount convention (`fundingTotal` vs `recipientNet`), self/external beneficiary, optional sender disclosure, broadcaster/fee-recipient/fee-token terms, gas estimate vs ceiling, each fee's payer and `included`/`additional` treatment, per-source `debits`, expected change, net proceeds, conditional approval, resources and UTC expiry. |
| `Approval.accountId`, `Approval.spender`, `Approval.assetId`, `Approval.units` | Require the confirmed account, spender, asset and necessary positive units. Approval increases allowance only; its gas is never charged again at deposit. |
| `Operation.operationId`, `Operation.quote`, `Operation.revision`, `Operation.state`, `Operation.allowedNext`, `Operation.authorization`, `Operation.reserved`, `Operation.expectedChange`, `Operation.proofCount`, `Operation.progress`, `Operation.updatedAt`, `Operation.transactionIds` | Use only service transitions and allowed actions. `OperationAuthorization` tracks `privateSpend` and `publicSign` separately with optional `nextPurpose` and `interactionRef`. `reserved` reports whole-input holds separately from debits and `expectedChange`. |
| `Transaction.transactionId`, `Transaction.operationId`, `Transaction.attributionId`, `Transaction.scope`, `Transaction.role`, `Transaction.source`, `Transaction.value`, `Transaction.fee`, `Transaction.change`, `Transaction.state`, `Transaction.hash`, `Transaction.confirmations`, `Transaction.replacementId`, `Transaction.updatedAt`, `Transaction.revision` | `operationId` is optional so `scanned` `receive`, `change` and `reversed` records exist without fabricating a local operation. Deduplicate self-deposits via `attributionId` and never count `change` as income. |
| `Lookup.kind`, `Lookup.operation`, `PendingRequestContext`, `PendingRequest`, `BlockedScope`, `ResultReference` | `list_operations` matches `browse` to `page` and `creationKey`/`recoveryRef` to `Lookup`. `list_pending_requests` exposes caller-authorized `recoveryRef`, `category`, write `command`, optional `purpose`, safe `state`, `blockedScope` (including pre-ID `reserved` holds), `nextAction` and known `resultRef`. |
| `Contact.contactId`, `Contact.label`, `Contact.destinations`, `Contact.revision` | Require nonblank label, at least one unique typed destination (`Public`, `universal` `Private` or `restricted` `Private`) and current revision on edit. Enforce wallet ownership through context. |
| `Settings.network`, `Settings.autoLockSeconds`, `Settings.preferredMethod`, `Settings.revision` | Full replacement at current revision. Require supported network and positive lock interval. Omitted method clears the preference. |

## Identity, scope and visibility

| Record | Identity and relationships | Required behavior |
| --- | --- | --- |
| Network, deployment and asset | `chainId` and `deploymentId`, then ERC-20 `assetId` + `contract` or distinct `gasAsset` | Never merge equal symbols across chains or distinct token contracts. Detect changed `deploymentId` on the same chain and invalidate stale state. Reject unsupported precision before computing powers of ten. |
| Wallet | Opaque `walletId`, type, lock state, revision, allowed actions, universal/restricted private receive addresses, optional account link | A locked response contains only identity, lock tag and revision. Accept `sample` onboarding only in demo mode and `protected` interactions only when declared. A type label grants nothing. |
| Session | UI-only generation plus selected wallet and chain | Invalidate on switch, lock, disconnect or resume before accepting private reads. Reject older generations even after switching back to the same wallet. |
| Public account | Associated `accountId`, public address, `signerAvailable` and `shieldPreparation` under a scope | Explicit absence disables dependent actions. Keep public signing authority separate from private spending authority. Verify association, signer availability, preparation status and chain on every applicable write. |
| Contact | Wallet and `contactId`, label, revision and unique tagged destinations | Require a nonblank label. Match destination kind and universal or chain-restricted applicability. Copy a destination into the intent; never resolve it again through a mutable contact. |
| Settings | Wallet, revision, supported network, auto-lock interval and optional submission preference | Validate against available choices. Clear an omitted preference on full replacement. Rebind on network change and invalidate old drafts. Preserve the last confirmed value on rejection. |

Each wallet has its own contacts and settings for the demo lifetime. The service
enforces auto-lock with its own clock. On a manual lock request or lock notice,
hide private views immediately, including receive addresses, progress, drafts,
quotes, errors and cached queries. After unlocking, reload permissions, pending
requests and records without restoring old forms. Clearing references cannot
guarantee physical erasure of JavaScript memory.

## Holdings and readiness

| Record | Fields and invariants |
| --- | --- |
| Public balances | Key by scope, account and asset. Keep gas separate. Pair allowance strictly with an explicit `spender`; omitting `spender` returns gas and token balances with no allowance fields. |
| Private balances | One row per scoped asset at a revision across five disjoint buckets: `spendable`, `incoming`, `pendingDeposit`, `reserved` and `ineligible`. Preserve the original 6 + 2 + 1 + 1 = 10 example when `ineligible` is `0`. Exclude spent inputs. Per-reason `eligibility` entries explain non-spendable buckets without adding to totals. |
| Whole-input reservation | Reserve complete eligible inputs including separate fee inputs atomically before proof. Keep note identities, Merkle paths and nullifiers internal. Held value can exceed actual debits (e.g., one 10-unit input paying 3 holds 10, leaves 0 spendable and reports 7 expected change until recognized and eligible). |
| Sync and PPOI eligibility | Track scan height/stage separately from `eligibilityStage` (`ready`, `checking`, `degraded`, `unavailable`) and `supportedActions`. Ready scan height alone never establishes PPOI eligibility. |
| Proof resource | Scope, resource ID and version, stage, retry permission and optional `unavailableReason`. Only verified required versions satisfy proving prerequisites. |

## Review and execution records

- **Intent** binds kind, scope, asset, exact positive units, optional `amountMode`
  and destination. Shield binds payer `accountId`, `spender` and `Private`
  destination. Transfer and Unshield bind `Method`, destination, optional
  broadcaster `feeAssetId`, optional gas `accountId`, and optional Transfer
  `senderVisibility`.
- **Quote** binds `quoteId`, `deploymentId`, full `intent`, `amountMode`,
  `beneficiary` (`self` or `external`), optional `senderVisibility`, optional
  `broadcaster` (`broadcasterId`, `feeRecipient`, `feeAssetId`), optional
  `gasTerms` (estimate vs `maxGasCeiling` and separate approval gas), itemized
  `fees` (`payer`, `included`/`additional` `treatment`, `value`, optional
  `maxValue` and `recipient`), per-source `debits`, optional `expectedChange`
  and `estimatedHolds`, `net`, conditional `approval`, `resources` and UTC
  `expiresAt`. Quoting alone has no effect.
- **Operation** identifies one accepted intention with monotonic numeric
  `revision`, `state`, `allowedNext`, per-purpose `OperationAuthorization`
  (`privateSpend`, `publicSign`, optional `nextPurpose` and `interactionRef`),
  whole-input `reserved` values, optional `expectedChange` and `proofCount`,
  optional `progress`, `updatedAt` and zero or more `transactionIds`.
- **Transaction** identifies an independent `local` or `scanned` record (`approval`,
  `deposit`, `transfer`, `unshield`, `receive`, `change`) with required `value`,
  optional `operationId`, `attributionId`, `fee`, `change`, `hash`,
  `confirmations` and `replacementId`.
- **Pending request** (`PendingRequest`) exposes caller-authorized unresolved
  writes and outstanding protected interactions across restarts via opaque
  `recoveryRef`, `blockedScope` (including pre-ID holds), `nextAction` and known
  `resultRef`, without echoing `idempotencyKey` or private payloads.

## State transitions

| Situation | Service transition and guard |
| --- | --- |
| Shield preparation | When `Account.shieldPreparation === "required"`, require explicit `prepare_shield` (`purpose = shieldPreparation`) before quoting. Refusal approves no payment. |
| Confirm | Valid consent creates one `created` (or `approvalRequired`) operation with zero transactions. Deployment, permissions, balances, debits, fees, destination, quote and readiness must still match. |
| Shield | If allowance suffices, skip approval. Otherwise require explicit consent to `approve_operation_token`, confirmed approval and refreshed sufficient allowance before `publicSign` authorization and deposit submission. Credit `pendingDeposit` only when the wallet owns the destination (`beneficiary = self`), deduplicated with scanned receipts by `attributionId`; third-party Shield debits only the public payer. |
| Private spend authorization and proof | Review and consent precede `privateSpend` authorization. Only after `privateSpend` is `granted` may `start_proving` reserve whole eligible inputs (including fee inputs) and run proof generation. |
| Submission signing and broadcast | After proof reaches `ready` (or `awaitingAuthorization` for `selfRelay` `publicSign`), recheck quote binding, deployment, expiry, readiness, holds and required authorizations. Broadcaster payments never request `publicSign`. Retain whole-input holds while `uncertain`. |
| Expiry, change, cancellation and reversal | Changes to deployment, payer, beneficiary, sender visibility, broadcaster, fee recipient, fee asset or spender invalidate consent and authorization. Release holds on `cancel_operation` only after confirmed stop without broadcast. Newer `reversed` snapshots or scanned receipt reversals supersede prior confirmation. |

## Ordering and interruption

Compare revisions numerically within one record and generation. Discard older
snapshots, ignore duplicates and refetch on conflicting equal revisions. Order
progress only within its current channel. On suspend or navigation, detach
observation without cancelling work. On return or restart, check compatibility,
lock, scope and `list_pending_requests` before enabling conflicting writes.

## RAILGUN compatibility after T080

**Status: Folded into IPC `0.3.0` above.** All identity, capability, universal/restricted
addressing, PPOI eligibility, self/third-party Shield attribution, whole-input
reservation, per-source debit/fee binding, separate authorization purpose and
authenticated cold-restart recovery invariants are active in the `0.3.0` wire
schema and field reference table above.
