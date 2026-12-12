# Privacy Wallet Constitution

## Core Principles

### I. Frontend isolation

Use Tauri v2, React, TypeScript and Vite. Business code MUST use only `BackendClient`
for backend access. No mode branches or direct storage, fixture or Tauri API access.
Select the adapter only when assembling the application.

- `MockAdapter` simulates state in browser memory using fictitious data only. It MUST
  never accept real secrets or access Tauri commands, live RPC or funds.
- `TauriIpcAdapter` handles only native IPC, conversion, validation and error mapping.
  Only it and necessary IPC infrastructure may import Tauri APIs. No localhost server.
- Wallet releases MUST select Tauri explicitly and exclude Mock debug controls.
  In Tauri mode, report missing runtime, backend, commands, required capabilities or
  version mismatches. Never silently fall back to Mock or assume success.

### II. IPC contracts

Both adapters MUST share one versioned contract. Pin the JSON Schema draft in
`contracts/ipc-schema.json`, the sole source for IPC data types. Generate TypeScript types
from it. Validate Mock requests and both adapters' responses at runtime. Test Rust
`serde` mappings against contract examples. Keep errors and documentation in sync.
Check compatibility at startup. Breaking changes MUST bump the contract version and
document compatibility.

Use `camelCase` JSON fields, explicit union tags, ISO 8601 UTC timestamps and opaque
pagination cursors. Distinguish absent fields, nulls and empty strings.

### III. Security

Rust Core owns keys, encrypted storage, Notes, sync, proving, artifacts and chain access.
The frontend MUST NOT implement cryptography or handle EOA private keys. Gate UI actions
on backend capabilities, never wallet type alone. Rust MUST independently check permissions,
lock and operation state, parameters, amounts and destinations on every sensitive command.
UI controls and environment variables cannot grant authority.

Enforce least privilege per window for commands, plugins and system access. Set a strict
CSP and restrict external navigation and new windows.

The WebView MUST NOT persist secrets or sensitive wallet data, even in query caches.
Exclude secrets and private payloads from logs, telemetry, crash reports, snapshots,
errors, events and progress messages. On backend lock, clear the wallet's sensitive state, caches
and forms. Reload from the backend on return and isolate data across wallets.

Confirm where recovery phrases may be entered or displayed. Disclose and minimize WebView
exposure. Never promise JavaScript memory erasure. Copy phrases only on explicit request
with a clipboard warning. Before confirmation, disclose Broadcaster metadata exposure or
Self-Relay account linkage as applicable. Never promise anonymity.

### IV. Data integrity

Encode chain and protocol integers, amounts in base units and integers beyond JavaScript's
safe range as decimal strings over IPC. Compute these values with exact integers only.
Respect token decimals. Distinguish public and private addresses. Scope
balances by chain and asset, and allowances also by spender. Never double-count balances
or treat pending or reserved amounts as spendable.

Rust MUST check quote expiry and parameter binding when creating and before submitting an operation.
Changed execution parameters require a new quote and confirmation.
An `Operation` may have zero or more independently tracked `Transaction` records.

### V. State recovery

Rust determines transitions, cancellation, Note reservations and finality, including
reversals after reorgs. RPC acceptance or inclusion alone cannot establish completion.
Keep reservations while broadcast is uncertain. Cancellation permits release only after
Rust confirms work stopped without broadcast.

State-changing commands MUST use idempotency keys. For a repeated key, return the same
result for the same request and reject different requests. Reconcile uncertain outcomes
before retrying.

Use Commands for authoritative reads and requests, Channels for progress and Events for
refresh notifications. Ignore duplicate or stale updates. Requery after interruption or
resume. Remove listeners without cancelling backend work.

## Development Rules

Active feature specifications, plans and tasks govern scope and delivery. Avoid
speculative abstractions. Flag unresolved security and protocol rules for
clarification. Never invent security or protocol defaults. Obtain user confirmation
for key security boundaries, signing responsibilities, major architectural disputes
and actions involving real funds or irreversible changes.

## Verification and Reporting

Every change MUST have appropriate automated tests. Acceptance requires passing lint,
type checks, tests and a production build. After each phase or feature, update task
status, execution records, verification results and Rust handoff documentation without
overwriting history. Identify unimplemented or unverified work. Record test mode and
outcome, using `Not Run`, `Failed` or `Out of Scope` as applicable. Separate Mock,
shell, contract, Rust, cryptographic and on-chain evidence. Mock results MUST NOT
count as real backend verification.

## Governance

Review feature specs, plans and changes against this constitution. Resolve and
document conflicts before implementation. Amendments MUST record rationale and impact
on active specs, plans, contracts and tests. Retain the ratification date and update
the amendment date. Increment MAJOR for incompatible changes or principle removals,
MINOR for additions or material expansions, and PATCH for nonsemantic clarifications.

**Version**: 1.0.0 | **Ratified**: 2026-12-12 | **Last Amended**: 2026-12-12
