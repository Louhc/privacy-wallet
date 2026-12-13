# Privacy Wallet Rust handoff

The [wire schema](../specs/001-privacy-wallet-frontend/contracts/ipc-schema.json)
defines serialized messages. The [function inventory](../specs/001-privacy-wallet-frontend/backend-functions.md)
and [message rules](../specs/001-privacy-wallet-frontend/contracts/README.md)
describe their behavior. Regenerate only the section between the markers below.
Keep dated entries in chronological order.

## Command reference

<!-- BEGIN GENERATED IPC REFERENCE -->
IPC `0.3.0` covers 38 commands. A trailing `?` marks an optional field.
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
| Write | `select_public_account(scope, interaction)` | `Account` |
| Read | `get_public_balances(scope, accountId, spender?)` | `PublicBalances` |
| Read | `get_private_balances(scope)` | `PrivateBalances` |
| Write | `start_sync(scope, action?)` | `Sync` |
| Read | `get_sync_status(scope)` | `Sync` |
| Read | `get_artifact_status(resourceRef)` | `Artifact` |
| Write | `ensure_artifacts(resourceRef)` | `Artifact` |
| Write | `prepare_shield(scope, accountId, interaction)` | `ShieldPreparation` |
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
| Read | `list_pending_requests(context, page)` | `Page<PendingRequest>` |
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


## 2026-12-13 - Phase 5 partial: Execution records, prepared fixtures, and query handlers (T056-T064)

No interface changes. IPC `0.2.0` remains authoritative and the generated
35-command reference block above is unchanged with zero drift.

- **Quote and operation record obligations (T060-T062)**: Implemented mock quote
  builders/validators (`src/backend/mock/quotes.ts`), authoritative operation
  snapshot records (`src/backend/mock/operations.ts`), and deterministic prepared
  proving, unknown-outcome, empty-transaction, multi-transaction, replacement, and
  reversed examples (`src/backend/mock/fixtures/operations.ts`). Future Rust Core
  handlers MUST:
  - Validate canonical unsigned integer units, positive payment amounts, tagged
    public/private destination compatibility, chain matching, conditional Shield
    approval terms, UTC `expiresAt`, exact integer net proceeds, and scoped common
    plus operation-specific proof resources for private spending.
  - Maintain authoritative `Operation` snapshots with monotonic numeric revisions,
    zero-or-more deduplicated `transactionIds`, scoped `reserved` values, explicit
    `allowedNext`, authorization state, optional `progress` (omitted when absent),
    and UTC `updatedAt`.
- **Transaction history and operation query obligations (T063-T064)**: Implemented
  mock `list_transactions`, `get_transaction` (`src/backend/mock/transactions.ts`),
  and `list_operations` (`src/backend/mock/operation-queries.ts`) wired into
  `MockWalletService` with operation scope resolution for write authorization.
  Future Rust Core handlers MUST:
  - Enforce caller ownership, lock state, supported chain, and `view` permission
    on `list_operations`, `list_transactions`, and `get_transaction`, plus
    cross-scope denial when filtering by another wallet/chain's `operationId`.
  - Support zero, one, or multiple independent transactions per operation, omit
    absent `hash`/`confirmations`/`replacementId` fields, preserve original
    records as `replaced` with `replacementId` pointing to the successor, and
    allow newer authoritative `reversed` revisions to supersede `confirmed`.
  - Match `list_operations` result branches strictly to `filters.kind` (`page` for
    `browse`; `found | unresolved | notAccepted` for `creationKey`), require
    `page.limit === 1` with omitted `cursor` on `creationKey` lookup, return
    `found` with the latest authoritative snapshot, return `notAccepted` ONLY when
    an existing definitive failure receipt prevents late acceptance, and return
    `unresolved` for pending, unresolved, cross-scope, or missing receipts (never
    inferring failure from empty history).
- **Unverified handlers and remaining Phase 5 work**: All 35 real native service
  handlers remain unverified (only the `unavailable` `get_app_health` and
  `get_capabilities` probes exist in `src-tauri`). `T065-T074` remain open, so
  `T056-T059` remain in expected TDD red state for unimplemented execution/recovery
  commands and shared UI. Real service, cryptography, and on-chain checks remain
  Out of Scope.

