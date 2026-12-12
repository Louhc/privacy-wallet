# Wallet IPC contract 0.2.0

[Wire schema](ipc-schema.json) · [Service inventory](../backend-functions.md) · [State model](../data-model.md)

This directory contains the single versioned wire definition. Point generators here.
This version supports simulation and native compatibility checks. Live custody,
secret handling, signing and payments remain unavailable.

## Message exchange

- Validate `get_app_health` and `get_capabilities` on startup and reconnection.
  Require ready status, an exact version match and declared support. Missing runtime,
  invalid messages or absent capabilities disable affected actions without fallback.
- Both adapters use the schema's `Request`, `Success`, `Failure`, `Channel` and
  `Refresh` branches. Invoke the named native command with `{ request }` and an
  optional transport-only `onProgress` channel for observed work. The inner command
  must match the registered handler. No generic dispatcher or localhost service.
- Use one opaque request ID per delivery. Match command, request ID, version and
  expected result on every reply. Check session generation and revision separately.
  The schema cannot enforce relationships between distinct messages.
- Validate both directions. Reject unknown fields, nulls, invalid dates, non-UTC
  timestamps and noncanonical integers. Omit absent fields. Never turn a blank
  string into an absent value. Only accept sample choices and invented address
  forms in the demo. Disable sample interactions in native builds.
- Independently verify caller, lock, wallet, chain, account, action permissions,
  amount, destination, readiness and current state before sensitive service actions.
  Check ownership on reads and replays too. Only the service determines finality.

Example request and correlated success

```json
{"kind":"request","version":"0.2.0","command":"get_app_health","requestId":"r1","args":{}}
```

```json
{"kind":"success","version":"0.2.0","command":"get_app_health","requestId":"r1","result":{"status":"ready"}}
```

## Discovery before review

Version 0.2.0 changes the closed `get_network_status` result. Reject 0.1.0 at
handshake. Both adapters use the same 35 commands. No application constant or
fixture import supplies network parameters to business code.

1. After compatibility checks, page through `list_networks` and `list_assets`
   for supported choices. Match every chain ID to the request. An unsupported
   chain returns `unsupported`. An unreachable supported chain returns
   `available: false` with only its chain ID and availability. Disable its writes.
2. An available chain returns optional height and optional public `shieldSpender`.
   Omission disables allowance-dependent reads and Shield. Never substitute the
   account or a previous spender. Verify the address chain, then use the same
   spender for `get_public_balances`, Shield intent and any approval. The service
   rechecks its current configuration at estimate, creation, approval and submission.
3. Required `proofResources` lists common private-spend requirements. Bind each
   ID/version pair to the selected wallet and chain as a `Resource`. Read
   `get_artifact_status` before review. Offer `ensure_artifacts` only if supported
   and requested. An empty list means no common resources. A private quote must
   include all common requirements plus any specific ones. Verify scope and
   exact versions again before consent, proving and submission. Missing or
   unverified resources block the affected action, never unrelated reads.
4. On network refresh, scope change or resume, invalidate affected cached checks
   and requery status. A changed spender invalidates the allowance and Shield
   consent. Changed requirements invalidate affected proof readiness and consent.
   Follow reconciliation for existing work. No silent replacement or release.

The desktop client supports 0 through 18 fractional digits inclusive as a UI
limit. Keep `Asset.decimals` a canonical unsigned string on the wire. Compare
its magnitude before exponentiation. Reject missing or malformed metadata and
disable amount entry and review for unsupported precision, including fee assets.
Never round or assume a default. This limit sets no live protocol parameter.

## Command coverage

Each branch of `Request` and `Success` identifies the command and its arguments
or result. Required `idempotencyKey` identifies writes. The inventory describes
each function's purpose and negative outcomes.

| Group | Reads | Writes | Additional checks |
| --- | ---: | ---: | --- |
| Startup and discovery | 5 | 0 | Distinguish unsupported and unreachable networks. |
| Wallet and holdings | 5 | 4 | Withhold locked data. Bind allowance to account and spender. |
| Sync and resources | 2 | 2 | Offer `ensure_artifacts` only for user-triggered preparation. |
| Execution and reconciliation | 5 | 6 | Check quote, authorization, approval terms and allowed transitions. |
| Contacts and preferences | 2 | 4 | Check wallet context and revision before replacement or deletion. |
| **Total** | **19** | **16** | **35 commands** |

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
| Lost creation response without operation ID | Call `list_operations` with original scope, `filters.kind = creationKey`, `filters.key` set to the original key, limit 1 and no cursor. |
| `found` | Reuse the returned operation. Requery its current status. |
| `unresolved`, timeout, missing receipt or wrong result branch | Block another attempt. Empty history, amount and timestamps cannot establish failure. |
| `notAccepted` | Require an existing definitive rejection that prevents late acceptance. Start a new attempt only with new consent and key. |
| Known operation or transaction | Read `get_operation` and related transactions. Refresh balances and allowance. Never repeat an uncertain broadcast. |
| Other writes | Refresh the affected record. Keep uncertain writes blocked. Replay only the same key and payload after reconciliation permits it. |

The browse filter accepts only `page`. The creation-key filter accepts only lookup
results. Mock receipts survive until reset or loss of the service instance. Clear
private client state on lock. On return reload scoped records. The mock service must
block conflicting work while unresolved even if the client lost its key. Before
native writes, agree and test durable receipts, retention and authenticated recovery
across restart. Never persist private requests in the WebView.

On expiry, block submission and invalidate authorization. For known unbroadcast
work require confirmed cancellation and refreshed reservations before a new quote,
consent and creation key. Keep earlier approval transactions visible and recheck
allowance. Resolve any possible payment broadcast before offering replacement.

## Notifications and errors

Sync, preparation, proof and submission return an accepted or current snapshot
without waiting for finality. The channel handle supplies correlation. Report only
stage, sequence and optional measured percent. Dispose listeners even if registration
finishes after unmount. Ignore stale progress. Closing a channel never cancels work.

Target `wallet-refresh` events to the main window. Send only a `Refresh` topic,
tag and version. Coalesce hints and requery through commands. Mask private views
on a possible lock. Recheck on resume even if no event arrived.

Use the closed error code, message key and retry hint for local user guidance.
Never display raw transport errors. Treat malformed replies or timeouts after a
write as uncertain. No automatic write retries. Keep payloads out of logs, telemetry,
traces, screenshots, progress, events and crash reports.

## Compatibility and handoff

Generate TS types, standalone validators and the command reference from the schema.
Check names, arguments, write flags and results against the inventory. Reject drift.
Validate the same fixtures in Rust using local references and format checks before
serde deserialization. Use tagged enums, explicit renames, denied unknown fields and
omission of absent fields. Require exact JSON-value round trips. Test cross-message
correlation, ownership, expiry and state guards separately.

On breaking changes bump the version, regenerate outputs, update adapters and Rust
mappings, and rerun parity fixtures together. Record unavailable native handlers
as unverified in the Rust handoff.
