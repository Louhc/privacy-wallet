---

description: "Task list for Privacy Wallet Frontend implementation"
---

# Tasks: Privacy Wallet Frontend

**Input**: Design documents from `specs/001-privacy-wallet-frontend/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/ipc-schema.json`, `contracts/README.md`, `backend-functions.md`, `quickstart.md`, and `.specify/memory/constitution.md`

**Tests**: Included because the constitution requires appropriate automated tests for every change and the plan defines contract, unit, component, browser, Rust, and shell verification. Write each story's tests first and confirm they fail before its implementation.

**Organization**: Tasks are grouped by user story. Shared contract, transport, session, and UI infrastructure is foundational. Phase 5 implements common submission and recovery before any payment entry point is enabled. Each story can start from prepared state.

**Revision 2026-12-13** â€?Keep original IDs and evidence. Finish T075â€“T080 under
the original demo requirements. **Next run T125â€“T134 (Phase 6A) before T081.**
Then continue T081â€“T124 in dependency order and finish with T135â€“T137. The
added IDs cover FR-016â€?24 and SC-009â€?13. Do not infer order by sorting IDs.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel because it uses different files and has no dependency on another incomplete task.
- **[Story]**: US1â€“US6 identify the user story phase; Setup, Foundational, Shared execution and Polish tasks have no story label.
- All paths are relative to the repository root.

## Required at every checkpoint

Before closing **each phase**, update this checklist and append the environment,
commands, outcomes, limitations and outstanding work to `docs/execution-record.md`.
Update `docs/rust-handoff.md` with changed obligations and unverified handlers,
or record that the phase changed no interfaces. Preserve all earlier evidence
when regenerating the reference. Separate Mock, contract, shell, Rust mappings,
real service, cryptography and on-chain checks. Use Pass, Failed, Not Run or
Out of Scope. Never save wallet payloads. Record scaffold limitations explicitly.
Run relevant automated tests for every change. Final acceptance requires passing
lint, type checks, automated tests and production builds.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the pinned TypeScript/React/Vite/Tauri toolchain, separate entry builds, and verification tooling.

- [X] T001 Open the Phase 1 entries in `docs/execution-record.md` and `docs/rust-handoff.md` before toolchain work. Preserve the pre-implementation review and generated reference markers. Record environment, commands, modes, outcomes and gaps at every checkpoint.
- [X] T002 Create the Node 24 npm manifest with exact compatible React 19, strict TypeScript 6, Vite 8, Tauri 2, Ajv 8 standalone/formats, json-schema-to-typescript, Vitest, Testing Library, Playwright, and ESLint dependencies and scripts, then commit the resolved dependency graph in `package.json` and `package-lock.json`
- [X] T003 Configure strict TypeScript and distinct demo/native Vite entries and output directories for the single frontend project in `tsconfig.json`, `vite.config.ts`, `index.demo.html`, and `index.native.html`
- [X] T004 [P] Enforce client-only business imports, adapter-only native/mock imports, and composition-only adapter selection with ESLint boundaries in `eslint.config.js`
- [X] T005 [P] Configure Vitest and Testing Library with DOM cleanup and private-value-safe test output in `vitest.config.ts` and `tests/setup.ts`
- [X] T006 [P] Configure Playwright Chromium projects for 1280Ã—800 and 800Ã—600, fresh contexts, local-only serving, blocked external traffic/WebSockets, and disabled traces/screenshots/video in `playwright.config.ts`
- [X] T007 [P] Scaffold the minimal Tauri 2 Rust stable MSVC shell with a single bundled main window and locked Rust dependencies in `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/build.rs`, and `src-tauri/tauri.conf.json`
- [X] T008 [P] Implement deterministic generation of TypeScript wire types, standalone Ajv validators with formats, and the 35-command reference solely from `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` in `scripts/generate-contracts.mjs`. Replace only the marked reference block. Fail on absent or duplicate markers.

**Checkpoint**: Toolchain and separate demo/native builds are scaffolded; contract generation and all test runners are configured.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Build the single versioned client boundary, both adapters, authoritative session invalidation, safe errors, and shared accessible UI before story work.

**CRITICAL**: No user story implementation can begin until this phase is complete.

### Tests

- [X] T009 [P] Encode the schema's accepted and rejected Request, Success, Failure, Channel, and Refresh corpus, including absent/null fields, malformed UTC timestamps, noncanonical integers, extra fields, and all command branches, old versions, both network availability variants, absent spender, missing resource lists and malformed references in `tests/contract/fixtures/messages.json`
- [X] T010 [P] Add failing schema, 35-name inventory with exact argument names, optionality, result branches and inventory drift mutations, 19-read/16-write classification, generated-drift, history preservation on regeneration and request/result pairing checks in `tests/contract/schema.test.ts`
- [X] T011 [P] Add failing Rust schema-validation, tagged-serde, unknown-field, optional-field, and exact JSON round-trip checks using the shared corpus in `src-tauri/tests/contract_fixtures.rs`
- [X] T012 [P] Add failing adapter conformance checks for both directions, command/request/version/result correlation, malformed replies, safe errors, progress, refresh hints, and identical fixtures in `tests/contract/adapters.test.ts`
- [X] T013 [P] Add failing browser smoke checks for an offline labelled demo and native missing-runtime/incompatible-version/malformed-reply states with no demo substitution in `tests/e2e/startup.spec.ts`
- [X] T014 [P] Add failing receipt tests for concurrent deliveries, changed arguments, replay after lock, lost client keys and atomic rejection of conflicting writes in `tests/unit/receipts.test.ts`

### Implementation

- [X] T015 Run the generator and commit deterministic TypeScript types, precompiled validators, and the generated reference section only (preserve phase history) derived from `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` in `src/backend/generated/messages.ts`, `src/backend/generated/validators.ts`, and `docs/rust-handoff.md`
- [X] T016 Implement closed Rust serde mappings with explicit renames, denied unknown fields, omitted absent fields, UTC/canonical-integer preservation, and no wallet business logic in `src-tauri/src/contract.rs`
- [X] T017 [P] Define the typed `BackendClient` for all 35 commands plus progress/refresh observation without exposing either adapter, fixtures, browser storage, or native APIs in `src/backend/client.ts`
- [X] T018 [P] Implement standalone-validator dispatch, exact reply correlation, absent-versus-null handling, and closed safe-error mapping that excludes payloads and raw transport errors in `src/backend/validation.ts`
- [X] T019 Implement the in-memory mock command boundary with schema validation in both directions, caller/scope/lock/permission checks, authoritative service snapshots, `get_app_health`, `get_capabilities`, bounded opaque pagination, and no native/network access according to `data-model.md` `Page.cursor`, `Page.limit` in `src/backend/mock/service.ts`
- [X] T020 [P] Implement the controllable mock clock, deterministic dropped/delayed replies, progress channels, refresh notices, and reset-only record lifetime in `src/backend/mock/runtime.ts`
- [X] T021 [P] Implement native Tauri invocation using `{ request }`, optional transport-only progress channels, refresh listeners, validation, listener disposal, and safe conversion without fallback in `src/backend/native/client.ts`
- [X] T022 [P] Register only explicit native commands, grant them only to the main window, block remote capabilities/popups/external navigation, and enforce packaged-asset CSP without dynamic evaluation in `src-tauri/src/lib.rs`, `src-tauri/capabilities/main.json`, and `src-tauri/tauri.conf.json`
- [X] T023 Compose the demo and native entries by injecting exactly one adapter into the same shared views, with the mock graph reachable only from the demo entry in `src/app/demo.tsx`, `src/app/native.tsx`, and `src/app/App.tsx`
- [X] T024 Implement startup/reconnection health, exact contract-version, capability, network, action, method, signing, and sample-interaction gates that fail visibly without simulated success in `src/app/bootstrap.ts`
- [X] T025 Implement the session-scoped reducer with monotonic UI generations, selected wallet/network scope, immediate masking, and invalidation on switch/lock/disconnect/resume according to `data-model.md` `Session.generation`, `Session.selectedWallet`, `Session.chainId`, `Scope.walletId`, `Scope.chainId` in `src/session/reducer.ts`
- [X] T026 Implement numeric revision ordering, duplicate/stale snapshot rejection, equal-revision conflict refetch, per-query generations, progress-channel ordering, and refresh-on-return without cancelling work according to `data-model.md` `Progress.stage`, `Progress.sequence`, `Progress.percent` in `src/session/records.ts`
- [X] T027 [P] Implement the shared keyboard-accessible shell, visible focus, dialog focus management, and distinct loading/empty/unavailable/disabled/locked/error presentations in `src/ui/AppShell.tsx`, `src/ui/ReviewDialog.tsx`, and `src/ui/StatusView.tsx`
- [X] T028 Implement client-only in-memory key generation and request correlation, duplicate-click suppression, blocking of conflicting actions, masking on lock and no automatic retries. Defer all authoritative outcomes to the service in `src/backend/write-coordinator.ts`
- [X] T029 Implement service-owned atomic receipt storage for all 16 writes, including onboarding scope, ownership and permission checks on replay, concurrent coalescing, same logical result with current delivery ID, changed-payload conflicts and unresolved blocking even after client state loss according to `data-model.md` `WriteReceipt.scope`, `WriteReceipt.idempotencyKey`, `WriteReceipt.command`, `WriteReceipt.normalizedRequest`, `WriteReceipt.outcome` in `src/backend/mock/receipts.ts`