## 2026-12-13 — Phase 5 partial (T065–T068, T071–T073)

IPC 0.2.0 is unchanged. Contract checks, generated drift, Rust mappings and shell
unit tests passed. Browser regressions passed. The mock and client tests now
cover T056–T059, including receipt loss and cancellation during balance reads.
The desktop build and interactive WebView2 checks were not run in this increment.
All 35 live service handlers remain unverified. Real custody, signing, proofs and
chain settlement are out of scope.

- Bind the full quote to current service terms and one accepted operation.
  Record the scoped receipt atomically. Recheck authority on replay and after
  any delay. A missing receipt cannot establish rejection.
- Revalidate expiry, current spender, linked signer, allowance, proof resources,
  exact funds, reservations and method at each applicable transition. A confirmed
  approval stays separate from the deposit. Preserve unknown broadcast holds.
- Keep invalidated operations visible. Confirm termination before releasing
  reservations. Require fresh scoped reads, new terms and new consent before
  replacement. Return newer reversals even after completion.
- The 60-second demo estimate and mock conflict grouping are simulation choices.
  Native timing, durable receipts and recovery across restarts remain unverified.
  Phase 5 review, status and execution controls (T069, T070, T074) remain open.


## 2026-12-13 — Phase 5 shared payment UI (T069–T070, T074)

No interface changes. IPC 0.2.0 and the generated 35-command reference block remain
unchanged. Contract generation, Rust mappings and desktop shell checks were Not Run
in this frontend-only increment.

- `PaymentReview` displays the bound network, exact asset amount and base units,
  tagged destination, itemized fee assets, net proceeds, UTC expiry, conditional
  approval terms and method-specific risk content. Material changes invalidate prior
  consent in the presented review flow.
- `OperationStatus` renders only service operation states and progress, omits a
  percentage when none was measured, keeps pending deposits distinct from spendable
  balances, and reports transaction history independently of operation state.
- `ExecutionControls` requires service-offered transitions, an exact unexpired current
  quote, current network/method/action capabilities, unlocked permissions, readiness,
  and no conflicting pending action. Sample authorization remains explicit. These are
  client gates; Rust Core must independently enforce the same authority and binding.
- All 35 live native service handlers remain unverified. Real service, cryptography
  and on-chain evidence remain Out of Scope.

## 2026-12-13 — RAILGUN frontend requirements revision

