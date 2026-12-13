# Wallet service function inventory

This companion to [the frontend specification](spec.md) defines the behavior expected
from the future Rust wallet service. These logical
signatures guide planning. They do not define Rust declarations or a second wire schema.
The versioned contract in `contracts/ipc-schema.json` governs serialized types.
No implementation or live integration is claimed.

## Reading the signatures

- The inventory targets IPC `0.3.0` (38 commands: 20 reads and 18 keyed writes).
  Each row gives one function, its arguments, a wire result reference or field list,
  and its constraints. A trailing `?` means optional. A slash separates alternative
  result tags. See the [contract checks](contracts/check-contract.ps1) for automated
  comparison. A result can instead be a safe error with a stable code, message, retry
  guidance and only necessary non-sensitive details. A transport timeout leaves a write
  unresolved.
- **W** means a state-changing command. Each W takes an additional idempotency key.
  Reuse it only for the identical intent and payload. Return the same outcome for an
  identical replay and an explicit conflict for a changed request. A quote request alone
  cannot reserve funds or authorize a payment.
- **Scope** means the selected wallet and network. Account, operation, transaction,
  recovery and resource references must be checked against their owner and network.
  **Page** means a bounded result with an opaque continuation cursor. A first request
  omits the cursor.
- Every sensitive request requires current authorization, compatible capabilities,
  valid parameters and a permitted state. Enforce those checks again in the service.
  A general capability cannot override a locked wallet or a wallet-specific denial.
  Sample and protected interactions use closed tagged variants; a valid variant in one
  mode must still be rejected in the other.
- Monetary values use decimal strings in base units. Other chain and protocol integers
  also use decimal strings. Asset precision comes from its metadata. Times use UTC.
  No raw EOA private key, recovery phrase, viewing key, Shield secret, note identity,
  nullifier or signature bytes belong in these arguments or results.

## Startup and asset discovery

Covers FR-001, FR-002, FR-005, FR-006, FR-016, FR-018 and FR-024.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `get_app_health()` | `status` — Service readiness | Unavailable service blocks dependent actions. Never substitute demo data. |
| `get_capabilities()` | `Capabilities` — Contract version, profile, networks, actions, methods, separate interaction, public-signing and private-spending authority modes, and conditional features | Require exact `0.3.0` compatibility before use. Reject simulated authority in desktop mode. Never infer private spending authority from a linked public signer. Undeclared capabilities are unavailable. |
| `list_networks(page)` | `Page<Network>` — Page of supported network identities and labels | Offer only supported choices. |
| `get_network_status(chainId)` | `NetworkStatus` — Availability, deployment and protocol identity, distinct native gas asset, optional height and Shield spender, common proof requirements, permitted methods, fee assets, sender visibility options and limits | Distinguish unsupported from temporarily unreachable. Detect changed deployments even when chain ID and symbols match. Bind spender to chain and resource references to scope before first review. A missing Shield spender disables allowance/Shield paths without blocking gas reads or self-relay. |
| `list_assets(chainId, page)` | `Page<Asset>` — Page of ERC-20 asset identities, token contract addresses, symbols and precision for the network | Reject unsupported networks. Support equal symbols on distinct token contracts. Keep native gas distinct via `NetworkStatus.gasAsset`. Missing or unsupported precision blocks review; the desktop range is 0–18. |

## Wallet lifecycle and holdings

