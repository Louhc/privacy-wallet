# Privacy Wallet Rust handoff

The [wire schema](../specs/001-privacy-wallet-frontend/contracts/ipc-schema.json)
defines serialized messages. The [function inventory](../specs/001-privacy-wallet-frontend/backend-functions.md)
and [message rules](../specs/001-privacy-wallet-frontend/contracts/README.md)
describe their behavior. Regenerate only the section between the markers below.
Keep dated entries in chronological order.

## Command reference

<!-- BEGIN GENERATED IPC REFERENCE -->
IPC `0.2.0` covers 35 commands. A trailing `?` marks an optional field.
Writes require an envelope `idempotencyKey`. Any command can return `Failure`.

| Access | Command and arguments | Success result |
| --- | --- | --- |
| Read | `get_app_health()` | `status` |
| Read | `get_capabilities()` | `Capabilities` |
| Read | `list_networks(page)` | `Page<Network>` |
| Read | `get_network_status(chainId)` | `NetworkStatus` |
| Read | `list_assets(chainId, page)` | `Page<Asset>` |
| Read | `list_wallets(page)` | `Page<WalletSummary>` |
| Write | `create_wallet(setup)` | `Onboarded` |
| Write | `import_wallet(importChoice, scanOrigin?)` | `Onboarded` |
| Read | `get_wallet(walletId)` | `Wallet` |
| Write | `unlock_wallet(walletId, unlockInteraction)` | `Wallet` |
| Write | `lock_wallet(walletId)` | `kind, walletId, revision` |
| Read | `get_public_account(scope)` | `Account` |
| Read | `get_public_balances(scope, accountId, spender)` | `PublicBalances` |
| Read | `get_private_balances(scope)` | `PrivateBalances` |
| Write | `start_sync(scope)` | `Sync` |
| Read | `get_sync_status(scope)` | `Sync` |
| Read | `get_artifact_status(resourceRef)` | `Artifact` |
| Write | `ensure_artifacts(resourceRef)` | `Artifact` |
| Read | `estimate_operation(intent)` | `Quote` |
| Write | `create_operation(intent, confirmedQuote)` | `Operation` |
| Write | `approve_operation_token(operationId, approvalConsent)` | `Operation` |
| Write | `start_proving(operationId)` | `Operation` |
| Write | `authorize_operation(operationId, authorizationInteraction)` | `Operation` |
| Write | `submit_operation(operationId)` | `Operation` |
| Write | `cancel_operation(operationId)` | `Operation` |
| Read | `list_operations(scope, filters, page)` | `page/found/unresolved/notAccepted` |
| Read | `get_operation(operationId)` | `Operation` |
| Read | `list_transactions(scope, operationId?, page)` | `Page<Transaction>` |
| Read | `get_transaction(transactionId)` | `Transaction` |
| Read | `list_contacts(context, page)` | `Page<Contact>` |
| Write | `create_contact(context, contact)` | `Contact` |
| Write | `update_contact(context, contactId, changes)` | `Contact` |
| Write | `delete_contact(context, contactId)` | `contactId, deleted` |
| Read | `get_settings(context)` | `Settings` |
| Write | `update_settings(context, changes)` | `Settings` |
<!-- END GENERATED IPC REFERENCE -->

## 2026-12-12 — Design revision before Phase 1

- IPC 0.2.0 requires an exact version match. Update both transports and Rust
  mappings together. The previous network status shape is incompatible.
- For available chains, return common proof requirements and the public
  spender when Shield is supported. Revalidate the spender, chain, resource
  scope and versions in the service. Recheck quote terms before submission.
- A sample wallet setup takes a sample ID and wallet type. Keep live credential
  handling disabled. The desktop display limit of 18 decimals is a UI decision.
- Own write receipts, deduplication and finality in the service. Enforce
  authorization on replay. Separate activity pages from creation-key lookup.
  Keep uncertain reservations and prior approvals until reconciled.
- All 35 native service handlers remain unverified. Rust mapping and shell
  tests are Not Run. Real custody, signing, proving, deployment, durable
  recovery policy and settlement remain Out of Scope pending separate review.

The [execution record](execution-record.md) separates contract checks from
runtime evidence.

## 2026-12-12 - Phase 1 setup (T001-T008)

No interface changes. IPC 0.2.0 remains authoritative. All 35 handlers are
unimplemented and unverified. The shell scaffold will register no wallet
commands. Rust mappings and runtime checks are Not Run at entry. T015 owns
publication of the generated reference.