**Checkpoint**: Both transports pass contract fixtures with controlled results for handlers scheduled later, native absence is visible, the demo starts offline, and shared session/write/UI infrastructure is ready.

---

## Phase 3: User Story 1 - Open and protect a wallet (Priority: P1) â€?MVP

**Goal**: Let a new user create/import fictitious full or view-only wallets, switch scopes, and lock/unlock without exposing prior private state or implying real-wallet behavior.

**Independent Test**: Start a fresh offline demo, create a full sample, import a view-only sample, switch during an in-flight read, exercise permission changes and manual/timed lock, then verify old forms/private history stay hidden and an invented sentinel appears in no saved data, diagnostics, errors, events, or progress.

### Tests for User Story 1

- [X] T030 [P] [US1] Add failing mock lifecycle tests for sample-only create/import, full/view-only permissions, lock/unlock, permission refresh, auto-lock, stale replies, and replayed writes in `tests/unit/mock-wallet.test.ts`
- [X] T031 [P] [US1] Add failing component tests for no-secret onboarding, wallet switching, immediate masking, fresh unlock state, disallowed actions, unavailable real service, and sentinel-safe errors in `tests/component/wallet-lifecycle.test.tsx`
- [X] T032 [P] [US1] Add the failing independent Story 1 browser journey, including in-flight switching, timed lock, storage/diagnostic/event/progress sentinel scans, and narrow-window keyboard use in `tests/e2e/us1-wallet.spec.ts`

### Implementation for User Story 1

- [X] T033 [US1] Define two isolated fictitious full/view-only sample wallets, private addresses, lock revisions, allowed actions, and optional linked account IDs according to `data-model.md` `Wallet.kind`, `Wallet.walletId`, `Wallet.walletType`, `Wallet.revision`, `Wallet.allowed`, `Wallet.addresses`, `Wallet.accountId` in `src/backend/mock/fixtures/wallets.ts`
- [X] T034 [US1] Implement `list_wallets`, `create_wallet`, `import_wallet`, `get_wallet`, `unlock_wallet`, and `lock_wallet` with sample-choice validation, network-bound optional scan origin, service-clock auto-lock, locked-response minimization, current backend permissions, and authoritative revisions according to `data-model.md` `WalletSummary.walletId`, `WalletSummary.locked`, `WalletSummary.revision`, `Wallet.kind`, `Wallet.walletId`, `Wallet.walletType`, `Wallet.allowed`, `Wallet.addresses`, `Wallet.accountId`, `Wallet.revision`, `Sample.sampleId`, `Sample.walletType`, `Onboarded.walletId`, `Onboarded.next` in `src/backend/mock/wallets.ts`
- [X] T035 [US1] Implement switch/lock/disconnect/resume transitions that mask first, invalidate old generations and in-flight reads, dispose observations, reload current permissions, and reject stale replies according to `data-model.md` `Session.generation`, `Session.selectedWallet`, `Session.chainId`, `Wallet.revision` in `src/session/wallet-scope.ts`
- [X] T036 [P] [US1] Build visibly labelled sample-only create/import/unlock controls with full/view-only choices and no real credential or recovery-material fields in `src/features/onboarding/SampleOnboarding.tsx`
- [X] T037 [P] [US1] Build wallet selection and permission-driven action visibility that never infers authority from wallet type and clears private content before switching in `src/features/onboarding/WalletSwitcher.tsx`
- [X] T038 [P] [US1] Build manual and service-clock automatic lock controls that block pending continuations, hide drafts/quotes/errors/progress immediately, and require fresh reads after ambiguous replies in `src/features/onboarding/LockControls.tsx`
- [X] T039 [US1] Centralize sensitive-view/form/cache cleanup and sentinel-safe presentation without claiming JavaScript memory erasure or persisting request/private data in `src/session/privacy.ts`
- [X] T040 [P] [US1] Build the native unavailable/incompatible state with recovery guidance and dependent actions disabled while exposing no demo wallet controls in `src/app/NativeUnavailable.tsx`

**Checkpoint**: Story 1 passes independently across both wallet types, lock modes, stale responses, native failures, and privacy sentinel checks.

---

## Phase 4: User Story 2 - Know what can be spent (Priority: P1)

**Goal**: Present exact public/private holdings, mutually exclusive availability buckets, spender-specific allowance, gas, synchronization, and proof-resource readiness.

**Independent Test**: Open a prepared wallet with two assets of 6 and 18 decimals, 6 spendable + 2 incoming + 1 pending deposit + 1 reserved, separate public/gas balances, paused sync, and a missing verified resource; verify 10 tracked/6 spendable, exact smallest/large units, and actionable unavailable states.

### Tests for User Story 2

- [X] T041 [P] [US2] Add failing discovery tests for network/asset scoping, equal symbols across chains, missing precision, unsupported networks, bounded pages, unavailable chains, omitted or wrong-chain spenders, stale configuration, empty common requirements and scoped resource discovery before any quote in `tests/unit/discovery.test.ts`
- [X] T042 [P] [US2] Add failing exact amount tests for one base unit, `9007199254740993`, both demo precisions, accepted decimal counts 0 and 18, rejection of 19 and oversized metadata before scaling, zero/signs/exponential notation/excess fractional digits, and canonical unsigned serialization in `tests/unit/amounts.test.ts`
- [X] T043 [P] [US2] Add failing mock tests for nonoverlapping balance buckets, gas/public separation, spender/account/chain allowance binding, unavailable data, sync stages, verified resources, and recovery permission in `tests/unit/holdings.test.ts`
- [X] T044 [P] [US2] Add failing dashboard/readiness component tests for 10 tracked versus 6 spendable, overspend rejection, zero versus unavailable, and only supported recovery actions in `tests/component/holdings.test.tsx`
- [X] T045 [P] [US2] Add the failing independent Story 2 browser journey with both asset precisions, readiness failures/recovery, and keyboard-readable holdings in `tests/e2e/us2-holdings.spec.ts`

### Implementation for User Story 2