Covers FR-003 through FR-006 and FR-017 through FR-020. Wallet summaries expose only
information permitted in the current lock state. Closed tagged interactions separate
demo-only `sample` choices from service-managed `protected` dialogs without passing
secrets through WebView messages.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `list_wallets(page)` | `Page<WalletSummary>` — Page of selectable wallet summaries | Omit private details while locked. Distinguish empty from unavailable. |
| W `create_wallet(setup)` | `Onboarded` — Completed wallet identity and next action, or pending/interrupted/declined interaction status with opaque reference | Accept `sample` only in demo mode and `protected` full-wallet creation only when `createProtected` is declared. Never accept or echo recovery phrases on the wire. |
| W `import_wallet(importChoice, scanOrigin?)` | `Onboarded` — Completed restored wallet identity and next action, or pending/interrupted/declined interaction status with opaque reference | Support `sample` in demo mode and `protected` full or view-only restore when `restoreProtected` is declared. Bind any supplied scan origin to a supported network. |
| `get_wallet(walletId)` | `Wallet` — Current lock state, type, permissions, universal or network-restricted receive addresses and linked account reference | Minimize locked responses to `{ kind, walletId, revision }`. Refresh on selection, unlock and permission changes. Never infer permissions from wallet type. |
| W `unlock_wallet(walletId, unlockInteraction)` | `Wallet` — Updated wallet state and permissions | Enforce `sample` vs `protected` mode. A declined or interrupted unlock leaves the wallet locked and never echoes credentials. |
| W `lock_wallet(walletId)` | `kind, walletId, revision` — Authoritative lock state | Clear sensitive views on lock. A missing acknowledgement requires a fresh state check. |
| `get_public_account(scope)` | `Account` — Associated account identity, public address, signer availability and Shield preparation status, or explicit absence | Absence disables dependent actions. Keep public and private identities and authorities distinct. |
| W `select_public_account(scope, interaction)` | `Account` — Updated public account association or explicit `absent` after disconnection | Service-managed account selection (`protected` or demo `sample`) or `disconnect`. Re-read balances, permissions and allowance; invalidate affected consent and never substitute another payer. |
| `get_public_balances(scope, accountId, spender?)` | `PublicBalances` — Gas balance and token balances, paired with spender allowances only when `spender` is supplied | Check account association and network. When `spender` is omitted, return gas and token balances without assuming zero allowance. Refresh after confirmed approval. |
| `get_private_balances(scope)` | `PrivateBalances` — Disjoint spendable, incoming, pending-deposit, reserved and ineligible buckets plus per-reason eligibility breakdown and scope eligibility status | Require viewing permission. Count each owned unspent value once, exclude spent inputs, and keep reason breakdowns explanatory without adding to totals. Never infer spendability from unknown eligibility or totals. |

## Synchronization and proving resources

Covers FR-007, FR-011 and FR-019. The wallet service owns scanning, PPOI eligibility
checks, resource verification and proof work. The frontend observes readiness and
requests only service-declared recovery actions.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| W `start_sync(scope, action?)` | `Sync` — Current or accepted synchronization and eligibility state | Check permissions, network and declared `supportedActions` (`scan`, `refreshEligibility`, `retryProofs`). Return safe reasons when retry is unavailable. An accepted request does not imply readiness. |
| `get_sync_status(scope)` | `Sync` — Scan origin, current and target heights, scan stage, separate eligibility stage, supported recovery actions, last update and retry availability | Distinguish scan progress from PPOI eligibility (`ready`, `checking`, `degraded`, `unavailable`) and report safe `unavailableReason` when retry is blocked. |
| `get_artifact_status(resourceRef)` | `Artifact` — Resource identity, version, verification stage, retry permission and optional unavailable reason | Download alone is insufficient. Unverified resources cannot enable proving. |
| W `ensure_artifacts(resourceRef)` | `Artifact` — Preparation status with progress when available | Conditional on `userPreparation`. Omit the action when the service manages resources automatically. |

## Execution and reconciliation