### Phase 1 verification

- IPC 0.2.0 and all handler obligations are unchanged. The generator produced
  19 read and 16 write rows in memory. Standalone validator smoke checks passed.
  Full TypeScript generation remains unverified.
- The single main window targets the native output. A GNU compile with a local
  Wry override passed. The locked MSVC build failed during dependency resolution.
  WebView2 launch, permissions and Rust mappings are Not Run.
- All 35 wallet handlers remain unverified. No service, keys, signing, proofs or
  chain operations were introduced. See the [execution record](execution-record.md)
  for the remaining setup checks.

## 2026-12-12 - Phase 1 follow-up verification

No interface changes. IPC 0.2.0 remains authoritative, the generated reference
was not published, and all 35 native wallet handlers remain unimplemented and
unverified. T015 still owns generated repository outputs.

- The checked-in Cargo lock resolved Wry 0.55.0 directly. Locked GNU `cargo check`,
  `cargo test` and the `custom-protocol` check passed without a dependency patch.
- Locked MSVC verification is Not Run because no MSVC Rust or Visual Studio C++
  toolchain was detected. T007 remains open for that environment check.
- Full disposable TypeScript/Ajv/reference generation passed deterministic,
  drift, compilation and history-preservation checks. This changes no handler
  obligation and provides no native runtime evidence.
- WebView2 launch and shell permissions are Not Run. Rust mappings are Not Run.
  Real service, cryptography and on-chain checks remain Out of Scope.

## 2026-12-12 - Phase 1 MSVC completion

No interface changes. IPC 0.2.0 remains authoritative and all 35 native wallet
handlers remain unimplemented and unverified.

- Visual Studio Build Tools 2022 17.14.46 and stable Rust 1.100.1 for
  x86_64-pc-windows-msvc are installed. Locked MSVC Cargo tests passed with zero
  tests, and the locked `custom-protocol` check passed.
- `npm run tauri -- build --no-bundle` produced
  `src-tauri/target/release/privacy-wallet.exe` successfully.
- WebView2 interactive launch and command-permission checks are Not Run. Rust
  mappings and all native handler behavior remain Not Run. Real service,
  cryptography and on-chain checks remain Out of Scope.


## 2026-12-12 - Phase 2 contract, transports, and shell security (T009-T012, T015-T022)

No interface changes. IPC `0.2.0` remains authoritative, and the generated
35-command reference block above is synchronized with zero drift.

- **Rust contract parity (T011/T016)**: Implemented closed `serde` mappings in
  `src-tauri/src/contract.rs` with explicit renames, `deny_unknown_fields`,
  absent-field omission (`skip_serializing_if`), null rejection on optional
  fields, exact UTC/canonical-integer string preservation, and zero wallet
  business logic. Verified against the shared 95-accepted / 52-rejected corpus
  with Draft-07 `jsonschema` format checks and exact JSON-value round trips.
- **Native adapter and shell boundary (T021/T022)**: Implemented transport-only
  Tauri invocation (`{ request }`, optional `onProgress` channel, `wallet-refresh`
  listener disposal, and closed safe-error conversion without mock fallback) in
  `src/backend/native/client.ts`. Registered only `get_app_health` and
  `get_capabilities` in `src-tauri/src/lib.rs` and `src-tauri/build.rs`, granted
  only those two probes plus `core:event:allow-listen` / `core:event:allow-unlisten`
  to `main` in `src-tauri/capabilities/main.json` (`local: true`), denied new
  windows and external navigation in `WebviewWindowBuilder`, and tightened the
  packaged-asset CSP in `src-tauri/tauri.conf.json`.
- **Unverified handlers**: All 35 real native service handlers remain
  unverified. Only `get_app_health` (returns `status: "unavailable"`) and
  `get_capabilities` (returns `Failure { code: "unavailable" }`) exist as
  compatibility probes; the remaining 33 commands, including all 16 writes, are
  unregistered. WebView2 interactive shell smoke remains Not Run (T111). Real
  service, cryptography, and on-chain checks remain Out of Scope.


## 2026-12-12 - Phase 2 completion (T013, T014, T023-T029)

No interface changes. IPC `0.2.0` remains authoritative and the generated
35-command reference block above is unchanged with zero drift.