- [X] T046 [US2] Define one invented network, two fungible assets with 6/18 decimals, distinct gas, service-provided public spender and common proof resource versions, and prepared public/private/readiness states according to `data-model.md` `Asset.decimals` in `src/backend/mock/fixtures/holdings.ts`
- [X] T047 [US2] Implement paged `list_networks`, `list_assets` and `get_network_status` with supported versus unreachable outcomes, optional spender, required common proof list when available and refresh hints on changes according to `data-model.md` `Network.chainId`, `Network.label`, `Asset.chainId`, `Asset.assetId`, `Asset.symbol`, `Asset.decimals`, `NetworkStatus.chainId`, `NetworkStatus.available`, `NetworkStatus.height`, `NetworkStatus.shieldSpender`, `NetworkStatus.proofResources`, `ProofRequirement.resourceId`, `ProofRequirement.version` in `src/backend/mock/discovery.ts`
- [X] T048 [US2] Load networks, status and assets via BackendClient before allowance reads or proof checks. Match chains, scope each resource, disable affected actions on missing configuration and invalidate stale checks and affected consent on refresh, scope change or resume in `src/session/discovery.ts`
- [X] T049 [US2] Implement exact integer amount parsing/formatting and rejection outside 0â€?8 decimals before scaling without floating point or powers-of-ten number conversion according to `data-model.md` `Asset.decimals` in `src/features/holdings/amounts.ts`
- [X] T050 [P] [US2] Implement `get_public_account` and `get_public_balances` with account/signer checks, current network spender validation and chain/asset/spender-keyed gas, token, and allowance values according to `data-model.md` `Account.kind`, `Account.accountId`, `Account.address`, `Account.signerAvailable`, `PublicBalances.scope`, `PublicBalances.accountId`, `PublicBalances.spender`, `PublicBalances.gas`, `PublicBalances.tokens`, `PublicBalances.tokens[].balance`, `PublicBalances.tokens[].allowance`, `PublicBalances.revision`, `Value.chainId`, `Value.assetId`, `Value.units` in `src/backend/mock/public-balances.ts`
- [X] T051 [P] [US2] Implement `get_private_balances` with normalized exclusive buckets, unavailable-state preservation, atomic reservation helpers, and operation breakdowns that never add reservations twice according to `data-model.md` `PrivateBalances.scope`, `PrivateBalances.assets`, `PrivateBalances.assets[].assetId`, `PrivateBalances.assets[].spendable`, `PrivateBalances.assets[].incoming`, `PrivateBalances.assets[].pendingDeposit`, `PrivateBalances.assets[].reserved`, `PrivateBalances.revision`, `Reservation.operationId`, `Reservation.assetId`, `Reservation.units` in `src/backend/mock/private-balances.ts`
- [X] T052 [P] [US2] Implement `start_sync`, `get_sync_status`, `get_artifact_status`, and conditional `ensure_artifacts` with ready-only synchronization, scoped common resource checks before the first estimate and exact verified versions, measured optional progress, and retry permission according to `data-model.md` `Sync.scope`, `Sync.origin`, `Sync.current`, `Sync.target`, `Sync.stage`, `Sync.updatedAt`, `Sync.canRetry`, `Sync.revision`, `Resource.scope`, `Resource.resourceId`, `Resource.version`, `Artifact.resourceRef`, `Artifact.stage`, `Artifact.canRetry`, `Artifact.revision` in `src/backend/mock/readiness.ts`
- [X] T053 [US2] Build exact holdings and allowance displays that keep public/gas/spendable/incoming/pending/reserved values separate and expose reservation explanations in `src/features/holdings/HoldingsDashboard.tsx`
- [X] T054 [P] [US2] Build synchronization/resource readiness and recovery presentations that identify affected actions and reasons without treating ratios or downloads as readiness in `src/features/holdings/ReadinessPanel.tsx`
- [X] T055 [US2] Integrate exact amount entry and current permission/readiness gating so unsupported precision, overspend, unavailable balances, and unmet prerequisites block review in `src/features/holdings/ReadinessGate.tsx`

**Checkpoint**: Story 2 passes independently with exact precision, nonoverlapping balances, separate allowances/gas, and explicit readiness recovery.

---

## Phase 5: Shared execution and recovery

**Purpose**: Build quote review, transaction reads, service-owned outcomes, submission and recovery once for all payment kinds.

**Independent Test**: From prepared operations, browse and refresh activity through the client, lose a creation reply, reconcile by key, race cancellation against submission and process a newer reversal. Verify zero duplicate effects, false completions or early releases before enabling any payment form.

### Tests

- [X] T056 [P] Add failing quote/creation tests for full intent binding, exact fees/net/resources/expiry, changed or expired consent, one-effect keyed creation, and zero initial transactions, common plus quote-specific resources, stale configuration and pre-submit revalidation across all three flows in `tests/unit/execution.test.ts`
- [X] T057 [P] Add failing reconciliation tests for lost creation before ID arrival, delayed/unresolved/notAccepted lookup, same-key replay, changed-payload conflict, known-operation reread, and empty-history uncertainty in `tests/unit/reconciliation.test.ts`
- [X] T058 [P] Add failing transition tests for prepared snapshots on resume, cancellation versus submission, confirmed stop without broadcast, retained uncertain reservations, zero/one/multiple transactions, replacement, disappearance, stale notices, and reversal after completion in `tests/unit/recovery.test.ts`
- [X] T059 Add failing integration tests for lookup-filter mismatches, cancellation and reservation refresh before replacement, prior approval retention, and authoritative refresh of prepared operations before payment entry is enabled in `tests/component/recovery-foundation.test.tsx`

### Implementation

- [X] T060 Implement intent/quote creation records with exact canonical amounts, tagged destinations/methods, itemized fees, UTC expiry, approval terms, and scoped common and additional resource requirements for private spending according to `data-model.md` `Intent.kind`, `Intent.scope`, `Intent.assetId`, `Intent.units`, `Intent.destination`, `Intent.accountId`, `Intent.spender`, `Intent.method`, `Quote.quoteId`, `Quote.intent`, `Quote.expiresAt`, `Quote.fees`, `Quote.fees[].category`, `Quote.fees[].value`, `Quote.net`, `Quote.approval`, `Quote.resources`, `Approval.accountId`, `Approval.spender`, `Approval.assetId`, `Approval.units`, `Public.kind`, `Public.chainId`, `Public.value`, `Private.kind`, `Private.chainId`, `Private.value` in `src/backend/mock/quotes.ts`
- [X] T061 Implement authoritative operation snapshots with zero-or-more transaction IDs, reservations, allowed next actions, authorization, optional progress, and numeric revisions according to `data-model.md` `Operation.operationId`, `Operation.quote`, `Operation.revision`, `Operation.state`, `Operation.allowedNext`, `Operation.authorization`, `Operation.reserved`, `Operation.progress`, `Operation.updatedAt`, `Operation.transactionIds` in `src/backend/mock/operations.ts`
- [X] T062 Add deterministic prepared proving, unknown-outcome, empty-transaction, multi-transaction, replacement, and reversed examples with scoped reservations in `src/backend/mock/fixtures/operations.ts`
- [X] T063 Implement `list_transactions` and `get_transaction` with scoped, paged list reads and independent approval/deposit/transfer/withdrawal transaction histories with optional hashes/confirmations, successor links, preserved originals, and newer authoritative reversal according to `data-model.md` `Transaction.transactionId`, `Transaction.operationId`, `Transaction.scope`, `Transaction.role`, `Transaction.state`, `Transaction.hash`, `Transaction.confirmations`, `Transaction.replacementId`, `Transaction.revision` in `src/backend/mock/transactions.ts`
- [X] T064 Implement `list_operations` with paged browse and scoped creationKey lookup against the shared service receipts. Enforce limit 1 without cursor for lookup, found/unresolved/definitive notAccepted semantics and filter/result matching according to `data-model.md` `Lookup.kind`, `Lookup.operation` in `src/backend/mock/operation-queries.ts`
- [X] T065 Implement `estimate_operation` and keyed `create_operation` with current permission/readiness/balance checks, configured spender and verified quote-specific resource checks at creation, exact confirmed-quote binding, expiry checks, atomic receipt/operation acceptance, and no quote-only effects in `src/backend/mock/execution.ts`
- [X] T066 Implement quote expiry and material-change guards that invalidate consent/authorization, stop pre-submission advancement, require confirmed cancellation of unbroadcast work and refreshed reservations before replacement, resolve uncertain broadcasts first, retain prior approvals for review, and never release inferred-free reservations in `src/backend/mock/quote-guards.ts`
- [X] T067 Implement authoritative `get_operation` refresh, offered-only `cancel_operation`, confirmed-stop reservation release, unresolved broadcast retention, expiry review, and reversal superseding completion in `src/backend/mock/recovery.ts`
- [X] T068 Implement shared `authorize_operation` and `submit_operation` for Shield, Transfer and Unshield. Respect allowed transitions, sample-only authorization, current permissions, funds, gas, destinations, method, verified resources and unexpired bound terms. Require fresh sufficient allowance for Shield and confirmed approval if requested. Record distinct transactions and retain uncertain reservations in `src/backend/mock/submission.ts`
- [X] T069 [P] Build the shared payment review content for network, asset, exact amount, destination, itemized fee assets, net proceeds, expiry, approval terms, material-change reconsent and a slot for method-specific risk details in `src/features/payments/PaymentReview.tsx`
- [X] T070 [P] Build reusable operation status that shows actual service stages, optional measured percent, pending deposit availability, and separate transaction counts without inferring completion in `src/features/payments/OperationStatus.tsx`
- [X] T071 Integrate operation snapshots with private pending-deposit/reservation and public allowance refreshes after authoritative updates in `src/session/refresh.ts`
- [X] T072 Implement client quote expiry/change invalidation that prevents create/submit under stale consent and requires reconciliation of existing work before a new estimate and review in `src/features/payments/useQuote.ts`
- [X] T073 Connect shared client recovery to the write coordinator. Look up the original creation key before retry, block mismatched or unresolved results, require new consent and key after definitive rejection, reload known operations, transactions, balances and allowances and leave conflicting writes disabled in `src/session/recovery.ts`
- [X] T074 [P] Build shared explicit sample authorization and submission controls that disable conflicting actions and honor current `allowedNext`, capabilities, lock, permissions, readiness, and quote state in `src/features/payments/ExecutionControls.tsx`