Covers FR-008 through FR-013 and FR-020 through FR-024. **Intent** binds operation
kind, scope, asset, exact positive amount, optional amount convention, destination,
submission method, optional broadcaster fee asset, optional public payer account and
optional sender visibility. **Operation** reports authoritative state, permitted next
actions, per-purpose authorization state, whole-input reservations, optional expected
change, proof count and independent transaction references.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| W `prepare_shield(scope, accountId, interaction)` | `ShieldPreparation` — Purpose-bound Shield preparation status and optional interaction reference | Conditional on `shieldPreparation` when `Account.shieldPreparation` is `required` before quoting. Never expose the Shield secret, reuse spending consent or authorize a deposit. |
| `estimate_operation(intent)` | `Quote` — Quote ID, deployment ID, bound intent, amount mode, beneficiary ownership, optional sender visibility, broadcaster and gas terms, itemized fees with payer and treatment, per-source debits, optional expected change and hold preview, net amount, expiry and resources | Validate address encoding and applicability, asset contract, permissions, readiness and any required Shield preparation. Quoting cannot reserve inputs, spend funds or silently trigger a signature. |
| W `create_operation(intent, confirmedQuote)` | `Operation` — New or previously created snapshot for this request | Verify exact quote binding, deployment, expiry, permissions and prerequisites. Record the receipt atomically. Reject expired or altered quotes. |
| W `approve_operation_token(operationId, approvalConsent)` | `Operation` — Updated snapshot with linked approval transaction when created | Only for required Shield approval. Verify chain, account, token, current spender and exact amount. Wait for confirmed approval and refreshed sufficient allowance before deposit. |
| W `start_proving(operationId)` | `Operation` — Accepted or current snapshot with whole-input holds and stage updates | Require granted `privateSpend` authorization first, plus ready sync, verified resources and eligible unreserved inputs. Reserve complete eligible inputs including fee inputs atomically while keeping note identities internal. |
| W `authorize_operation(operationId, authorizationInteraction)` | `Operation` — Updated snapshot with purpose-bound authorization status | Require explicit `privateSpend` or `publicSign` purpose matching `Operation.authorization.nextPurpose` and active mode (`sample` vs `protected`). Broadcaster submission cannot replace private spending authorization; self-relay requires a separate `publicSign` after proof. |
| W `submit_operation(operationId)` | `Operation` — Current snapshot with available transaction references | Recheck quote binding, deployment, expiry, permissions, readiness, reservations and required authorizations. Only destination-owning wallets count Shield deposits; third-party Shield debits the public payer without leaking recipient balance or eligibility. Unknown broadcast retains holds. |
| W `cancel_operation(operationId)` | `Operation` — Snapshot showing cancellation requested, confirmed or unavailable | Only when offered. Release whole-input holds only after confirmed stop without broadcast. Never cancel a broadcast by dismissing its view. |
| `list_operations(scope, filters, page)` | `page/found/unresolved/notAccepted` — Operation page for `browse`, or lookup outcome for `creationKey` or `recoveryRef` | Match result branch strictly to filter kind. Enforce limit 1 without cursor on `creationKey` and `recoveryRef` lookups. Only a definitive rejection rules out late acceptance. |
| `get_operation(operationId)` | `Operation` — Authoritative snapshot sufficient to resume a journey | Recover after interruptions, missing notices and uncertain writes with known identity. |
| `list_transactions(scope, operationId?, page)` | `Page<Transaction>` — Page of local and scanned transactions, optionally filtered by operation | Include scanned incoming receipts, fees, change and reversals without requiring or fabricating a local `operationId`. Distinguish `change` from `receive` income and deduplicate self-deposits via `attributionId`. |
| `get_transaction(transactionId)` | `Transaction` — Current status, role, source, asset value, optional fee/change, hash, confirmations, replacement link and revision | Reflect replacement, dropped transactions and newer reversals superseding prior confirmation. |
| `list_pending_requests(context, page)` | `Page<PendingRequest>` — Caller-authorized outstanding interactions and unresolved writes, including pre-ID creation | Permit minimal caller-bound `onboarding` checks before unlock; require unlocked wallet authentication for `wallet` financial recovery. Expose opaque `recoveryRef`, safe state, `blockedScope` (including unresolved pre-ID holds), `nextAction` and known `resultRef`, and support resolution reads by `recoveryRef`. Reject cross-caller or cross-scope references. |

### Recovery and integration

- **Lost creation reply or cold restart** — with an in-memory key, query
  `list_operations` using `filters.kind = creationKey`, limit 1 and no cursor.
  After a cold restart without saved keys, authenticate and read
  `list_pending_requests` for the wallet to rediscover unresolved pre-ID writes,
  outstanding protected interactions and held scopes, then resolve by `recoveryRef`
  through `list_pending_requests` or `list_operations` (`filters.kind = recoveryRef`)
  until the outcome is authoritative. Never infer failure from empty history and
  never persist requests in the WebView.
- **Other writes** — reload affected records and pending requests. Keep conflicting
  actions blocked until reconciled. The service owns atomic receipts and duplicate
  handling; a reference supplies correlation alone and grants no authority.
- **Expiry and changed terms** — stop advancement on expired quotes or changes to
  deployment, payer, beneficiary, sender visibility, broadcaster, fee recipient,
  fee asset or spender. Require confirmed cancellation of unbroadcast work and
  refreshed reservations before replacement. Resolve uncertain broadcasts first.
  Preserve earlier approvals and recheck allowance.
- **Interruption** — observe accepted snapshots without waiting for finality.
  Detach listeners without cancelling work. Mask on lock and reload on resume.
  Keep `wallet-refresh` events and progress channels free of references, addresses
  and private values.

## Contacts and preferences