- **Entry composition and compatibility gating (T023/T024)**: Composed separate
  `src/app/demo.tsx` (mock adapter, sample interactions permitted) and
  `src/app/native.tsx` (native Tauri adapter, sample interactions disabled)
  entries over shared `src/app/App.tsx` and `src/ui/` views. Verified that
  missing runtime, non-`0.2.0` contract versions, and malformed replies fail
  visibly with disabled dependent controls and zero demo fallback.
- **Service-owned write receipt obligations (T028/T029)**: Implemented client
  in-memory write coordination (`src/backend/write-coordinator.ts`) and
  service-owned atomic receipt storage (`src/backend/mock/receipts.ts`) covering
  all 16 write commands. Any future Rust Core implementation MUST match these
  receipt semantics:
  - Scope receipts by caller + command/args (onboarding scope for
    `create_wallet`/`import_wallet`, wallet or wallet+chain/operation scope for
    wallet-bound writes), normalizing arguments deterministically while
    excluding delivery `requestId` and transport progress channels.
  - Independently verify caller ownership, lock state, capabilities, and action
    permissions on every replay before returning a recorded outcome.
  - Coalesce concurrent identical deliveries onto one execution and return the
    same logical outcome under each caller's current `requestId`.
  - Reject changed arguments or different commands reusing an existing key with
    `conflict` (`retry: "newReview"`).
  - Atomically reject conflicting writes with `conflict` (`retry: "reconcile"`)
    while an overlapping write is in flight or unresolved, even if the client
    lost its in-memory keys after lock or restart, without blocking protective
    `lock_wallet`.
- **Unverified handlers and runtime boundaries**: All 35 real native service
  handlers remain unverified (only the `unavailable` `get_app_health` and
  `get_capabilities` compatibility probes are registered in `src-tauri`).
  Browser E2E startup checks for native incompatible-version and malformed-reply
  used controlled Playwright shims against `dist/native/index.native.html`;
  interactive WebView2 shell smoke remains Not Run (T111). Real service,
  durable native receipt persistence across restart, cryptography, and on-chain
  execution remain Out of Scope.


## 2026-12-13 - Phase 3 User Story 1: Open and protect a wallet (T030-T040)

No interface changes. IPC `0.2.0` remains authoritative and the generated
35-command reference block above is unchanged with zero drift.

- **Wallet lifecycle mock reference behavior (T033/T034)**: Implemented in-memory
  mock handlers in `src/backend/mock/wallets.ts` and isolated sample fixtures in
  `src/backend/mock/fixtures/wallets.ts` for `list_wallets`, `create_wallet`,
  `import_wallet`, `get_wallet`, `unlock_wallet`, and `lock_wallet`. Any future
  Rust Core implementation MUST uphold these service obligations:
  - Enforce caller ownership on every wallet read, write, and write replay;
    return `WalletSummary` (`walletId`, `locked`, `revision`) from `list_wallets`
    with zero private details.
  - Minimize locked `get_wallet` and `lock_wallet` replies strictly to
    `{ kind: "locked", walletId, revision }` without addresses, permissions,
    `walletType`, or `accountId`.
  - Compute unlocked `allowed` actions from authoritative wallet permissions
    intersected with active capabilities; never infer authority from `walletType`.
  - Validate `import_wallet` optional `scanOrigin` against supported networks
    and valid canonical heights.
  - Enforce automatic lock on the service clock, advance the authoritative
    wallet revision, and emit a `wallet` `Refresh` hint without carrying
    private payloads.
  - Leave the wallet locked and revision unchanged on declined unlock, and
    enforce idempotency replay/conflict rules via service-owned write receipts.
- **Frontend session isolation and native unavailable view (T035-T040)**:
  Implemented mask-first transitions (`src/session/wallet-scope.ts`),
  centralized sensitive-view/draft cleanup and sentinel-safe formatting without
  claiming JavaScript memory erasure (`src/session/privacy.ts`), sample-only
  onboarding/switcher/lock UI (`src/features/onboarding/*`), and dedicated
  native unavailable/incompatible recovery UI (`src/app/NativeUnavailable.tsx`)
  with zero demo controls or mock imports in `dist/native`.
- **Unverified handlers**: All 35 real native service handlers remain unverified
  (only the `unavailable` `get_app_health` and `get_capabilities` probes exist
  in `src-tauri`). Mock lifecycle tests provide zero evidence of live custody,
  real secret handling, durable unlock policies, or WebView2 launch (T111).
  Real service, cryptography, and on-chain checks remain Out of Scope.