**Checkpoint**: Pass prepared recovery and submission tests before exposing payments. The service owns all write receipts. Client lookups never infer failure from an empty page.

---

## Phase 6: User Story 3 - Move public tokens into the wallet (Priority: P1)

**Goal**: Shield an exact amount through review and consent, requesting a separate token approval only when the current spender-specific allowance is insufficient.

**Independent Test**: From a funded public sample account, run Shield with sufficient and insufficient allowance, then declined, failed, and uncertain approval; verify no unnecessary approval, no premature deposit, distinct transactions, and a fresh sufficient allowance check for the correct spender.

### Tests for User Story 3

- [X] T075 [P] [US3] Add failing Shield transition tests for sufficient/insufficient allowance, explicit approval consent, declined/failed/uncertain approval, confirmation wait, fresh allowance checks, and spender changes in `tests/unit/shield.test.ts`
- [X] T076 [P] [US3] Add failing Shield review/operation component tests for separate approval/deposit states, unavailable pending funds, precise review details, and unresolved-write disabling in `tests/component/shield.test.tsx`
- [X] T077 [P] [US3] Add the failing independent Story 3 offline browser journey for all five approval paths (sufficient, insufficient, declined, failed, uncertain), successful submission after fresh checks and changed-spender rejection in `tests/e2e/us3-shield.spec.ts`

### Implementation for User Story 3

- [X] T078 [US3] Implement Shield allowance gating and `approve_operation_token` with current spender, amount and expiry rechecks so approval and deposit are separate transactions and deposit waits for confirmed approval plus refreshed sufficient allowance for the same account/asset/spender in `src/backend/mock/shield.ts`
- [X] T079 [P] [US3] Build Shield amount/private-destination entry and validation using exact available public funds, gas, account association, permissions, and current spender in `src/features/payments/ShieldForm.tsx`
- [X] T080 [US3] Build the Shield flow connecting estimate, explicit review/consent, keyed creation, conditional approval consent, refreshed allowance, shared execution controls for authorization when required, explicit `submit_operation`, operation status, and safe negative paths in `src/features/payments/ShieldFlow.tsx`

**Checkpoint**: All five approval cases pass. Successful Shield uses shared submission and creates a separate deposit record only after fresh allowance validation.

---

## Phase 6A: RAILGUN service compatibility (after T080, before T081)

