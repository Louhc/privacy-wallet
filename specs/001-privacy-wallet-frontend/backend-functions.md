# Wallet service function inventory

This companion to [the frontend specification](spec.md) defines the behavior expected
from a future wallet service, including a Rust crate if selected. These logical
signatures guide planning. They do not define Rust declarations or a second wire schema.
The eventual versioned contract in `contracts/ipc-schema.json` governs serialized types.
No implementation or live integration is claimed.

## Reading the signatures

- Each row gives one function and its logical arguments, success result and constraints.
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
| `get_app_health()` | Service readiness and safe diagnostics | Unavailable service blocks dependent actions. Never substitute demo data. |
| `get_capabilities()` | Contract version, networks, actions, signing and submission capabilities, optional features | Check compatibility before use. Undeclared capabilities are unavailable. |
| `list_networks(page)` | Page of supported network identities and labels | Offer only supported choices. |
| `get_network_status(chainId)` | Availability and synchronization context for the network | Distinguish unsupported from temporarily unreachable. |
| `list_assets(chainId, page)` | Page of asset identities, labels and precision for the network | Reject unsupported networks. Missing precision prevents amount confirmation. |

## Wallet lifecycle and holdings

Covers FR-003 through FR-006. Wallet summaries expose only information permitted in
the current lock state. A demo onboarding choice selects fictitious data. The terms
“setup”, “import” and “unlock” describe approved interactions whose live secret handling
has yet to be decided. They do not authorize passing secrets through ordinary messages.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `list_wallets(page)` | Page of selectable wallet summaries | Omit private details while locked. Distinguish empty from unavailable. |
| W `create_wallet(setup)` | Created wallet identity and permitted next action | Validate name, wallet type and supported setup. Recovery display needs a separate security decision. |
| W `import_wallet(importChoice, scanOrigin?)` | Imported wallet identity and readiness | Bind a supplied scan origin to a network. Reject unsupported material or invalid origin. |
| `get_wallet(walletId)` | Current lock state, type, permissions, allowed addresses and linked account reference | Refresh on selection, unlock and permission changes. Never infer permissions from type. |
| W `unlock_wallet(walletId, unlockInteraction)` | Updated wallet state and permissions | A rejected unlock leaves the wallet locked. Never echo credentials. |
| W `lock_wallet(walletId)` | Authoritative lock state | Clear sensitive views on lock. A missing acknowledgement requires a fresh state check. |
| `get_public_account(scope)` | Associated account identity, public address and signer availability, or explicit absence | Absence disables dependent actions. Keep public and private identities distinct. |
| `get_public_balances(scope, accountId, spender)` | Gas balance, token amounts and allowances for the specified spender | Check the association and network. Refresh after confirmed approval. |
| `get_private_balances(scope)` | Balances by asset and availability, including reserved value | Require viewing permission. Provide aggregation semantics when categories overlap. Never infer spendable funds from the total. |

## Synchronization and proving resources

Covers FR-007 and FR-011. The wallet service owns scanning, resource verification and
proof work. The frontend observes readiness and requests supported recovery actions.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| W `start_sync(scope)` | Current or accepted synchronization state | Check permissions and network. An accepted request does not imply readiness. |
| `get_sync_status(scope)` | Scan origin, current and target heights, stage, last update and retry availability | Distinguish stale, incomplete, failed and ready states. |
| `get_artifact_status(resourceRef)` | Resource identity, version, availability, verification and stage | Download alone is insufficient. Unverified resources cannot enable proving. |
| W `ensure_artifacts(resourceRef)` | Preparation status with progress when available | Conditional on user-triggered preparation. Omit the action when the service manages resources automatically. |

## Execution and reconciliation

