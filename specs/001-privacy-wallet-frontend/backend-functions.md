# Wallet service function inventory

This companion to [the frontend specification](spec.md) defines the behavior expected
from a future wallet service, including a Rust crate if selected. These logical
signatures guide planning. They do not define Rust declarations or a second wire schema.
The versioned contract in `contracts/ipc-schema.json` governs serialized types.
No implementation or live integration is claimed.

## Reading the signatures

- The inventory targets IPC `0.2.0`. Each row gives one function, its arguments,
  a wire result reference or field list, and its constraints. A trailing `?`
  means optional. A slash separates alternative result tags. See the
  [contract checks](contracts/check-contract.ps1) for automated comparison.
  A result can instead be a safe error with a stable code, message, retry guidance and
  only necessary non-sensitive details. A transport timeout leaves a write unresolved.
- **W** means a state-changing command. Each W takes an additional idempotency key.
  Reuse it only for the identical intent and payload. Return the same outcome for an
  identical replay and an explicit conflict for a changed request. A quote request alone
  cannot reserve funds or authorize a payment.
- **Scope** means the selected wallet and network. Account, operation, transaction and
  resource references must be checked against their owner and network. **Page** means
  a bounded result with an opaque continuation cursor. A first request omits the cursor.
- Every sensitive request requires current authorization, compatible capabilities,
  valid parameters and a permitted state. Enforce those checks again in the service.
  A general capability cannot override a locked wallet or a wallet-specific denial.
- Monetary values use decimal strings in base units. Other chain and protocol integers
  also use decimal strings. Asset precision comes from its metadata. Times use UTC.
  No raw EOA private key belongs in these arguments or results.

## Startup and asset discovery

Covers FR-001, FR-002, FR-005, FR-006 and FR-016.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `get_app_health()` | `status` — Service readiness | Unavailable service blocks dependent actions. Never substitute demo data. |
| `get_capabilities()` | `Capabilities` — Contract version, networks, actions, signing and submission capabilities, optional features | Check compatibility before use. Undeclared capabilities are unavailable. |
| `list_networks(page)` | `Page<Network>` — Page of supported network identities and labels | Offer only supported choices. |
| `get_network_status(chainId)` | `NetworkStatus` — Availability, optional height and Shield spender, common proof requirements | Distinguish unsupported from temporarily unreachable. Bind spender to chain and resource references to scope before first review. Refresh on change. |
| `list_assets(chainId, page)` | `Page<Asset>` — Page of asset identities, labels and precision for the network | Reject unsupported networks. Missing or unsupported precision blocks review. The desktop range is 0–18. |

## Wallet lifecycle and holdings

Covers FR-003 through FR-006. Wallet summaries expose only information permitted in
the current lock state. A demo onboarding choice selects fictitious data. The terms
“setup”, “import” and “unlock” describe approved interactions whose live secret handling
has yet to be decided. They do not authorize passing secrets through ordinary messages.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `list_wallets(page)` | `Page<WalletSummary>` — Page of selectable wallet summaries | Omit private details while locked. Distinguish empty from unavailable. |
| W `create_wallet(setup)` | `Onboarded` — Created wallet identity and permitted next action | Accept only a valid sample ID and wallet type. Recovery display needs a separate security decision. |
| W `import_wallet(importChoice, scanOrigin?)` | `Onboarded` — Imported wallet identity and next action | Bind a supplied scan origin to a network. Reject unsupported material or invalid origin. |
| `get_wallet(walletId)` | `Wallet` — Current lock state, type, permissions, allowed addresses and linked account reference | Refresh on selection, unlock and permission changes. Never infer permissions from type. |
| W `unlock_wallet(walletId, unlockInteraction)` | `Wallet` — Updated wallet state and permissions | A rejected unlock leaves the wallet locked. Never echo credentials. |
| W `lock_wallet(walletId)` | `kind, walletId, revision` — Authoritative lock state | Clear sensitive views on lock. A missing acknowledgement requires a fresh state check. |
| `get_public_account(scope)` | `Account` — Associated account identity, public address and signer availability, or explicit absence | Absence disables dependent actions. Keep public and private identities distinct. |
| `get_public_balances(scope, accountId, spender)` | `PublicBalances` — Gas balance, token amounts and allowances for the specified spender | Check the association and network. Refresh after confirmed approval. |
| `get_private_balances(scope)` | `PrivateBalances` — Balances by asset and availability, including reserved value | Require viewing permission. Provide aggregation semantics when categories overlap. Never infer spendable funds from the total. |

## Synchronization and proving resources

Covers FR-007 and FR-011. The wallet service owns scanning, resource verification and
proof work. The frontend observes readiness and requests supported recovery actions.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| W `start_sync(scope)` | `Sync` — Current or accepted synchronization state | Check permissions and network. An accepted request does not imply readiness. |
| `get_sync_status(scope)` | `Sync` — Scan origin, current and target heights, stage, last update and retry availability | Distinguish stale, incomplete, failed and ready states. |
| `get_artifact_status(resourceRef)` | `Artifact` — Resource identity, version, availability, verification and stage | Download alone is insufficient. Unverified resources cannot enable proving. |
| W `ensure_artifacts(resourceRef)` | `Artifact` — Preparation status with progress when available | Conditional on user-triggered preparation. Omit the action when the service manages resources automatically. |