**Goal**: Close the gaps in the production desktop interface while retaining the
offline demo. Read [the migration](contracts/README.md#planned-migration-after-t080),
[service obligations](backend-functions.md#planned-railgun-service-contract) and
[state invariants](data-model.md#railgun-compatibility-after-t080). Inspect completed
Shield code and tests first. Reuse existing implementations and add missing coverage
only. This phase grants no live permissions.

### Contract migration Â· FR-016â€?24

- [X] T125 Add failing contract cases for protected vs sample interactions, separate signer scopes, universal and restricted addresses, account selection, Shield preparation, eligibility, full-input holds, fee terms, scanned receipts and pre-ID recovery in `tests/contract/schema.test.ts`, `tests/contract/adapters.test.ts`, `tests/contract/fixtures/messages.json` and `src-tauri/tests/contract_fixtures.rs`. Include denied cross-mode calls, old versions and malformed or secret-bearing fields. Record intended failures before migration.
- [X] T126 Migrate `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` and `backend-functions.md` together to IPC 0.3.0. Fold the planned changes into the field table, message guide and inventory. Update `contracts/check-contract.ps1`, coverage counts and drift tests. Run `npm run contracts:generate`. Preserve handoff history. Do not maintain a second schema.
- [X] T127 Align `src/backend/client.ts`, `validation.ts`, both adapters, `src-tauri/src/contract.rs` and probe versions with the new schema. Migrate affected existing fixtures and tests. Verify exact round trips, error mapping, progress, refresh and version rejection. Retain only the unavailable probes and existing grants. Run all contract and Rust checks before UI work.

### Desktop lifecycle and receiving Â· FR-017, FR-018, FR-024

- [X] T128 [US1] Add failing protected create, full/view-only restore, public account selection/removal, declined or interrupted unlock, stale callback, receive/copy and signer separation tests in `tests/component/wallet-lifecycle.test.tsx` and `tests/e2e/native-lifecycle.spec.ts`. Extend the transport approach from `tests/e2e/startup.spec.ts` in `tests/e2e/fixtures.ts` for independent fictitious native replies. No production hooks or mock imports in the native graph.
- [X] T129 [US1] Extend `src/app/bootstrap.ts`, `src/app/App.tsx`, `src/session/wallet-scope.ts` and `src/features/onboarding/` for capability-driven protected interactions, fresh account reads, safe interruption handling and receive address display/copy. Isolate sample controls in demo composition. Implement fictitious service counterparts in `src/backend/mock/`. Recheck permission revocation, lock and no-service behavior.

### Eligibility, quote terms and Shield convergence Â· FR-019â€?22, FR-024

- [X] T130 [US2] Add failing cases in `tests/unit/holdings.test.ts`, `tests/unit/discovery.test.ts` and `tests/component/holdings.test.tsx` for per-reason PPOI states, ready scan with no eligible funds, equal token symbols, changed deployment, gas without a spender and unavailable eligibility. Preserve the original 10-unit check.
- [X] T131 [US2] Extend `src/backend/mock/discovery.ts`, `private-balances.ts`, `public-balances.ts`, `readiness.ts`, `src/session/discovery.ts` and `src/features/holdings/` for scoped identities, authoritative eligibility, exclusive totals, recovery actions and invalidation of stale consent. Reuse the dashboard and readiness controls.
- [X] T132 [US3] Audit T075â€“T080 outcomes. Add missing failing cases for self vs third-party Shield, duplicate or reordered receipts, protected preparation, amounts by payer, mixed fee assets, changed fee recipient and purpose-specific consent in `tests/unit/shield.test.ts`, `tests/unit/execution.test.ts`, `tests/component/payment-shared.test.tsx` and `tests/e2e/us3-shield.spec.ts`.
- [X] T133 Extend `src/backend/mock/quotes.ts`, `execution.ts`, `quote-guards.ts`, `operations.ts`, `submission.ts` and `src/features/payments/` shared review and execution controls. Bind fee asset, broadcaster, recipient, gas ceiling and deployment. Check debits separately by source and asset. Remove assumptions of one sample authorization, fee subtraction by token equality, gas-only fees and holds equal to the requested amount.
- [X] T134 [US3] Close only verified Shield gaps in `src/backend/mock/shield.ts`, `submission.ts`, `private-balances.ts` and `src/features/payments/ShieldFlow.tsx`. Support explicit protected preparation when required, third-party attribution, self-receipt deduplication and no information leak to the payer. Re-run the five original cases plus T132, protected lifecycle, holdings and contract checks. Record remaining gaps explicitly.

**Checkpoint**: The migrated contract, lifecycle, receive, holdings and Shield
tests pass. Unsupported private execution remains blocked until Phase 7.
No production simulation, real credentials, live service or funds.

---

## Phase 7: User Story 4 - Send privately or withdraw publicly (Priority: P1)

**Goal**: Support private transfer and public withdrawal with exact review, readiness/funds/permission checks, explicit submission-method risks, proving, authorization, and submission.

**Independent Test**: From a synchronized funded full sample wallet, exercise private and public destinations with Broadcaster and Self-Relay; verify recipient/net/fees/privacy disclosures, reserved funds, actual proof stages, and rejection of wrong address types, unavailable methods, altered details, and expired quotes.

### Tests for User Story 4

- [X] T081 [P] [US4] Add failing tests for one 10-unit input paying 3, competing spends, separate fee inputs, unavailable change, PPOI, sync/resources, view-only denial despite a public signer, spending authorization before proof, self-relay signing, method and expiry rechecks during proof, and retained uncertain holds in `tests/unit/private-spend.test.ts`
- [X] T082 [P] [US4] Add failing review tests for universal/restricted and malformed destinations, per-source debit totals, recipient net, fee recipient/token selection, separate authorization purposes, sender visibility changes, Broadcaster metadata exposure, Self-Relay account linkage, no anonymity claim and no silent fallback in `tests/component/payment-review.test.tsx`
- [X] T083 [P] [US4] Add failing journeys for both flows and methods, wrong address type/network, unavailable method, insufficient funds/permissions or fee token, changed broadcaster/fees, declined spending authorization and pre-creation/during-proof expiry in `tests/e2e/us4-payments.spec.ts`

### Implementation for User Story 4

- [X] T084 [US4] Implement service transitions in `src/backend/mock/spend.ts`, `private-balances.ts`, `operations.ts`, `submission.ts` and `service.ts`. Reserve whole invented eligible inputs including fees atomically, bind spending authorization before proving and separate public self-relay signing from Broadcaster submission. Recheck eligibility, resources, scope, destination, fee terms, method and expiry. Keep change unavailable until eligible and retain uncertain holds. No real proving.
- [X] T085 [P] [US4] Build capability-driven submission and fee-token selection, public payer requirements, Broadcaster metadata and Self-Relay linkage disclosures in `src/features/payments/SubmissionMethod.tsx`. Allow eligible broadcaster payments without a linked public signer.
- [X] T086 [P] [US4] Build private-transfer/public-withdrawal forms with exact amounts, manual address entry, universal/restricted scope, safe service validation errors, asset identity, network, funds, fee and readiness checks in `src/features/payments/PaymentForm.tsx`. Keep address decoding in the service.
- [X] T087 [US4] Extend `src/features/payments/PaymentForm.tsx` and `PaymentReview.tsx` with the selected actor, metadata or linkage risk and recipient visibility of the sender address. Offer visibility choices only when supported and bind the selection to review. Reuse common fee and amount rendering.
- [X] T088 [P] [US4] Build proof progress with actual stage/sequence, optional measured percentage, keyboard-safe dismissal, and continued backend work after observation stops according to `data-model.md` `Progress.stage`, `Progress.sequence`, `Progress.percent` in `src/features/payments/ProofProgress.tsx`
- [X] T089 [US4] Integrate both payment flows with method-specific review, held inputs vs debits, expected change, spending authorization before proof, distinct public signing where offered, explicit submission and safe failures in `src/features/payments/PaymentFlow.tsx`. Drive next actions from the service. Reject unauthorized method/destination changes.

**Checkpoint**: Story 4 passes independently for both payment kinds and submission methods, including quote and negative-path guards.

---

## Phase 8: User Story 5 - Recover an interrupted operation (Priority: P1)

**Goal**: Reconcile uncertain writes, resume actual operation progress, cancel safely, and show independently changing transactions without duplicate payment or premature reservation release.

**Independent Test**: Open prepared proving, unknown-broadcast, and reversed operations; dismiss/resume progress, double-click, drop creation/submission replies, delay lookup, race cancellation, and deliver stale/newer notices while verifying one effect and authoritative history.

### Tests for User Story 5

- [X] T090 [P] [US5] Add failing tests for scanned receipts without local operations, change vs income, pre-ID holds after restart, denied cross-wallet resolution, empty/unavailable/locked states, independent transactions and keyboard navigation during stalled proof in `tests/component/activity.test.tsx` and `tests/unit/recovery.test.ts`
- [X] T091 [P] [US5] Add failing journeys for repeated clicks, lost replies, delayed lookup, detached observation, cancellation races, fresh UI with retained service state but no client key, and reversal of a scanned receipt in `tests/e2e/us5-recovery.spec.ts` and `tests/e2e/native-recovery.spec.ts`. Do not persist the demo to simulate a restart.

### Implementation for User Story 5

- [X] T092 [US5] Extend `src/backend/mock/transactions.ts`, `operation-queries.ts`, `recovery.ts` and `service.ts` with independent scanned records, authorized pending-request discovery and revisions. Build paged browsing with state filters, stable deduplication, empty/unavailable/locked states and actual operation stages in `src/features/activity/ActivityList.tsx`
- [X] T093 [P] [US5] Show operation details with quote/intent, recovery actions, reservations, progress, and zero/one/multiple transactions in `src/features/activity/OperationDetails.tsx`. Render independent receipts, fees, change and reversals without inventing an operation.
- [X] T094 [P] [US5] Implement progress observation that orders only within the current channel, ignores stale/duplicate notices, disposes late registrations on exit, and re-reads on return without cancelling work in `src/features/activity/useOperationProgress.ts`
- [X] T095 [US5] Connect `src/features/activity/Activity.tsx`, `src/session/recovery.ts`, `wallet-scope.ts` and `src/backend/write-coordinator.ts`. Rediscover outstanding work after authentication before enabling conflicting writes, including pre-ID uncertainty without a saved key. Refresh balances on receipts, cancellation, resumed proof, replacement and reversal. Never retry from a missing record.

**Checkpoint**: Story 5 passes independently with no duplicate effects, false completion, fabricated progress, or premature reservation release.

---

## Phase 9: User Story 6 - Reuse contacts and preferences (Priority: P2)

**Goal**: Manage wallet-scoped contacts and supported preferences while preserving address/network compatibility, reviewed destinations, current authority, and keyboard usability.

**Independent Test**: In a populated sample wallet at both window sizes, use only the keyboard to create/select/edit/delete a dual-address contact and change/reject preferences; verify reviewed payments remain unchanged and no values leak across wallets.

### Tests for User Story 6

- [X] T096 [P] [US6] Add failing contact/settings tests for nonblank labels, duplicate destinations, universal and restricted address applicability, malformed address rejection, revisions, full replacement, omitted preference clearing, supported choices, rejection preservation and wallet isolation in `tests/unit/contacts-settings.test.ts`
- [X] T097 [P] [US6] Add failing keyboard component tests for contact CRUD/selection, network/address-kind filtering, reviewed-destination immutability, auto-lock/method preferences, and unsupported-setting rejection in `tests/component/contacts-settings.test.tsx`
- [X] T098 [P] [US6] Add the failing independent Story 6 browser journey at 1280Ã—800 and 800Ã—600 with keyboard-only CRUD, payment selection, stale edits/deletion, and preference rejection in `tests/e2e/us6-contacts-preferences.spec.ts`

### Implementation for User Story 6

- [X] T099 [US6] Implement `list_contacts`, keyed `create_contact`, `update_contact`, and `delete_contact` with wallet ownership, current revisions, full editable values, nonblank labels, unique typed destinations, and conflict reloads according to `data-model.md` `Contact.contactId`, `Contact.label`, `Contact.destinations`, `Contact.revision` in `src/backend/mock/contacts.ts`
- [X] T100 [US6] Implement `get_settings` and keyed `update_settings` with wallet-scoped revisions, supported network/method choices, positive auto-lock values, omitted-preference clearing, and last-confirmed-value preservation according to `data-model.md` `Settings.network`, `Settings.autoLockSeconds`, `Settings.preferredMethod`, `Settings.revision` in `src/backend/mock/settings.ts`
- [X] T101 [P] [US6] Build the keyboard-accessible contact editor with label, tagged public/private destinations, network, validation, revision conflict review, and explicit delete confirmation in `src/features/contacts/ContactForm.tsx`
- [X] T102 [P] [US6] Build bounded contact browsing and create/edit/delete actions with visible focus, reachable narrow-window controls, and wallet-switch isolation in `src/features/contacts/ContactsPanel.tsx`
- [X] T103 [P] [US6] Build contact selection for private universal, private restricted and public addresses using service-validated applicability. Copy the compatible destination into the intent without mutable-contact lookups in `src/features/contacts/ContactPicker.tsx`
- [X] T104 [P] [US6] Build network, automatic-lock, and preferred-submission settings controls that display confirmed values or explicit rejection and never grant unavailable authority in `src/features/preferences/PreferencesForm.tsx`
- [X] T105 [US6] Integrate confirmed network/auto-lock/method settings with session rebinding, old-draft invalidation, service-clock locking, and capability-gated payment defaults in `src/session/preferences.ts`
- [X] T106 [US6] Preserve the copied reviewed payment destination and consent when its source contact is edited or deleted, requiring review only for a user-selected payment change in `src/features/payments/PaymentFlow.tsx`

**Checkpoint**: Story 6 passes independently at both sizes with compatible contact reuse, immutable reviewed destinations, supported preferences, and wallet isolation.

---

## Phase 10: Polish & Cross-Cutting Concerns

**Purpose**: Verify cross-story accessibility, privacy, pagination, release isolation, native behavior, acceptance evidence, and the Rust service handoff.

- [X] T107 [P] Add cross-story keyboard and dialog-focus acceptance checks for all six journeys at 1280Ã—800 and 800Ã—600, including scroll access and loading/empty/unavailable/disabled/locked/error states in `tests/e2e/accessibility.spec.ts`
- [X] T108 [P] Add 51-record pagination, duplicate/missing-item, stale-cursor, and wallet-switch isolation checks across applicable lists in `tests/e2e/pagination.spec.ts`
- [X] T109 [P] Add cross-story fictitious-sentinel scans of interface persistence, diagnostics, errors, progress, events, and disabled test artifacts after errors, locks, switches, and session close in `tests/e2e/privacy.spec.ts`
- [X] T110 [P] Implement production import-graph/bundle inspection that rejects mock fixtures, debug controls, native fallback, dynamic evaluation, and demo/native output crossover in `scripts/check-release-isolation.mjs`
- [X] T111 [P] Add Windows WebView2 shell smoke checks for development/built launch, missing/incompatible service, malformed replies, command permissions, blocked external navigation/popups, and no working demo controls in `tests/shell/native-smoke.test.ts`
- [X] T112 Verify the generated reference against the migrated inventory and append a review of every command, outcome, authorization purpose, capability, recovery, ownership, precision, expiry, listener and unverified handler obligation in `docs/rust-handoff.md`. Include a matrix linking FR-016â€?24 to messages, UI paths, Rust fixtures and desktop scenarios.
- [X] T113 Run the pre-freeze checks in `quickstart.md` sections 1â€? and all six independent demo journeys. Inspect both outputs and append exact results and outstanding gaps without raw wallet data to `docs/execution-record.md` and `docs/rust-handoff.md`. Reserve the final unchanged-bundle run for Phase 12.

**Checkpoint**: All six demo stories and both builds pass. Convergence and unchanged-bundle acceptance remain mandatory.

---

## Dependencies and execution order

| Phase | Tasks | Requires | Parallel work after prerequisites |
| --- | --- | --- | --- |
| 1 | T001â€“T008 | None | Tooling after manifest and entry configuration |
| 2 | T009â€“T029 | 1 | Fixture suites, then independent transports |
| 3 | T030â€“T040 | 2 | Lifecycle tests, then independent controls |
| 4 | T041â€“T055 | 2 with prepared wallet responses | Discovery tests, then scoped service handlers |
| 5 | T056â€“T074 | 3 and 4 | Independent test suites before shared implementation |
| 6 | T075â€“T080 | 5 | Shield tests before service and form |
| 6A | T125â€“T134 | 6 through T080 | Migration, then native lifecycle, eligibility and Shield convergence |
| 7 | T081â€“T089 | 6A through T134 | Method and destination controls after service checks |
| 8 | T090â€“T095 | 6A with prepared operations | Activity tests, then list, details and observers |
| 9 | T096â€“T106 | 6A for records, 7 for payment integration | Record tests, then contact and preference controls |
| 10 | T107â€“T113 | 1â€? including 6A | Cross-story checks before convergence |
| 11 | T114â€“T124 | 10 | Inspect existing code and address demonstrated gaps only |
| 12 | T135â€“T137 | 11 | Final production replay, freeze and backend handoff |

### Implementation strategy

- Complete Phases 1â€? for the wallet lifecycle MVP. Validate both wallet types,
  lock modes, switching, privacy and unavailable native service independently.
- Phase 4 can use controlled wallet responses while Phase 3 progresses. Integrate
  real demo selection and lock behavior before Phase 5.
- Write failing tests before each story implementation. Define fixtures and
  records before handlers, then connect views. Run [P] tasks concurrently only
  after their dependencies pass and when files do not overlap.
- Finish Phase 6 first. Apply Phase 6A before private payments, activity or
  contact work. Reconcile uncertain writes before retry. Block conflicting actions
  throughout. Serialize changes to shared service, session and routing files.
- Integrate contact selection only after the payment forms are ready. Finish
  with all six keyboard journeys, release checks and the Rust handoff.
- Run the privacy, permission, negative-path and precision checks applicable
  to each phase. Keep progress advisory and live execution disabled.
- Commit only when explicitly requested. Update task status only after the
  corresponding automated checks pass. Preserve the evidence at every checkpoint.

---

## Phase 11: Convergence

The original findings below are historical prompts for verification. Inspect
current tests and code before implementing any gap. Apply the migrated contract
and FR-017â€?24 throughout. Record existing coverage instead of duplicating it.

- [X] T114 Implement exact 0â€?8 decimal amount parsing/formatting, non-overlapping public/private/allowance/gas mock handlers, holdings dashboard, and tests (`T042`â€“`T046`, `T049`â€“`T051`, `T053`) per FR-005, FR-006, US2/AC1, US2/AC3, SC-003 (missing)
- [X] T115 Implement full network/asset discovery with config-change refresh hints, sync/artifact readiness handlers, client discovery gating, and readiness/recovery UI (`T041`, `T047`â€“`T048`, `T052`, `T054`â€“`T055`) per FR-007, US2/AC2, plan: discovery (partial)
- [X] T116 Implement allowance-gated Shield backend transitions (`approve_operation_token` + fresh spender allowance checks), Shield UI flow, and tests (`T075`â€“`T080`) per FR-008, FR-009, FR-010, US3/AC1â€“AC3, SC-001, SC-004 (missing)
- [X] T117 Implement shared quote binding/expiry/change guards, atomic reservations, proving/authorization/submission handlers, Broadcaster/Self-Relay disclosures, payment UI flows, and tests (`T056`, `T060`, `T065`â€“`T066`, `T068`â€“`T069`, `T072`, `T074`, `T081`â€“`T089`) per FR-008, FR-009, FR-011, US4/AC1â€“AC4, SC-001, SC-005 (missing)
- [X] T118 Implement authoritative operation/transaction/creation-key reconciliation/cancellation/reversal handlers, wire `operationScopeResolver` and refresh topics, build Activity/OperationDetails/progress observation UI, and add tests (`T057`â€“`T059`, `T061`â€“`T064`, `T067`, `T070`â€“`T071`, `T073`, `T090`â€“`T095`) per FR-012, FR-013, US5/AC1â€“AC4, SC-006 (partial)
- [X] T119 Implement wallet-scoped contacts and preferences mock handlers, keyboard-accessible CRUD/picker/settings UI, reviewed-destination immutability, and tests (`T096`â€“`T106`) per FR-014, US6/AC1â€“AC2 (missing)
- [X] T120 Add cross-story keyboard/dialog-focus (1280Ã—800 and 800Ã—600), 51-record pagination, and cross-story privacy sentinel E2E verification suites (`T107`â€“`T109`) per FR-015, SC-007, FR-004 (partial)
- [X] T121 Verify release isolation, Windows WebView2 smoke tests, the migrated Rust handoff and pre-freeze checks (`T110`â€“`T113`) per FR-002, FR-016, SC-008 and Constitution I. Close demonstrated gaps before the final production run.
- [X] T122 Defer `writeCoordinator.markReconciled` in `src/session/wallet-scope.ts` (`reconcileLockState`) until after `refreshWallets()` and `reloadSelectedWallet()` confirm the authoritative lock state per FR-004, FR-012 (partial)
- [X] T123 Add a bounded retry guard to equal-revision conflict refetch recursion in `src/session/wallet-scope.ts` (`reloadSelectedWallet`) per plan: T026 (partial)
- [X] T124 Review/justify or remove the unspecified "Rehearsal draft note" input in `src/features/onboarding/WalletSwitcher.tsx` once real payment and contact forms cover lock-clears-form behavior per US1/AC3 (unrequested)

---

## Phase 12: Unchanged production frontend and Rust handoff

**Goal**: Demonstrate SC-009â€?13 on the actual production bundle after all convergence fixes. See [final acceptance](quickstart.md#5-unchanged-production-frontend).

- [X] T135 Extend `tests/e2e/fixtures.ts` and `tests/e2e/native-railgun.spec.ts` with independent service profiles and negative controls. Exercise all six desktop stories, both sizes, both submission methods, self and third-party Shield, cold restart and SC-009â€?13. Verify named IPC requests, progress, refresh, denial and reconciliation. Demonstrate detection of a deliberately incompatible fixture. Fix any gaps with failing tests first.
- [X] T136 Implement `acceptance:native` (freeze and verify) and `package:frozen` in `scripts/check-native-compatibility.mjs`, `package.json` and a dedicated Tauri build override. Test that a changed, added or missing file, mismatched schema, skipped profile, skipped path or mock dependency fails the check. Hash all native assets before, between and after runs. Verify and package the retained artifact without rebuilding frontend assets or weakening shell safeguards.
- [X] T137 Run the complete [validation guide](quickstart.md) after the last fix. Preserve the exact native bundle as a release artifact, its file and schema digests, coverage matrix, verification command and results in the handoff. Append separate evidence to `docs/execution-record.md` and `docs/rust-handoff.md`. Leave this task open on any missing gate. No live-service claim.

**Checkpoint**: A conforming Rust service can replace the external test responder
for the agreed wallet scope using the accepted frontend artifact and IPC version.
Future live-service, cryptographic and on-chain checks remain separate.

---

## Phase 13: Convergence

- [X] T138 CRITICAL: Reject simulated or sample authority (`profile: "sample"`, `interactions: "simulated"`, `publicSigning: "simulated"`, `privateSpending: "simulated"`, `createSample`, or `importSample`) in `src/app/bootstrap.ts` (`runBootstrapCheck` and `evaluateCapabilityGates`) when `allowSampleInteractions` is `false`, returning `phase: "incompatible"` with `DISABLED_GATES` instead of `phase: "ready"`, and update `tests/unit/session-bootstrap.test.ts` plus desktop negative-control tests per Constitution I, FR-002, US1/AC4 (contradicts)
- [X] T139 Implement the unchanged production desktop dual-profile acceptance suite (`Profile A` full access, `Profile B` changed chain/deployment/equal-symbol contracts/resource versions/view-only restore/different-token broadcaster fee, negative controls, and deliberately incompatible fixture detection across 1280Ã—800 and 800Ã—600) in `tests/e2e/fixtures.ts` and `tests/e2e/native-railgun.spec.ts` (`T135`) per SC-009, SC-010, SC-011, SC-012, SC-013, FR-016 (missing)
- [X] T140 Implement `scripts/check-native-compatibility.mjs`, `acceptance:native` (`--freeze`/`--verify`), `package:frozen` in `package.json`, a dedicated Tauri build configuration override skipping `beforeBuildCommand` while preserving CSP/navigation/capability guards, and tamper-detection tests for changed/added/missing files, schema mismatch, skipped profiles/paths, and mock leaks (`T136`) per plan: Freeze boundary, SC-009, FR-016 (missing)
- [X] T141 Execute the complete `quickstart.md` Â§Â§1â€? validation gate after all convergence fixes, preserve the frozen native bundle and sorted SHA-256 manifest outside the source tree as a release artifact, and append separate verification evidence (file/schema digests, command versions, redacted outcomes, and `SC-009`â€“`SC-013` coverage matrix) to `docs/execution-record.md` and `docs/rust-handoff.md` (`T137`) per Constitution Verification and Reporting, SC-008, SC-009, SC-010, SC-011, SC-012, SC-013 (missing)
- [X] T142 Add universal versus chain-restricted applicability selection for manual private destinations in `src/features/payments/ShieldForm.tsx` and integrate compatible private contact selection in `src/features/payments/ShieldFlow.tsx` and `src/features/contacts/ContactPicker.tsx` (preserving immutable copied destinations on contact edit/delete) with unit/component regression tests per FR-018, FR-020, US3/AC4, US6/AC1, SC-010 (partial)
- [X] T143 Format native gas balances in `src/features/holdings/HoldingsDashboard.tsx` using `discovery.status.gasAsset` (validating 0â€?8 decimals before scaling) and display token identity (`assetId` / contract address) alongside `symbol` in public and private holdings tables so equal-symbol ERC-20 tokens on distinct contracts remain distinguishable, with component tests per FR-005, FR-006, FR-018, FR-024, SC-009 (partial)
- [X] T144 Synchronize `submission.accountId` in `src/features/payments/PaymentForm.tsx` when `method === "selfRelay"` and the linked public `account` resolves asynchronously or changes (invalidating active quotes/consent on payer change) so default `selfRelay` intents bind the explicit payer account, with component regression tests per FR-008, FR-021, US4/AC2, SC-005 (partial)
- [X] T145 Scope edited public and restricted private destination fields in `src/features/contacts/ContactForm.tsx` to their owning `chainId` (preserving destinations belonging to other networks) so editing a contact on one network never silently rebinds or drops another network's destinations, with component regression tests per FR-014, FR-018, US6/AC3 (partial)

---

## Phase 14: Convergence

- [X] T146 CRITICAL: Gate `<ContactPicker>` in `src/features/payments/PaymentFlow.tsx` on `permissions.has('contacts') && gates.canPerformAction('contacts')`, gate `<ReceiveAddresses>` visibility in `src/features/onboarding/WalletSwitcher.tsx` on `effectivePermissions.has('view') || effectivePermissions.has('receive')`, and clear `lastOnboarded` on `lock` and `disconnect` in `src/session/wallet-scope.ts` (`maskAndInvalidate`), with unit/component regression tests per Constitution III, FR-002, FR-003, FR-004, US1/AC2, US2/AC5 (contradicts)
- [X] T147 Validate `NetworkStatus.gasAsset.decimals` (0â€?8 canonical unsigned integer before scaling) and `gasAsset.chainId` in `src/session/discovery.ts`, `src/features/payments/ShieldForm.tsx`, `src/features/payments/PaymentForm.tsx`, `src/features/payments/SubmissionMethod.tsx`, `src/backend/mock/execution.ts`, and `src/backend/mock/quote-guards.ts` so unsupported or malformed gas precision blocks review, estimation, and execution for Shield and Self-Relay, with unit/component tests per FR-006, US2/AC3, Constitution IV, contracts/README.md: Discovery before review (partial)
- [X] T148 Eliminate `WriteCoordinator` deadlocks across payment and activity recovery by hoisting session-scoped `PaymentRecovery` above `PaymentFlow` in `src/app/App.tsx`, reconciling unresolved `start_proving` writes in `src/features/payments/PaymentFlow.tsx`, and reconciling unresolved or async `cancelling` `cancel_operation` writes in `src/features/activity/Activity.tsx` (verifying reserved holds are cleared and balances refreshed before `markReconciled`), with unit/component tests per FR-011, FR-012, FR-013, US5/AC1-AC3, SC-006, Constitution V (partial)
- [X] T149 Reconcile unresolved onboarding (`create_wallet`, `import_wallet` via `list_pending_requests` onboarding context) and `select_public_account` writes in `src/session/wallet-scope.ts` so `WriteCoordinator` holds clear after authoritative verification, and trigger scoped `HoldingsDashboard` refresh in `src/app/App.tsx` after `select_public_account` or `disconnect` completes without relying on push events, with unit/component tests per FR-012, FR-017, FR-024, US1/AC6, backend-functions.md: select_public_account and list_pending_requests (partial)
- [X] T150 Fix operation refresh and Shield reconciliation in `src/session/refresh.ts`, `src/backend/mock/submission.ts`, and `src/features/payments/ShieldFlow.tsx` to allow first-time self-Shield and external third-party Shield when `privateBalances.assets` omits `intent.assetId`, avoid stalling Shield reconciliation when `shieldSpender` is omitted or account disconnected, skip failing Broadcaster reconciliation on unavailable public balances, refresh Self-Relay public gas when `shieldSpender` is omitted, invalidate `ShieldFlow` quotes/consent on spender removal (`spender -> null`), and refresh `ShieldFlow` `account`/`publicBalances` on `balances` and `wallet` notices, with unit/component tests per FR-010, FR-020, FR-024, US3/AC4, SC-011 (partial)
- [X] T151 Harden private payment proving and `senderVisibility` guards in `src/features/payments/PaymentFlow.tsx`, `src/features/payments/PaymentForm.tsx`, `src/features/payments/PaymentReview.tsx`, `src/features/payments/useQuote.ts`, `src/backend/mock/execution.ts`, and `src/backend/mock/quote-guards.ts`: gate `"Start proof generation"` on matching unexpired quote, current `deploymentId`, and verified quote-specific resources; preserve monotonic channel sequence when `start_proving` resolves; always disclose private-transfer sender address visibility (even when choice is omitted), reject/invalidate disallowed or narrowed `senderVisibility` choices, and verify the linked Self-Relay public account in `useQuote` prerequisites, with unit/component tests per FR-009, FR-011, FR-021, US4/AC3, US4/AC8, SC-005, SC-012 (partial)
- [X] T152 Apply confirmed `settings.network` on wallet unlock and wallet switch in `src/app/App.tsx` and `src/session/reducer.ts`, pass `getCapabilities` to `createDiscoveryController` and filter default network selection by `gates.canUseNetwork` in `src/app/App.tsx`, reload preferences on `wallet-refresh` `topic: "settings"`, and add conflict-reload recovery in `src/session/preferences.ts` and `src/features/preferences/PreferencesForm.tsx`, with unit/component tests per FR-002, FR-014, FR-024, US6/AC2-AC3, T105 (partial)
- [X] T153 Disable `"Create contact"` in `src/features/contacts/ContactsPanel.tsx` while contacts status is `unavailable`, fix `reloadEditor()` to preserve pagination and locate contacts beyond page 1 (51+ contacts) without corrupting `nextCursor`, and guard overlapping `listContacts` reads with request tokens in `src/features/contacts/ContactsPanel.tsx` and `src/features/contacts/ContactPicker.tsx`, with component tests per FR-014, FR-015, T101-T102 (partial)
- [X] T154 Render `Artifact.unavailableReason` in `src/features/holdings/ReadinessPanel.tsx` (and preserve it in `setArtifactStateInStore` in `src/backend/mock/readiness.ts`), enforce revision monotonicity on page reloads and operation transaction loads in `src/features/activity/Activity.tsx`, reconcile `privateStore` balances when reversing a confirmed spend in `src/backend/mock/spend.ts` (`settlePrivateSpendInStore`), and align `provingOp` and `multiOp` authorization invariants in `src/backend/mock/fixtures/operations.ts` with `data-model.md`, with unit/component tests per FR-007, FR-013, FR-019, FR-022, FR-023, US2/AC2, US5/AC4-AC5, Constitution V (partial)
- [X] T155 Strengthen acceptance verification in `tests/e2e/native-railgun.spec.ts`, `tests/e2e/native-recovery.spec.ts`, `tests/e2e/accessibility.spec.ts`, and `tests/e2e/privacy.spec.ts`: exercise a filled transfer draft on cold restart so pre-ID hold blocking is non-vacuous, discard Context 1 before opening Context 2 in the cold-restart test, open `Activity` in Profile A, cover malformed/wrong-chain contact addresses and valid restricted payment addresses, assert computed visible focus and include US3 Shield in `accessibility.spec.ts`, and trigger a progress-emitting command in `privacy.spec.ts` per FR-004, FR-015, SC-007, SC-009, SC-013, quickstart.md Â§5 (partial)
- [X] T156 Remove demo-control wording from the empty-wallet hint in `src/features/onboarding/WalletSwitcher.tsx` and distinguish simulated/sample-authority incompatibility from IPC version mismatch in `src/app/NativeUnavailable.tsx`, with component tests per FR-001, FR-002, FR-017, US1/AC4 (partial)
- [X] T157 After completing `T146`â€“`T156`, execute the full `quickstart.md` Â§Â§1â€? validation gate (`build:demo`, `build`, `acceptance:native -- --freeze`, `acceptance:native -- --verify`, and `package:frozen`) to produce and verify the updated frozen native release artifact outside the source tree and append the new manifest digests and separated evidence to `docs/execution-record.md` and `docs/rust-handoff.md` per plan: Freeze boundary, SC-009, Constitution Verification and Reporting (partial)


---

## Phase 15: Convergence

- [X] T158 Clear `lastOnboarded`, `account`, `accountError`, `pendingRequests`, `pendingRequestsStatus`, `pendingRequestsError`, `onboardingError`, and detach active observations via `lifecycle.detachAll()` when `reloadSelectedWalletInternal` discovers `snapshot.kind === 'locked'` or `handleResume` encounters a locked wallet in `src/session/wallet-scope.ts`, with unit/component regression tests per US1/AC3, FR-004, SC-002, Constitution III (partial)
- [X] T159 Fix unresolved `create_wallet`, `import_wallet`, and `select_public_account` reconciliation in `src/session/wallet-scope.ts` (and avoid synchronous `LOCK_NOTICE` masking on mock `disconnect` in `src/backend/mock/service.ts`): inspect and sync `listPendingRequests` onboarding items, release `WriteCoordinator` holds when onboarding or account selection never reached the service (and surface blocked/suppressed feedback), and compare against the prior linked `accountId` so an unchanged account is not falsely verified on account change, with unit/component regression tests per FR-012, FR-017, US1/AC6, Constitution V (partial)
- [X] T160 Render a disabled `<option>` for an unsupported current `senderVisibility` value in `src/features/payments/PaymentForm.tsx` when `networkStatus.senderVisibility` narrows at runtime (including to a single option) so the user can change to a supported choice and unblock review, with component regression tests per US4/AC8, FR-021, FR-024 (partial)
- [X] T161 Gate `Approve exact amount` and `approveExactAmount()` in `src/features/payments/ShieldFlow.tsx` on a matching, unexpired `quote` and current `deploymentId` so expired or invalidated quotes stop pre-submission approval locally in the UI, with component regression tests per FR-009, US3/AC2, US4/AC3, Constitution IV (partial)
- [X] T162 Keep `ActivityList` (`src/features/activity/ActivityList.tsx`) rendering discovered `pendingRequests` and independent `scanned` transactions when `list_operations` fails with zero operations (using the inline operations error instead of an early full-view unavailable return), and clear previously attributed `pendingDeposit`/`incoming` balances in `src/backend/mock/private-balances.ts` (`receiptBucketForTransactionState`) and `src/backend/mock/service.ts` (`syncScannedReceiptBalances`) when a scanned receipt transitions to `dropped` or `failed`, with unit/component regression tests per US5/AC4, US5/AC5, FR-013, FR-023 (partial)
- [X] T163 After completing `T158`–`T162`, run the full `quickstart.md` §§1–5 validation gate (`lint`, `typecheck`, `contracts:check`, `test:setup`, `test:contract`, `test`, `build:demo`, `build`, `check:release-isolation`, `test:e2e`, `test:shell`, `cargo test`, `acceptance:native -- --freeze`, `acceptance:native -- --verify`, and `package:frozen`) and append exact tool versions, per-file/schema SHA-256 digests, separated verification statuses, and the `SC-009`–`SC-013` profile/viewport/story coverage matrix to `docs/execution-record.md` and `docs/rust-handoff.md` per Constitution Verification and Reporting, plan: Freeze boundary, SC-008, SC-009 (partial)