Covers FR-014 and FR-018. **Contact context** and **settings context** identify
the owning wallet. Verify wallet ownership at each read and write. Demo records
last only until reset or service loss. Native persistence remains unverified.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `list_contacts(context, page)` | `Page<Contact>` — Page of names and permitted public, universal private and restricted private destinations | Preserve address kind and universal versus network-restricted applicability. |
| W `create_contact(context, contact)` | `Contact` — Stored contact with identity | Validate encoding, network applicability and unique destinations without interchanging address types. |
| W `update_contact(context, contactId, changes)` | `Contact` — Updated contact | Require current revision and valid unique destinations. Editing a contact never mutates an already reviewed payment intent. |
| W `delete_contact(context, contactId)` | `contactId, deleted` — Confirmed removal | Require `expectedRevision` in `context`. Do not report removal on uncertain outcome. |
| `get_settings(context)` | `Settings` — Effective network, auto-lock and submission preferences | Expose only permitted settings. Preferences cannot grant authority. |
| W `update_settings(context, changes)` | `Settings` — Effective settings after validation | Reject unsupported choices and refresh after uncertainty. |

## Integration boundary

FR-015 is a frontend accessibility obligation. FR-016 and FR-024 span all groups.
Use the same IPC `0.3.0` contract for simulated demo execution and native desktop
transport. Distinguish contract checks, independent transport replay, desktop shell
launch and live integration in every report. The desktop shell retains only the two
`unavailable` compatibility probes (`get_app_health` and `get_capabilities`) and
existing main-window permissions until a real Rust service is separately approved.

## Planned RAILGUN service contract

**Active in IPC `0.3.0` (migrated in Phase 6A).** The RAILGUN compatibility
obligations below are now folded into the 38-command inventory above and
`contracts/ipc-schema.json`:

| Service operations | Required behavior at handoff |
| --- | --- |
| Health and capabilities | Advertise `profile` (`railgun` vs `sample`), exact `0.3.0` contract version, and independent `interactions`, `publicSigning`, `privateSpending`, receiving, sync, account-selection and `shieldPreparation` capabilities. Reject simulated authority in desktop mode. Never infer a spending key from a linked account. |
| Network, assets and account discovery | Return `deploymentId`, `protocolVersion`, ERC-20 `Asset.contract`, distinct `NetworkStatus.gasAsset`, optional `shieldSpender`, `proofResources`, permitted `methods`, `feeAssets`, `senderVisibility` options and `limits`. Support equal symbols on distinct contracts and `get_public_balances` without `spender`. |
| Create, import, unlock, lock and wallet reads | Separate demo-only `sample` choices from `protected` create (`full`), restore (`full` or `viewOnly`) and unlock interactions. Return safe `Onboarded` statuses, opaque `interactionRef` handles and minimized locked `Wallet` snapshots. |
| Public account selection | Keyed `select_public_account(scope, interaction)` supports service-managed selection and `disconnect`, requiring fresh account, balance, permission and allowance reads. |
| Optional Shield preparation | Keyed `prepare_shield(scope, accountId, interaction)` prepares an account when `Account.shieldPreparation === "required"` before quoting and returns `ShieldPreparation` status only, with zero secret material. |
| Private addresses, contacts and recipients | `Private` distinguishes `universal` and `restricted` (`chainId`) applicability across `Wallet.addresses`, `Contact.destinations` and `Intent.destination`. |
| Private balances, sync and artifacts | `PrivateBalances` reports disjoint `spendable`, `incoming`, `pendingDeposit`, `reserved` and `ineligible` buckets, `eligibilityStatus`, and per-reason `EligibilityEntry` breakdowns (`shieldPending`, `shieldBlocked`, `proofSubmitted`, `missingInternalProof`, `missingExternalProof`, `unknown`); `start_sync(scope, action?)` and `Sync` separate scan progress from PPOI eligibility and report safe unavailable reasons. |
| Estimate and create | `Quote` binds `deploymentId`, `intent`, `amountMode`, `beneficiary`, `senderVisibility`, `broadcaster`, `gasTerms`, itemized `fees` (with `payer`, `treatment`, optional `maxValue` and `recipient`), per-source `debits`, optional `expectedChange` and `estimatedHolds`, `net`, `approval`, `resources` and `expiresAt`. |
| Approve, authorize, prove and submit | `Operation.authorization` tracks `privateSpend` and `publicSign` separately with `nextPurpose`, requiring `privateSpend` before `start_proving` (which reserves whole eligible inputs in `Operation.reserved`) and separate `publicSign` for Shield deposit or `selfRelay` broadcast. |
| Operation and transaction reads | `Transaction` makes `operationId` optional and carries `source` (`local` or `scanned`), `role` (including `receive` and `change`), `value`, optional `fee`, `change` and `attributionId`. |
| Interrupted requests | Read-only `list_pending_requests(context, page)` returns caller-authorized `PendingRequest` items (including pre-ID creation holds in `blockedScope`) and pairs with `recoveryRef` resolution reads in `list_pending_requests` and `list_operations`. |