## 2026-12-13 - Phase 4 partial: Discovery, exact amounts, holdings, and readiness (T041-T052)

No interface changes. IPC `0.2.0` remains authoritative and the generated
35-command reference block above is unchanged with zero drift.

- **Discovery and configuration obligations (T047/T048)**: Implemented mock
  `list_networks`, `get_network_status`, and `list_assets` in
  `src/backend/mock/discovery.ts` and client discovery orchestration in
  `src/session/discovery.ts`. Future Rust Core handlers MUST:
  - Return only supported networks in `list_networks` and reject unsupported
    `chainId` requests in `get_network_status` and `list_assets` with
    `unsupported`.
  - Distinguish unreachable supported chains (`{ chainId, available: false }`
    with no configuration fields) from available chains carrying optional
    `height`, optional public `shieldSpender`, and required `proofResources`
    (empty array when there are no common requirements).
  - Emit `network` (and `resources` when proof requirements change) `Refresh`
    hints on configuration changes so the client invalidates stale allowance
    checks, proof readiness checks, and affected consent.
- **Public/private holdings and readiness obligations (T046/T050-T052)**:
  Implemented mock `get_public_account`, `get_public_balances`,
  `get_private_balances`, `start_sync`, `get_sync_status`,
  `get_artifact_status`, and `ensure_artifacts` in
  `src/backend/mock/{public-balances,private-balances,readiness}.ts` plus
  prepared 6/18-decimal fixtures in `src/backend/mock/fixtures/holdings.ts`.
  Future Rust Core handlers MUST:
  - Validate wallet ownership, lock state, `view`/`sync`/`prepare` permissions,
    linked public account association, chain-matching current `shieldSpender`,
    and distinct gas versus token/allowance keying by `(chainId, accountId, assetId, spender)`.
  - Report mutually exclusive private balance buckets (`spendable`, `incoming`,
    `pendingDeposit`, `reserved`) without double-counting operation reservations
    and return `unavailable` rather than fabricating zero balances when data is
    unavailable.
  - Treat only `Sync.stage === "ready"` and exact scoped
    `(scope, resourceId, version)` `Artifact.stage === "verified"` as ready,
    return accepted in-progress snapshots from `start_sync` / `ensure_artifacts`,
    enforce `capabilities.userPreparation` and service `canRetry` permissions,
    and emit optional measured `Progress` frames without fabricating percentages.
- **Desktop UI precision boundary (T049)**: Implemented exact integer/string
  amount parsing and formatting (`0`–`18` decimals inclusive, rejecting `19` and
  oversized metadata before any scaling) in `src/features/holdings/amounts.ts`.
- **Unverified handlers and remaining Phase 4 work**: All 35 real native
  service handlers remain unverified (only the `unavailable` `get_app_health`
  and `get_capabilities` probes exist in `src-tauri`). Story 2 UI components
  (`T053-T055`) remain open, so `T044` and `T045` remain in expected TDD red
  state. Real service, cryptography, and on-chain checks remain Out of Scope.


## 2026-12-13 - Phase 4 completion: Holdings and readiness UI (T053-T055)

No interface changes. IPC `0.2.0` remains authoritative and the generated
35-command reference block above is unchanged.

- **Frontend-only integration**: Added `HoldingsDashboard`, `ReadinessPanel`,
  and `ReadinessGate`, with scoped discovery and refresh wiring in `App.tsx`.
  All wallet data and recovery requests continue through the typed
  `BackendClient`; no native handler, wire field, or mock/native adapter contract
  changed.
- **Existing service obligations preserved**: The UI treats only authoritative
  `Sync.stage === "ready"` and exact required `Artifact.stage === "verified"`
  states as prerequisites, preserves separate allowance/gas/private buckets,
  and blocks review on unavailable data, unsupported precision, overspend, or
  missing current permissions. These are client gates and do not replace the
  Rust Core validation obligations recorded above.
- **Unverified handlers**: All 35 real native service handlers remain unverified
  (only the `unavailable` `get_app_health` and `get_capabilities` probes exist in
  `src-tauri`). Contract generation, Rust mappings, and interactive WebView2
  launch were Not Run in this UI-only checkpoint. Real service, cryptography,
  and on-chain checks remain Out of Scope.
