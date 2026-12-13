# Wallet IPC contract 0.3.0

[Wire schema](ipc-schema.json) · [Service inventory](../backend-functions.md) · [State model](../data-model.md)

This directory contains the single versioned wire definition. Point generators here.
Version `0.3.0` defines the RAILGUN-compatible desktop and demo wire boundary. Live
custody, secret handling, signing and payments remain unavailable in the shipped
shell until a real Rust Core service is separately approved.

## Planned migration after T080

**Status: Active in IPC `0.3.0`.** Phase 6A migrated the single authoritative
schema from `0.2.0` to `0.3.0`, folding in the [RAILGUN service obligations](../backend-functions.md#planned-railgun-service-contract)
and [state invariants](../data-model.md#railgun-compatibility-after-t080). Both
`0.1.0` and `0.2.0` are rejected across every message branch, including on
reconnection.

- Closed tagged `sample` and `protected` interactions distinguish demo-only
  fictitious choices from service-managed desktop dialogs across `create_wallet`,
  `import_wallet`, `unlock_wallet`, `select_public_account`, `prepare_shield`
  and `authorize_operation`. A valid message in one mode is rejected in the
  other. Never introduce a fallback or a WebView secret field.
- The contract covers 38 commands (20 reads and 18 keyed writes), adding
  `select_public_account`, conditional `prepare_shield` and read-only
  `list_pending_requests`. Shell registration and capability grants remain
  restricted to the two `unavailable` compatibility probes (`get_app_health`
  and `get_capabilities`).
- `Capabilities` separates `interactions`, `publicSigning` and `privateSpending`
  authority modes (`simulated`, `protected`, `unavailable`) and advertises
  `profile` (`railgun` or `sample`), `shieldPreparation`, `createProtected` and
  `restoreProtected`.
- `get_public_balances(scope, accountId, spender?)` allows gas and public token
  reads when `spender` is omitted, returning token balances without allowance
  fields rather than assuming zero allowance.

## Message exchange

- Validate `get_app_health` and `get_capabilities` on startup and reconnection.
  Require `ready` status, an exact `0.3.0` version match and declared support.
  Reject simulated authority in desktop builds. Missing runtime, invalid messages
  or absent capabilities disable affected actions without fallback.
- Both adapters use the schema's `Request`, `Success`, `Failure`, `Channel` and
  `Refresh` branches. Invoke the named native command with `{ request }` and an
  optional transport-only `onProgress` channel for observed work. The inner command
  must match the registered handler. No generic dispatcher or localhost service.
- Use one opaque request ID per delivery. Match command, request ID, version and
  expected result on every reply. Check session generation, authorization purpose
  and revision separately. The schema cannot enforce relationships between distinct
  messages.
- Validate both directions. Reject unknown fields, secret-bearing fields, nulls,
  invalid dates, non-UTC timestamps and noncanonical integers. Omit absent fields.
  Never turn a blank string into an absent value. Only accept `sample` choices and
  invented address forms in the demo. Disable `sample` interactions in native builds.
- Independently verify caller, lock, wallet, chain, deployment, account, action
  permissions, amount, destination applicability, readiness and current state
  before sensitive service actions. Check ownership on reads, recovery references
  and replays too. Only the service determines finality.

Example request and correlated success

```json
{"kind":"request","version":"0.3.0","command":"get_app_health","requestId":"r1","args":{}}
```

```json
{"kind":"success","version":"0.3.0","command":"get_app_health","requestId":"r1","result":{"status":"ready"}}
```

## Discovery before review

Version `0.3.0` rejects `0.1.0` and `0.2.0` at handshake and on reconnect. Both
adapters use the same 38 commands. No application constant or fixture import
supplies network or deployment parameters to business code.

1. After compatibility checks, page through `list_networks` and `list_assets`
   for supported choices. Match every chain ID to the request. An unsupported
   chain returns `unsupported`. An unreachable supported chain returns
   `available: false` with only its chain ID and availability. Disable its writes.
2. An available chain returns `deploymentId`, `protocolVersion`, distinct native
   `gasAsset`, required `proofResources`, permitted `methods`, `feeAssets`,
   optional `height`, optional public `shieldSpender`, optional `senderVisibility`
   choices and optional `limits`. Omitting `shieldSpender` disables Shield and
   allowance-dependent paths without blocking gas reads (`get_public_balances`
   with omitted `spender`) or self-relay. Never substitute the account, zero
   allowance or a previous spender. When `Account.shieldPreparation` is
   `required`, complete explicit `prepare_shield` before quoting Shield.
3. Each ERC-20 `Asset` carries its token `contract` (`Public`) so equal symbols
   on distinct contracts stay separate. `Private` destinations distinguish
   `universal` (`0zk` all-network) and `restricted` (`chainId`-bound)
   applicability; the service validates encoding and network compatibility.
4. Required `proofResources` lists common private-spend requirements. Bind each
   ID/version pair to the selected wallet and chain as a `Resource`. Read
   `get_artifact_status` before review. Offer `ensure_artifacts` only if supported
   and requested. Track PPOI and deposit eligibility via `PrivateBalances` and
   `Sync.eligibilityStage` independently of scan height and artifact verification;
   use `start_sync(scope, action?)` only for service-declared `supportedActions`.
5. On network refresh, deployment change, account selection, scope change or
   resume, invalidate affected cached checks and consent and requery status.
   Follow reconciliation for existing work. No silent replacement or release.

The desktop client supports 0 through 18 fractional digits inclusive as a UI
limit. Keep `Asset.decimals` and `GasAsset.decimals` canonical unsigned strings
on the wire. Compare magnitude before exponentiation. Reject missing or malformed
metadata and disable amount entry and review for unsupported precision, including
fee and gas assets. Never round or assume a default.

## Command coverage

Each branch of `Request` and `Success` identifies the command and its arguments
or result. Required `idempotencyKey` identifies writes. The inventory describes
each function's purpose and negative outcomes.

| Group | Reads | Writes | Additional checks |
| --- | ---: | ---: | --- |
| Startup and discovery | 5 | 0 | Distinguish unsupported/unreachable chains, deployments, gas and token contracts. |
| Wallet and holdings | 5 | 5 | Withhold locked data. Separate sample/protected modes, signer scopes, optional spender and PPOI eligibility. |
| Sync and resources | 2 | 2 | Separate scan stage from PPOI eligibility. Offer only declared sync actions and `ensure_artifacts`. |
| Execution and reconciliation | 6 | 7 | Bind deployment, fee/debit terms, whole-input holds, authorization purposes, scanned receipts and pre-ID pending recovery. |
| Contacts and preferences | 2 | 4 | Check wallet context, unique universal/restricted destinations and revision before update or deletion. |
| **Total** | **20** | **18** | **38 commands** |

Use a page limit of 1–50. Omit the first cursor. Bind subsequent opaque cursors to
caller, scope, filters and order. Missing next cursor ends a sequence. For contact
and settings updates supply full editable values and current revision in `changes`.
Deletion carries `expectedRevision` in `context`. On conflict reload and review.

## Reconciliation

Bind a write key to caller, command, applicable wallet/network scope and normalized
arguments. For onboarding the caller and command suffice as scope. Ignore delivery
ID and channel for equality. Atomically record acceptance with its effect or work
handle. Coalesce concurrent duplicates. Identical replay returns the recorded logical
outcome under the current request ID. A changed payload yields `conflict`.

| Situation | Required action |
| --- | --- |
| Lost creation response with in-memory key | Call `list_operations` with original scope, `filters.kind = creationKey`, `filters.key` set to the original key, limit 1 and no cursor. |
| Cold restart or lost key before operation ID | Authenticate, call `list_pending_requests` for the wallet, block held scopes, and resolve pre-ID writes by `recoveryRef` via `list_pending_requests` or `list_operations` (`filters.kind = recoveryRef`, limit 1, no cursor). |
| `found` or `resolved` with `resultRef` | Reuse the returned operation or referenced record. Requery its current status. |
| `unresolved`, `pending`, `interrupted`, timeout, missing receipt or wrong result branch | Block conflicting attempts and retain whole-input holds. Empty history, amount and timestamps cannot establish failure. |
| `notAccepted` | Require an existing definitive rejection that prevents late acceptance. Start a new attempt only with new consent and key. |
| Known operation or scanned transaction | Read `get_operation` and `list_transactions` / `get_transaction`. Scanned receipts and reversals may have no `operationId`; `change` is never counted as income. |
| Other writes and interactions | Refresh affected records and `list_pending_requests`. Replay only the same key and payload when reconciliation permits it. |

The `browse` filter accepts only `page` results. Both `creationKey` and
`recoveryRef` filters accept only `Lookup` results (`found`, `unresolved`,
`notAccepted`). Clear private client state on lock and reload scoped records on
return. Never persist private requests or recovery keys in the WebView.

On expiry or changed quote terms (deployment, payer, beneficiary, sender
visibility, broadcaster, fee recipient, fee asset or spender), block submission
and invalidate authorization. For known unbroadcast work require confirmed
cancellation and refreshed reservations before a new quote, consent and creation
key. Keep earlier approval transactions visible and recheck allowance. Resolve
any possible payment broadcast before offering replacement.

## Notifications and errors

Sync, preparation, proof and submission return an accepted or current snapshot
without waiting for finality. The channel handle supplies correlation. Report only
stage, sequence and optional measured percent. Dispose listeners even if registration
finishes after unmount. Ignore stale progress. Closing a channel never cancels work.

Target `wallet-refresh` events to the main window. Send only a `Refresh` topic,
tag and `0.3.0` version. Never place recovery references, addresses or private
values in event payloads. Coalesce hints and requery through commands. Mask
private views on a possible lock. Recheck on resume even if no event arrived.

Use the closed error code (`unavailable`, `incompatible`, `invalid`, `locked`,
`denied`, `notReady`, `insufficient`, `expired`, `changed`, `conflict`,
`unknownOutcome`, `unsupported`, `notFound`, `declined`, `failed`, `pending`,
`stale`, `blocked`, `interrupted`), message key and retry hint for local user
guidance. Never display raw transport errors. Treat malformed replies or timeouts
after a write as uncertain. No automatic write retries. Keep payloads out of logs,
telemetry, traces, screenshots, progress, events and crash reports.

## Compatibility and handoff

Generate TS types, standalone validators and the 38-command reference from the schema.
Check names, arguments, write flags and results against the inventory. Reject drift.
Validate the same fixtures in Rust using local references and format checks before
serde deserialization. Use closed tagged enums/structs, explicit renames, denied
unknown fields and omission of absent fields. Require exact JSON-value round trips.
Test cross-message correlation, cross-mode denial, ownership, expiry and state guards
separately. Record unavailable native handlers as unverified in the Rust handoff.