No active interface change. IPC 0.2.0 and the two unavailable probes remain
in place. Preserve the existing T075–T080 delivery. The [planned migration](../specs/001-privacy-wallet-frontend/backend-functions.md#planned-railgun-service-contract)
is a Phase 6A obligation for 001. Its proposed IPC 0.3.0 covers service-owned
protected interactions, payer selection, Shield preparation, receive and eligibility,
whole-input holds, fee attribution, authorization purposes and restart recovery.

Final handoff requires a tested [unchanged production bundle](../specs/001-privacy-wallet-frontend/quickstart.md#5-unchanged-production-frontend)
with schema and asset hashes. A later approved Rust service must integrate using
that artifact and version. Keep simulated responses outside production. No new
handler, grant, live service, cryptography or on-chain behavior was verified here.


## 2026-12-13 — Phase 6 completion: Shield (T075–T080)

No interface changes. IPC `0.2.0` and the generated 35-command reference block remain unchanged with zero drift. No Rust mapping, shell command, permission or package changed; Rust and interactive WebView2 checks were Not Run in this frontend/mock checkpoint.

- `approve_operation_token` must independently verify caller, lock, current `approve` and Shield permissions, linked account/signer, operation ownership and offered transition, exact reviewed account/asset/spender/units consent, current spender, quote terms and expiry. Identical keyed replay returns the original logical outcome; changed consent or duplicate effects are rejected.
- Approval and deposit are distinct transactions. Inclusion, pending, declined, failed and unknown approval states never authorize a deposit. A deposit requires a confirmed approval followed by a fresh sufficient allowance for the same wallet/chain/account/asset/spender, then the shared authorization and explicit submission guards. Submission rechecks those terms and current allowance again.
- Unknown outcomes retain conflicting-write blocks and no inferred allowance or private deposit. The client rereads the known operation without repeating the write. Operation revisions are stored and monotonic; an unchanged read must not fabricate a newer revision. Unavailable balance reads may render an operation with unavailable holdings, but cannot complete reconciliation until authoritative balance reads finish.
- Future Rust handlers must preserve pending versus spendable private balances and independent approval/deposit histories. Sample authorization and all demo fixtures remain outside production. All 35 real native service handlers remain unverified. Real service, cryptography and on-chain evidence remain Out of Scope. Phase 6A owns the planned IPC and RAILGUN compatibility migration.


## 2026-12-13 — Phase 6A contract migration and transport alignment (T125–T127)

T125 and T126 artifacts were already present from other agents when T127 resumed.
Their final migrated state was verified; their pre-migration failing runs were
not reproduced. IPC `0.3.0` is aligned across the authoritative schema, shared
corpus, typed client, both adapters and closed Rust serde mappings. The generated
38-command reference above has zero drift and its earlier history is preserved.
T128–T134 remain open.

- **T125 shared corpus**: `messages.json` contains 120 accepted and 76 rejected
  messages covering protected/sample interactions, separate signing authorities,
  universal/restricted addresses, account selection, Shield preparation,
  eligibility, whole-input holds, fee/debit terms, scanned receipts and pre-ID
  recovery. TypeScript schema/adapter tests and Rust fixture tests use the same
  corpus. Old versions, cross-mode calls, malformed messages and secret-bearing
  fields are rejected. The initial pre-migration red run was Not Run in this session.
- **T126 authoritative migration**: The single schema, service inventory, message
  guide, data model and PowerShell checker now define 38 commands (20 reads and
  18 keyed writes). Generated TypeScript types, standalone Ajv validators and the
  generated handoff reference derive from that schema with zero drift. No parallel
  schema or new native permission was introduced.
- **T127 client boundary**: `BackendClient` includes `select_public_account`,
  `prepare_shield` and `list_pending_requests`. Request/result correlation covers
  `recoveryRef`, and optional-spender public balances preserve omitted allowance
  fields. Sample interactions are tagged explicitly; protected and sample modes
  cannot be substituted.
- **T127 Rust mappings**: `src-tauri/src/contract.rs` maps every IPC `0.3.0`
  branch with explicit tags, denied unknown fields, omitted absent fields and null
  rejection. All 120 accepted shared fixtures round-trip to exactly the same JSON
  value. Boxing large enum payloads changes only Rust memory layout, not serialization.
- Probe versions are `0.3.0`. The shell still registers only `get_app_health`
  and `get_capabilities`; their responses remain unavailable and command grants
  are unchanged. No native wallet handler or live permission was added.
- Verification: Pass for `npm run contracts:check`, `npm run test:contract`,
  `npm run test:setup`, `npm test`, `npm run lint`, `npm run typecheck`, both
  frontend builds, `cargo fmt -- --check`, locked MSVC Clippy with warnings denied,
  and locked `cargo test`. Browser E2E and interactive WebView2 launch were Not Run.
- All native wallet service handlers beyond the two compatibility probes remain
  unverified. Real service, cryptography and on-chain evidence remain Out of Scope.


## 2026-12-13 — Phase 6A protected lifecycle and receiving (T128–T129)

No interface changes. IPC `0.3.0`, the generated 38-command reference, both
adapters, Rust serde mappings, shell probes and command grants are unchanged.
The work adds frontend session/UI behavior and fictitious mock counterparts only.

- **Protected interactions**: Native capability gates expose create, full/view-only
  restore, unlock and public account selection only when the corresponding protected
  service capabilities and wallet permissions exist. Protected create is full-only.
  Pending/interrupted onboarding retains only the opaque interaction reference for
  explicit resume; declined/interrupted unlock leaves the wallet locked. No credential
  or recovery-material field is introduced. Simulated demo signing remains separate
  and does not enable the existing sample execution controls in native builds.
- **Fresh state and stale callbacks**: Onboarding completions are bound to the current
  onboarding query. Wallet, account and selection callbacks are bound to the current
  wallet/chain generation. Lock, switch, disconnect and resume invalidate them and
  clear account/private views. Account selection and disconnect are followed by fresh
  wallet-list, wallet and public-account reads; the returned association alone is not
  treated as the refreshed UI state.
- **Receive and authority separation**: Universal and chain-restricted private receive
  addresses are displayed in full with their applicability. Copy is explicit and gated
  by current receive permission. Public signer availability is displayed independently
  of private-spending permission; a linked signer grants neither wallet permission nor
  private-spending authority.
- **Rust service obligations**: Real handlers must own every protected dialog and all
  secret material, validate mode/capability/wallet permissions on each call, return
  minimized locked snapshots, preserve interaction-reference correlation without
  treating it as authority, and supply authoritative wallet/account revisions for the
  frontend's fresh reads. These obligations were already present in IPC 0.3.0 and the
  service inventory; no new handler is claimed here.
- **Verification**: Pass for all 23 Vitest files, lint, typecheck, setup/import checks,
  generated drift, both frontend builds and all 26 Chromium tests. The new independent
  native lifecycle responder passed 8/8 scenarios at both viewports. Native bundle
  inspection found no demo-onboarding or mock markers. Rust checks and interactive
  WebView2 launch were Not Run because no Rust/shell files changed in this increment.
  Every real native wallet handler beyond the two unavailable compatibility probes
  remains unverified. Real service, cryptography and on-chain evidence remain Out of Scope.


## 2026-12-13 — Phase 6A eligibility and holdings convergence (T130–T131)

No interface changes. IPC `0.3.0`, the generated 38-command reference, both
adapters, Rust serde mappings, shell probes and command grants are unchanged.
This increment implements the existing eligibility and optional-spender contract
in the fictitious service, session and shared holdings controls.

- **Eligibility authority**: Rust Core must report disjoint `spendable`,
  `incoming`, `pendingDeposit`, `reserved` and `ineligible` buckets. Per-reason
  entries explain non-spendable value without adding to totals. Unknown,
  unavailable, checking or degraded eligibility cannot authorize reservations or
  private spending, regardless of scan height or verified artifacts.
- **Recovery**: `start_sync(scope, action?)` must accept only currently declared
  `supportedActions` and current retry permission. Scan recovery, eligibility
  refresh and proof retry are independent. Accepted eligibility recovery reports
  `checking`; it does not fabricate readiness or change scan height.
- **Identity and stale consent**: Equal token symbols remain scoped by chain,
  asset ID and token contract. A changed `deploymentId` invalidates Shield and
  private-spend consent even when chain, spender and resource versions are
  unchanged. Native handlers must recheck deployment independently at execution.
- **Public reads without Shield configuration**: Omitting `spender` returns gas
  and public token balances with no allowance fields. A missing Shield spender
  disables only spender-dependent paths and does not make gas unavailable.
- **Verification**: Pass for the three focused holdings/discovery suites, all 23
  Vitest files, lint, typecheck, setup/generated-drift checks, both frontend
  builds and all 26 Chromium tests. Rust checks and interactive WebView2 launch
  were Not Run because no Rust or shell files changed. Every real native wallet
  handler beyond the two unavailable compatibility probes remains unverified.
  Real service, cryptography and on-chain evidence remain Out of Scope.


## 2026-12-13 — Phase 6A shared execution, quote terms, and Shield convergence (T132–T134)

**Interface changes**: None. No wire schema, generated TypeScript message/validator,
command inventory, Rust `serde` mapping, command registration or window capability grant
changed in T132–T134. This checkpoint implements the existing IPC `0.3.0` quote, debit,
authorization, Shield preparation, attribution and receipt-deduplication rules in the
fictitious mock service and shared frontend controls.

- **Quote terms, per-source debits and ceilings**: Rust Core must bind `deploymentId`,
  `amountMode` (`fundingTotal` vs `recipientNet`), `broadcaster` (`broadcasterId`,
  `feeRecipient`, `feeAssetId`), `gasTerms` (estimate vs `maxGasCeiling`, plus separate
  approval gas terms never charged again at deposit), `fees` (`payer`, `treatment`,
  optional `maxValue` and `recipient`), `debits` by funding source and asset, and
  optional `senderVisibility`, `estimatedHolds` and `expectedChange`. Never subtract
  `additional` fees from `net` by token equality, never assume fees are gas-only, and
  never double-charge `included` fees. Validate every funding source and asset against
  its ceiling and invalidate consent/authorization on changed deployment, broadcaster,
  fee recipient, fee asset, spender, payer or expiry.
- **Whole-input holds and purpose-specific authorization**: Private spending holds in
  `Operation.reserved` represent whole eligible inputs (including separate fee inputs)
  and may exceed the exact debit. `authorize_operation` must enforce `nextPurpose`
  (`privateSpend` vs `publicSign`) and strict `protected` vs `sample` mode matching:
  Shield requires `publicSign` only (`privateSpend: "notRequired"`), Broadcaster requires
  `privateSpend` only (`publicSign: "notRequired"`), and Self-Relay requires both
  `privateSpend` and a separate `publicSign`.
- **Shield preparation and attribution**: When `Account.shieldPreparation === "required"`,
  Rust Core must block Shield quoting/execution until explicit `prepare_shield`
  (`purpose: "shieldPreparation"`) succeeds, returning status and optional opaque
  `interactionRef` with zero secret material; refusal (`declined`) or interruption
  (`pending`/`interrupted`) must leave preparation required and approve no payment.
  Shield must classify `beneficiary` (`self` vs `external`) from wallet address ownership:
  only destination-owning wallets credit deposits, external third-party Shield must never
  increase the payer's private balances or expose recipient balances/eligibility, and
  `attributionId` must deduplicate duplicate and reordered local vs scanned receipts
  without double-counting or regressing newer stages.
- **Verification**: Pass for all 23 Vitest files (including T132/T133/T134 unit,
  component and contract suites), `lint`, `typecheck`, `test:setup`, `contracts:check`,
  `test:contract`, both frontend builds, `dist/native` isolation scan, and all 30
  Playwright Chromium checks (including all five original Shield cases, third-party
  Shield and independent native protected Shield preparation + `publicSign`). Rust
  mappings and interactive WebView2 launch were Not Run (no Rust or shell files changed).
  Every real native wallet handler beyond the two unavailable compatibility probes
  remains unverified; private spend execution (`start_proving`) stays blocked until
  Phase 7; real service, cryptography and on-chain evidence remain Out of Scope.



## 2026-12-13 — Phase 7 private spend service transitions (T081, T084)

**Interface changes**: None. IPC `0.3.0`, the generated 38-command reference block above,
both adapters, Rust `serde` mappings, shell probes, and window capability grants are
unchanged. This increment implements the existing IPC `0.3.0` `start_proving`, whole-input
reservation, spending-authorization-before-proof, and settlement/change-eligibility rules
in the fictitious mock service (`src/backend/mock/{spend,private-balances,operations,submission,execution,quote-guards,service}.ts`).

- **Spending authorization before proving**: Newly created `transfer` and `unshield`
  operations start with `allowedNext: ["authorize", "cancel", "refresh"]` and
  `authorization.nextPurpose: "privateSpend"`. Rust Core must reject `start_proving`
  and reserve zero inputs until `privateSpend` is `granted`. Declined spending
  authorization must remove `prove`/`submit` from `allowedNext` and reserve nothing.
- **Atomic whole-input reservations and unavailable change**: `start_proving` must
  atomically reserve complete eligible inputs across all private debit assets (both
  payment asset and any separate broadcaster fee asset) while keeping note identities,
  Merkle paths, and nullifiers strictly internal. Competing spends cannot double-reserve
  held inputs, and failure on any asset must leave all other assets unreserved. Expected
  change remains unavailable across proving, submission, and ineligible settlement until
  the service explicitly reports it eligible.
- **Method separation and in-proof revalidation**: After proving completes, `broadcaster`
  advances directly to `ready` (`publicSign: "notRequired"`, working without a linked
  public signer), whereas `selfRelay` advances to `awaitingAuthorization` with
  `nextPurpose: "publicSign"` and blocks `submit_operation` until public signing is
  separately granted. Expiry, removed/changed method, changed broadcaster/fee terms,
  changed deployment, or degraded PPOI/sync/resources during proof must stop before
  submission without silent method fallback and retain whole-input holds until confirmed
  stop without broadcast. Uncertain broadcasts must retain all payment and fee holds even
  after quote expiry and reject cancellation.
- **Verification**: Pass for `tests/unit/private-spend.test.ts`, all 24 Vitest files,
  `lint`, `typecheck`, `test:setup`, `contracts:check`, and both frontend builds.
  Browser E2E, Rust mappings, and interactive WebView2 launch were Not Run (no UI, E2E,
  Rust, or shell files changed in T081/T084). Every real native wallet handler beyond the
  two unavailable compatibility probes remains unverified. Real service, cryptography,
  and on-chain checks remain Out of Scope.



## 2026-12-13 — Phase 7 private payment UI and proof observation (T082–T083, T085–T089)

**Interface changes**: None. IPC `0.3.0`, the generated 38-command reference block,
both adapters, Rust `serde` mappings, shell probes and window capability grants are
unchanged. This increment consumes the existing estimate/create/ensure-artifacts/
authorize/start-proving/submit/cancel/read contracts in shared React controls and the
fictitious demo service.

- **Submission and disclosure**: The service must supply currently permitted methods,
  fee assets and sender-visibility choices. Broadcaster review identifies the submitting
  party, fee token and recipient and discloses possible request-metadata exposure without
  requiring a linked public signer. Self-Relay review identifies the linked public payer
  and requires separate `publicSign` after proof. Neither path may claim anonymity or
  silently substitute another method. Changed method, destination, payer, visibility,
  deployment or fee terms invalidate the old quote and consent.
- **Address and readiness authority**: The WebView submits manual address text plus the
  selected universal/restricted scope but performs no address decoding. Rust Core must
  validate encoding, kind, chain applicability, exact asset/amount, private payment and
  fee balances, public gas/signing requirements, permissions, sync/PPOI eligibility and
  every common plus quote-specific resource before each sensitive transition.
- **Proof and observations**: `start_proving` remains a keyed write offered only after
  `privateSpend` is granted. Progress is advisory and ordered only within its channel;
  stage and sequence remain meaningful without a measured percentage. Dismissing the
  proof view detaches observation without cancelling backend work. Reconciliation rereads
  the authoritative operation, whole-input holds, expected change and transactions.
- **Execution authority**: The UI follows `allowedNext` and never infers proof completion,
  change eligibility, submission or finality. Self-Relay `publicSign` is distinct from
  `privateSpend`; Broadcaster must not request it. Expiry or changed terms during proof
  requires fresh review and retains uncertain holds until the service confirms stop
  without broadcast.
- **Verification**: Pass for all 24 Vitest files, lint, typecheck, setup/import checks,
  generated drift, both frontend builds and all 38 Chromium checks at both viewports,
  including all four payment/method combinations and the Story 4 negative journeys. Rust
  mappings and interactive WebView2 launch were Not Run because no Rust or shell files
  changed. Every real native payment handler beyond the two unavailable compatibility
  probes remains unverified. Real service, cryptography and on-chain evidence remain
  Out of Scope.


## 2026-12-13 — Phase 8 activity, progress observation, and cold-restart recovery (T090–T095)

**Interface changes**: None. IPC `0.3.0`, the generated 38-command reference block above,
both adapters, Rust `serde` mappings, shell probes and window capability grants are
unchanged. This checkpoint implements the existing IPC `0.3.0` activity browsing,
independent scanned record, progress channel and cold-restart `list_pending_requests` /
`recoveryRef` recovery rules in the fictitious mock service and shared frontend modules.

- **Authenticated cold-restart rediscovery**: Immediately upon wallet unlock or unlocked
  wallet selection, the frontend issues `list_pending_requests` (`context.kind = "wallet"`)
  and blocks conflicting payment writes fail-closed until discovery succeeds and every
  active (`pending`, `unresolved`, `interrupted`) `PendingRequest` is reconciled. Rust Core
  must durably persist unresolved pre-ID writes and their `blockedScope` holds across
  process restarts, return caller- and wallet-authorized `PendingRequest` items without
  echoing `idempotencyKey` or private payloads, reject competing `estimate_operation` /
  `create_operation` calls while overlapping pre-ID holds exist, and deny cross-wallet,
  cross-caller, and onboarding-to-wallet `recoveryRef` resolution with `denied`.
- **Authoritative resolution and no missing-record retries**: `list_operations` with
  `filters.kind = "recoveryRef"` (enforcing `limit = 1` and omitted `cursor`) must return
  `notAccepted` only when a durable definitive rejection prevents late acceptance, `found`
  when resolved to an authoritative operation in the same scope, and `unresolved` when
  pending, uncertain, or missing. The frontend never infers failure from an empty page or
  missing record.
- **Independent scanned records, change vs income, and reversals**: `list_transactions`
  and `get_transaction` must surface independent `source = "scanned"` `receive` and
  `change` records without requiring or fabricating a local `operationId`. `change` outputs
  must never be credited or classified as income. Authoritative reversals of scanned
  receipts or operation transactions must advance numeric `revision`, supersede prior
  confirmation, and deduct reversed receipt credits from `get_private_balances` atomically
  before emitting `operations` / `balances` refresh notices.
- **Progress observation and atomic notifications**: Progress frames are ordered strictly
  within the active channel; detaching observation or dismissing a stalled proof view must
  never cancel backend work, and returning re-reads `get_operation`. Rust Core must commit
  write receipts and state transitions atomically before emitting `wallet-refresh` events
  so listeners never observe transient pre-commit receipts.
- **Verification**: Pass for all 26 Vitest files (`tests/unit/recovery.test.ts`,
  `tests/component/activity.test.tsx`, `tests/component/recovery-foundation.test.tsx`, and
  all existing unit/component/contract suites), `lint`, `typecheck`, `test:setup`,
  `contracts:check`, `test:contract`, both frontend builds, case-sensitive `dist/native`
  isolation scan, and all 46 Playwright Chromium tests across 1280×800 and 800×600
  (including demo `us5-recovery.spec.ts` and independent native cold-restart
  `native-recovery.spec.ts`). Rust mappings and interactive WebView2 launch were Not Run
  because no Rust or shell files changed. Every real native wallet handler beyond the two
  unavailable compatibility probes remains unverified. Real service, cryptography and
  on-chain evidence remain Out of Scope.



## 2026-12-13 — Phase 9 contacts and preferences (T096–T106)

**Interface changes**: None. IPC `0.3.0`, the generated 38-command reference block above,
both adapters, Rust `serde` mappings, shell probes and window capability grants are unchanged.
This checkpoint implements the existing contact/settings contracts in the fictitious mock service
and shared frontend modules.

- **Contact ownership and validation**: `list_contacts`, keyed `create_contact`, `update_contact`
  and `delete_contact` require caller/wallet ownership, unlocked state and current `contacts`
  permission. Rust Core must validate nonblank labels, complete public/private address encoding,
  universal versus restricted applicability, supported chains and unique typed destinations on
  every write. Updates replace all editable values and require the current numeric revision;
  deletion requires `context.expectedRevision`. Conflicts return a safe error and preserve the
  last confirmed record for reload. Pagination remains scoped, bounded and cursor-checked.
- **Settings replacement and authority**: `get_settings` and keyed `update_settings` are
  wallet-scoped and revision-checked. Rust Core must accept only currently supported available
  networks and methods, preserve the last confirmed settings on rejection, validate positive
  `autoLockSeconds` decimal strings without lossy amount handling, and clear `preferredMethod`
  when omitted from full replacement. Preferences grant no network, signing, spending or
  submission authority. Confirmed network changes invalidate old frontend scopes/drafts;
  automatic locking remains service-clock authoritative.
- **Copied destinations and consent**: Contact selection copies a compatible typed `Destination`
  into the payment intent. Rust Core must revalidate that copied address and token/network intent
  at estimate and every sensitive transition. Later contact edits or deletion must not mutate an
  existing quote or reviewed intent; only a user-selected payment change requires fresh review.
- **Verification**: Pass for all 27 Vitest files, lint, typecheck, setup/import checks,
  generated drift, IPC contract checks, both frontend builds, native demo/mock isolation scan,
  10 repeated Story 6 browser runs and all 48 Chromium tests across 1280×800 and 800×600. Rust
  mappings and interactive WebView2 launch were Not Run because no Rust or shell files changed.
  Every real native contact/settings handler beyond the two unavailable compatibility probes
  remains unverified. Real service, cryptography and on-chain evidence remain Out of Scope.