## Execution and reconciliation

Covers FR-008 through FR-013. **Intent** includes operation kind, scope, asset, exact
amount, applicable destination and submission method, plus any supported options that
affect the result. **Snapshot** includes operation identity, current state, next
permitted action, progress if known, relevant reservations and related transactions.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `estimate_operation(intent)` | `Quote` — Quote reference, expiry, binding to intent, fee breakdown, expected net amount and applicable terms | Reject incompatible destinations, unsupported assets or invalid amounts. Show the applicable privacy implications before consent. |
| W `create_operation(intent, confirmedQuote)` | `Operation` — New or previously created snapshot for this request | Verify binding, expiry, permissions and prerequisites. Reject expired or mismatched quotes. |
| W `approve_operation_token(operationId, approvalConsent)` | `Operation` — Updated snapshot with linked approval transaction when created | Only for required approval. Check chain, token, spender and amount. Wait for confirmation and recheck allowance before deposit. |
| W `start_proving(operationId)` | `Operation` — Accepted or current snapshot with stage updates | Require permitted stage, sync, resources and eligible unreserved funds. The service manages reservations and input limits. |
| W `authorize_operation(operationId, authorizationInteraction)` | `Operation` — Updated snapshot with authorization outcome | Bind authorization to the reviewed intent. Rejection blocks progression. Signer and interaction design remain open. |
| W `submit_operation(operationId)` | `Operation` — Current snapshot with available transaction references | Recheck quote binding and expiry, permissions, readiness and authorization. Unknown broadcast retains reservations and requires reconciliation. |
| W `cancel_operation(operationId)` | `Operation` — Snapshot showing cancellation requested, confirmed or unavailable | Only when cancellable. Release on cancellation only after confirmed stop without broadcast. Never cancel a broadcast by dismissing its view. |
| `list_operations(scope, filters, page)` | `page/found/unresolved/notAccepted` — Operation page for browse, or a creation-key lookup outcome | Match result to filter. Only a definitive rejection rules out late acceptance. |
| `get_operation(operationId)` | `Operation` — Authoritative snapshot sufficient to resume a journey | Recover after interruptions, missing notices and uncertain writes with known identity. |
| `list_transactions(scope, operationId?, page)` | `Page<Transaction>` — Page of independently tracked transactions, optionally by operation | Zero transactions is valid. A single operation can include approval and deposit. |
| `get_transaction(transactionId)` | `Transaction` — Current status, available hash, network and confirmation information | Reflect replacement, dropped transactions and reversals. Acceptance or block inclusion alone does not establish finality. |

### Recovery and integration

- **Lost creation reply** — use the original scope and key with the creation-key
  filter, limit 1 and no cursor. Reuse a found operation. Block on uncertainty.
  Only a definitive rejection permits new consent and a new key. Never infer
  failure from empty history. For a known ID, reread the operation and transactions.
- **Other writes** — reload the affected records. Keep conflicts blocked until
  reconciled. The service owns atomic receipts and duplicate handling. The client
  tracks outstanding requests in memory and never establishes the outcome.
- **Expiry** — stop advancement. Require confirmed cancellation of unbroadcast
  work and refreshed reservations before replacing it. Resolve any possible
  broadcast first. Preserve earlier approvals and recheck allowance.
- **Interruption** — observe accepted snapshots without waiting for finality.
  Detach listeners without cancelling work. Mask on lock and reload on resume.
  The [reconciliation rules](contracts/README.md#reconciliation) define the
  demo lifetime. Durable retention and authenticated recovery across restart
  require agreement before enabling native writes.

## Contacts and preferences

Covers FR-014. **Contact context** and **settings context** identify the applicable
record scope. Verify wallet ownership at each read and write. Demo records
last only until reset or service loss. Native persistence remains unverified.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `list_contacts(context, page)` | `Page<Contact>` — Page of names and permitted typed destinations | Preserve address type and network applicability. |
| W `create_contact(context, contact)` | `Contact` — Stored contact with identity | Validate supplied destinations without interchanging address types. |
| W `update_contact(context, contactId, changes)` | `Contact` — Updated contact | Reject invalid destinations. A changed payment destination requires renewed review. |
| W `delete_contact(context, contactId)` | `contactId, deleted` — Confirmed removal | Do not report removal on uncertain outcome. Refresh the list. |
| `get_settings(context)` | `Settings` — Effective network, auto-lock and submission preferences | Expose only permitted settings. Preferences cannot grant authority. |
| W `update_settings(context, changes)` | `Settings` — Effective settings after validation | Reject unsupported choices and refresh after uncertainty. |

## Integration boundary

FR-015 is a frontend accessibility obligation. FR-016 spans all groups. Use the same
contract for simulated and native behavior. Distinguish contract checks, desktop launch
and live integration in every report. A Rust crate still needs native command bindings,
serialization, progress and notification delivery, and compatibility tests before the
desktop application can use it.

Confirm real recovery phrase exposure, public account custody, signing and broadcast
responsibilities, deployment and wallet permissions before enabling live paths.
Network choices, fees, proof constraints, confirmation policy and optional capabilities
must come from the agreed service contract. No concrete protocol values are set here.