Covers FR-008 through FR-013. **Intent** includes operation kind, scope, asset, exact
amount, applicable destination and submission method, plus any supported options that
affect the result. **Snapshot** includes operation identity, current state, next
permitted action, progress if known, relevant reservations and related transactions.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `estimate_operation(intent)` | Quote reference, expiry, binding to intent, fee breakdown, expected net amount and applicable terms | Reject incompatible destinations, unsupported assets or invalid amounts. Show the applicable privacy implications before consent. |
| W `create_operation(intent, confirmedQuote)` | New or previously created snapshot for this request | Verify binding, expiry, permissions and prerequisites. Reject expired or mismatched quotes. |
| W `approve_operation_token(operationId, approvalConsent)` | Updated snapshot with linked approval transaction when created | Only for required approval. Check chain, token, spender and amount. Wait for confirmation and recheck allowance before deposit. |
| W `start_proving(operationId)` | Accepted or current snapshot with stage updates | Require permitted stage, sync, resources and eligible unreserved funds. The service manages reservations and input limits. |
| W `authorize_operation(operationId, authorizationInteraction)` | Updated snapshot with authorization outcome | Bind authorization to the reviewed intent. Rejection blocks progression. Signer and interaction design remain open. |
| W `submit_operation(operationId)` | Current snapshot with available transaction references | Recheck quote binding and expiry, permissions, readiness and authorization. Unknown broadcast retains reservations and requires reconciliation. |
| W `cancel_operation(operationId)` | Snapshot showing cancellation requested, confirmed or unavailable | Only when cancellable. Release on cancellation only after confirmed stop without broadcast. Never cancel a broadcast by dismissing its view. |
| `list_operations(scope, filters, page)` | Page of operation summaries and current states | Support activity and recovery. Absence from one page is not proof of failure. |
| `get_operation(operationId)` | Authoritative snapshot sufficient to resume a journey | Recover after interruptions, missing notices and uncertain writes with known identity. |
| `list_transactions(scope, operationId?, page)` | Page of independently tracked transactions, optionally by operation | Zero transactions is valid. A single operation can include approval and deposit. |
| `get_transaction(transactionId)` | Current status, available hash, network and confirmation information | Reflect replacement, dropped transactions and reversals. Acceptance or block inclusion alone does not establish finality. |

### Recovery decisions to close before integration

- **Lost creation reply** — when the caller lacks an operation ID, the final contract
  must define how to resolve the original key before retrying. Decide whether a keyed
  status lookup or a documented existing query can do this. Do not guess from amounts,
  timestamps or history order. Specify key scope, retention and restart behavior.
- **Quote expiry during work** — block submission and require renewed consent. Define
  how a refreshed quote attaches to an existing operation or safely replaces it without
  duplicating reservations or reusing stale authorization.
- **Interrupted work** — specify command return timing, progress lifetime and behavior
  across lock, sleep, window close and restart. Remove listeners when views close.
  Channel progress is advisory. Ignore duplicate or stale updates. On resume or missed
  events, refresh lock, operation, sync or resource status through the corresponding read.
  Never invent a completion percentage or infer cancellation from a closed channel.

## Contacts and preferences

Covers FR-014. **Contact context** and **settings context** identify the applicable
record scope. Ownership and persistence rules belong in the final contract.

| Function and inputs | Successful result | Constraints and failure handling |
| --- | --- | --- |
| `list_contacts(context, page)` | Page of names and permitted typed destinations | Preserve address type and network applicability. |
| W `create_contact(context, contact)` | Stored contact with identity | Validate supplied destinations without interchanging address types. |
| W `update_contact(context, contactId, changes)` | Updated contact | Reject invalid destinations. A changed payment destination requires renewed review. |
| W `delete_contact(context, contactId)` | Confirmed removal | Do not report removal on uncertain outcome. Refresh the list. |
| `get_settings(context)` | Effective network, auto-lock and submission preferences | Expose only permitted settings. Preferences cannot grant authority. |
| W `update_settings(context, changes)` | Effective settings after validation | Reject unsupported choices and refresh after uncertainty. |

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
