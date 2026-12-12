---

description: "Task list for Privacy Wallet Frontend implementation"
---

# Tasks: Privacy Wallet Frontend

**Input**: Design documents from `/specs/001-privacy-wallet-frontend/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/ipc-schema.json`, `contracts/README.md`, `backend-functions.md`, `quickstart.md`, and `.specify/memory/constitution.md`

**Tests**: Included because the constitution requires appropriate automated tests for every change and the plan defines contract, unit, component, browser, Rust, and shell verification. Write each story's tests first and confirm they fail before its implementation.

**Organization**: Tasks are grouped by user story. Shared contract, transport, session, and UI infrastructure is foundational. US3 supplies the shared payment review and operation foundation used by US4 and US5; each story remains independently testable from prepared sample state.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel because it uses different files and has no dependency on another incomplete task.
- **[Story]**: US1–US6 identify the user story phase; Setup, Foundational, and Polish tasks have no story label.
- All paths are relative to the repository root.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the pinned TypeScript/React/Vite/Tauri toolchain, separate entry builds, and verification tooling.

- [ ] T001 Create the Node 24 npm manifest with exact compatible React 19, strict TypeScript 6, Vite 8, Tauri 2, Ajv 8 standalone/formats, json-schema-to-typescript, Vitest, Testing Library, Playwright, and ESLint dependencies and scripts, then commit the resolved dependency graph in `package.json` and `package-lock.json`
- [ ] T002 Configure strict TypeScript and distinct demo/native Vite entries and output directories for the single frontend project in `tsconfig.json`, `vite.config.ts`, `index.demo.html`, and `index.native.html`
- [ ] T003 [P] Enforce client-only business imports, adapter-only native/mock imports, and composition-only adapter selection with ESLint boundaries in `eslint.config.js`
- [ ] T004 [P] Configure Vitest and Testing Library with DOM cleanup and private-value-safe test output in `vitest.config.ts` and `tests/setup.ts`
- [ ] T005 [P] Configure Playwright Chromium projects for 1280×800 and 800×600, fresh contexts, local-only serving, blocked external traffic/WebSockets, and disabled traces/screenshots/video in `playwright.config.ts`
- [ ] T006 [P] Scaffold the minimal Tauri 2 Rust stable MSVC shell with a single bundled main window and locked Rust dependencies in `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/build.rs`, and `src-tauri/tauri.conf.json`
- [ ] T007 [P] Implement deterministic generation of TypeScript wire types, standalone Ajv validators with formats, and the 35-command reference solely from `contracts/ipc-schema.json` in `scripts/generate-contracts.mjs`

**Checkpoint**: Toolchain and separate demo/native builds are scaffolded; contract generation and all test runners are configured.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Build the single versioned client boundary, both adapters, authoritative session invalidation, safe errors, and shared accessible UI before story work.

**CRITICAL**: No user story implementation can begin until this phase is complete.

### Foundational tests

- [ ] T008 [P] Encode the schema's accepted and rejected Request, Success, Failure, Channel, and Refresh corpus, including absent/null fields, malformed UTC timestamps, noncanonical integers, extra fields, and all command branches in `tests/contract/fixtures/messages.json`
- [ ] T009 [P] Add failing schema, 35-name inventory, 19-read/16-write classification, generated-drift, and request/result pairing checks in `tests/contract/schema.test.ts`
- [ ] T010 [P] Add failing Rust schema-validation, tagged-serde, unknown-field, optional-field, and exact JSON round-trip checks using the shared corpus in `src-tauri/tests/contract_fixtures.rs`
- [ ] T011 [P] Add failing adapter conformance checks for both directions, command/request/version/result correlation, malformed replies, safe errors, progress, refresh hints, and identical fixtures in `tests/contract/adapters.test.ts`
- [ ] T012 [P] Add failing browser smoke checks for an offline labelled demo and native missing-runtime/incompatible-version/malformed-reply states with no demo substitution in `tests/e2e/startup.spec.ts`

### Foundational implementation

- [ ] T013 Run the generator and commit deterministic TypeScript types, precompiled validators, and initial command reference derived from `contracts/ipc-schema.json` in `src/backend/generated/messages.ts`, `src/backend/generated/validators.ts`, and `docs/rust-handoff.md`
- [ ] T014 Implement closed Rust serde mappings with explicit renames, denied unknown fields, omitted absent fields, UTC/canonical-integer preservation, and no wallet business logic in `src-tauri/src/contract.rs`
- [ ] T015 [P] Define the typed `BackendClient` for all 35 commands plus progress/refresh observation without exposing either adapter, fixtures, browser storage, or native APIs in `src/backend/client.ts`
- [ ] T016 [P] Implement standalone-validator dispatch, exact reply correlation, absent-versus-null handling, and closed safe-error mapping that excludes payloads and raw transport errors in `src/backend/validation.ts`
- [ ] T017 Implement the in-memory mock command boundary with schema validation in both directions, caller/scope/lock/permission checks, authoritative service snapshots, bounded opaque pagination, and no native/network access in `src/backend/mock/service.ts`
- [ ] T018 [P] Implement the controllable mock clock, deterministic dropped/delayed replies, progress channels, refresh notices, and reset-only record lifetime in `src/backend/mock/runtime.ts`
- [ ] T019 [P] Implement native Tauri invocation using `{ request }`, optional transport-only progress channels, refresh listeners, validation, listener disposal, and safe conversion without fallback in `src/backend/native/client.ts`
- [ ] T020 [P] Register only explicit native commands, grant them only to the main window, block remote capabilities/popups/external navigation, and enforce packaged-asset CSP without dynamic evaluation in `src-tauri/src/lib.rs`, `src-tauri/capabilities/main.json`, and `src-tauri/tauri.conf.json`
- [ ] T021 Compose the demo and native entries by injecting exactly one adapter into the same shared views, with the mock graph reachable only from the demo entry in `src/app/demo.tsx`, `src/app/native.tsx`, and `src/app/App.tsx`
- [ ] T022 Implement startup/reconnection health, exact contract-version, capability, network, action, method, signing, and sample-interaction gates that fail visibly without simulated success in `src/app/bootstrap.ts`
- [ ] T023 Implement the session-scoped reducer with monotonic UI generations, selected wallet/network scope, immediate masking, and invalidation on switch/lock/disconnect/resume according to `data-model.md` `Session.generation`, `Session.selectedWallet`, and `Session.chainId` in `src/session/reducer.ts`
- [ ] T024 Implement numeric revision ordering, duplicate/stale snapshot rejection, equal-revision conflict refetch, per-query generations, progress-channel ordering, and refresh-on-return without cancelling work in `src/session/records.ts`
- [ ] T025 [P] Implement the shared keyboard-accessible shell, visible focus, dialog focus management, and distinct loading/empty/unavailable/disabled/locked/error presentations in `src/ui/AppShell.tsx`, `src/ui/ReviewDialog.tsx`, and `src/ui/StatusView.tsx`
- [ ] T026 Implement scoped write keys, normalized-request equality, same-result replay, changed-request conflicts, unresolved-write blocking, creation-key reconciliation, and no automatic retry according to `data-model.md` `Write receipt.scope`, `Write receipt.idempotencyKey`, `Write receipt.command`, `Write receipt.normalizedRequest`, and `Write receipt.outcome` in `src/backend/write-coordinator.ts`

**Checkpoint**: Both adapters pass the same contract corpus, native absence is visible, the demo starts offline, and shared session/write/UI infrastructure is ready.

---

## Phase 3: User Story 1 - Open and protect a wallet (Priority: P1) — MVP

**Goal**: Let a new user create/import fictitious full or view-only wallets, switch scopes, and lock/unlock without exposing prior private state or implying real-wallet behavior.

**Independent Test**: Start a fresh offline demo, create a full sample, import a view-only sample, switch during an in-flight read, exercise permission changes and manual/timed lock, then verify old forms/private history stay hidden and an invented sentinel appears in no saved data, diagnostics, errors, events, or progress.

### Tests for User Story 1

- [ ] T027 [P] [US1] Add failing mock lifecycle tests for sample-only create/import, full/view-only permissions, lock/unlock, permission refresh, auto-lock, stale replies, and replayed writes in `tests/unit/mock-wallet.test.ts`
- [ ] T028 [P] [US1] Add failing component tests for no-secret onboarding, wallet switching, immediate masking, fresh unlock state, disallowed actions, unavailable real service, and sentinel-safe errors in `tests/component/wallet-lifecycle.test.tsx`
- [ ] T029 [P] [US1] Add the failing independent Story 1 browser journey, including in-flight switching, timed lock, storage/diagnostic/event/progress sentinel scans, and narrow-window keyboard use in `tests/e2e/us1-wallet.spec.ts`

### Implementation for User Story 1

- [ ] T030 [US1] Define two isolated fictitious full/view-only sample wallets, private addresses, lock revisions, allowed actions, and optional linked public accounts according to `data-model.md` `Wallet.walletId`, `Wallet.walletType`, `Wallet.locked`, `Wallet.revision`, `Wallet.allowed`, `Wallet.addresses`, `Wallet.accountId`, and `Public account.accountId` in `src/backend/mock/fixtures/wallets.ts`
- [ ] T031 [US1] Implement `list_wallets`, `create_wallet`, `import_wallet`, `get_wallet`, `unlock_wallet`, and `lock_wallet` with sample-choice validation, locked-response minimization, current backend permissions, and authoritative revisions according to `data-model.md` `Wallet.walletId`, `Wallet.walletType`, `Wallet.locked`, and `Wallet.revision` in `src/backend/mock/wallets.ts`
- [ ] T032 [US1] Implement switch/lock/disconnect/resume transitions that mask first, invalidate old generations and in-flight reads, dispose observations, reload current permissions, and reject stale replies according to `data-model.md` `Session.generation`, `Session.selectedWallet`, and `Wallet.revision` in `src/session/wallet-scope.ts`
- [ ] T033 [P] [US1] Build visibly labelled sample-only create/import/unlock controls with full/view-only choices and no real credential or recovery-material fields in `src/features/onboarding/SampleOnboarding.tsx`
- [ ] T034 [P] [US1] Build wallet selection and permission-driven action visibility that never infers authority from wallet type and clears private content before switching in `src/features/onboarding/WalletSwitcher.tsx`
- [ ] T035 [P] [US1] Build manual and service-clock automatic lock controls that block pending continuations, hide drafts/quotes/errors/progress immediately, and require fresh reads after ambiguous replies in `src/features/onboarding/LockControls.tsx`
- [ ] T036 [US1] Centralize sensitive-view/form/cache cleanup and sentinel-safe presentation without claiming JavaScript memory erasure or persisting request/private data in `src/session/privacy.ts`
- [ ] T037 [P] [US1] Build the native unavailable/incompatible state with recovery guidance and dependent actions disabled while exposing no demo wallet controls in `src/app/NativeUnavailable.tsx`

**Checkpoint**: Story 1 passes independently across both wallet types, lock modes, stale responses, native failures, and privacy sentinel checks.

---

## Phase 4: User Story 2 - Know what can be spent (Priority: P1)

**Goal**: Present exact public/private holdings, mutually exclusive availability buckets, spender-specific allowance, gas, synchronization, and proof-resource readiness.

**Independent Test**: Open a prepared wallet with two assets of 6 and 18 decimals, 6 spendable + 2 incoming + 1 pending deposit + 1 reserved, separate public/gas balances, paused sync, and a missing verified resource; verify 10 tracked/6 spendable, exact smallest/large units, and actionable unavailable states.

### Tests for User Story 2

- [ ] T038 [P] [US2] Add failing discovery tests for network/asset scoping, equal symbols across chains, missing precision, unsupported networks, and bounded pages in `tests/unit/discovery.test.ts`

- [ ] T039 [P] [US2] Add failing exact amount tests for one base unit, `9007199254740993`, both precisions, zero/signs/exponential notation/excess fractional digits, and canonical unsigned serialization in `tests/unit/amounts.test.ts`
- [ ] T040 [P] [US2] Add failing mock tests for nonoverlapping balance buckets, gas/public separation, spender/account/chain allowance binding, unavailable data, sync stages, verified resources, and recovery permission in `tests/unit/holdings.test.ts`
- [ ] T041 [P] [US2] Add failing dashboard/readiness component tests for 10 tracked versus 6 spendable, overspend rejection, zero versus unavailable, and only supported recovery actions in `tests/component/holdings.test.tsx`
- [ ] T042 [P] [US2] Add the failing independent Story 2 browser journey with both asset precisions, readiness failures/recovery, and keyboard-readable holdings in `tests/e2e/us2-holdings.spec.ts`

### Implementation for User Story 2

- [ ] T043 [US2] Define one invented network, two fungible assets with 6/18 decimals, distinct gas, and prepared public/private/readiness states according to `data-model.md` `Network and asset.chainId`, `Network and asset.assetId`, `Network and asset.symbol`, and `Network and asset.decimals` in `src/backend/mock/fixtures/holdings.ts`
- [ ] T044 [US2] Implement exact integer amount parsing/formatting and unsupported-precision rejection without floating point or powers-of-ten number conversion according to `data-model.md` `Network and asset.decimals` in `src/features/holdings/amounts.ts`
- [ ] T045 [P] [US2] Implement `get_public_account` and `get_public_balances` with account/signer checks and chain/asset/spender-keyed gas, token, and allowance values according to `data-model.md` `Public account.accountId`, `Public account.address`, `Public account.signerAvailable`, `Public balances.accountId`, `Public balances.spender`, `Public balances.gas`, `Public balances.tokens`, `Public balances.allowance`, and `Public balances.revision` in `src/backend/mock/public-balances.ts`
- [ ] T046 [P] [US2] Implement `get_private_balances` with normalized exclusive buckets, unavailable-state preservation, atomic reservation helpers, and operation breakdowns that never add reservations twice according to `data-model.md` `Private balances.spendable`, `Private balances.incoming`, `Private balances.pendingDeposit`, `Private balances.reserved`, `Private balances.revision`, `Reservation.operationId`, `Reservation.assetId`, and `Reservation.units` in `src/backend/mock/private-balances.ts`
- [ ] T047 [P] [US2] Implement `start_sync`, `get_sync_status`, `get_artifact_status`, and conditional `ensure_artifacts` with ready-only synchronization, verified-version checks, measured optional progress, and retry permission according to `data-model.md` `Sync.scope`, `Sync.origin`, `Sync.current`, `Sync.target`, `Sync.stage`, `Sync.updatedAt`, `Sync.canRetry`, `Sync.revision`, `Proof resource.resourceId`, `Proof resource.version`, `Proof resource.stage`, `Proof resource.canRetry`, and `Proof resource.revision` in `src/backend/mock/readiness.ts`
- [ ] T048 [US2] Build exact holdings and allowance displays that keep public/gas/spendable/incoming/pending/reserved values separate and expose reservation explanations in `src/features/holdings/HoldingsDashboard.tsx`
- [ ] T049 [P] [US2] Build synchronization/resource readiness and recovery presentations that identify affected actions and reasons without treating ratios or downloads as readiness in `src/features/holdings/ReadinessPanel.tsx`
- [ ] T050 [US2] Integrate exact amount entry and current permission/readiness gating so unsupported precision, overspend, unavailable balances, and unmet prerequisites block review in `src/features/holdings/ReadinessGate.tsx`

**Checkpoint**: Story 2 passes independently with exact precision, nonoverlapping balances, separate allowances/gas, and explicit readiness recovery.

---

## Phase 5: User Story 3 - Move public tokens into the wallet (Priority: P1)

**Goal**: Shield an exact amount through review and consent, requesting a separate token approval only when the current spender-specific allowance is insufficient.

**Independent Test**: From a funded public sample account, run Shield with sufficient and insufficient allowance, then declined, failed, and uncertain approval; verify no unnecessary approval, no premature deposit, distinct transactions, and a fresh sufficient allowance check for the correct spender.

### Tests for User Story 3

- [ ] T051 [P] [US3] Add failing quote/creation tests for full intent binding, exact fees/net/resources/expiry, changed or expired consent, one-effect keyed creation, and zero initial transactions in `tests/unit/execution.test.ts`
- [ ] T052 [P] [US3] Add failing Shield transition tests for sufficient/insufficient allowance, explicit approval consent, declined/failed/uncertain approval, confirmation wait, fresh allowance checks, and spender changes in `tests/unit/shield.test.ts`
- [ ] T053 [P] [US3] Add failing Shield review/operation component tests for separate approval/deposit states, unavailable pending funds, precise review details, and unresolved-write disabling in `tests/component/shield.test.tsx`
- [ ] T054 [P] [US3] Add the failing independent Story 3 offline browser journey for all four approval paths and changed-spender rejection in `tests/e2e/us3-shield.spec.ts`

### Implementation for User Story 3

- [ ] T055 [US3] Implement intent/quote creation records with exact canonical amounts, tagged destinations/methods, itemized fees, UTC expiry, approval terms, and resource requirements according to `data-model.md` `Intent.kind`, `Intent.scope`, `Intent.assetId`, `Intent.units`, `Intent.destination`, `Intent.accountId`, `Intent.spender`, `Intent.method`, `Quote.quoteId`, `Quote.intent`, `Quote.expiresAt`, `Quote.fees`, `Quote.net`, `Quote.approval`, and `Quote.resources` in `src/backend/mock/quotes.ts`
- [ ] T056 [US3] Implement authoritative operation snapshots with zero-or-more transaction IDs, reservations, allowed next actions, authorization, optional progress, and numeric revisions according to `data-model.md` `Operation.operationId`, `Operation.quote`, `Operation.revision`, `Operation.state`, `Operation.allowedNext`, `Operation.authorization`, `Operation.reserved`, `Operation.progress`, `Operation.updatedAt`, and `Operation.transactionIds` in `src/backend/mock/operations.ts`
- [ ] T057 [US3] Implement `estimate_operation` and keyed `create_operation` with current permission/readiness/balance checks, exact confirmed-quote binding, expiry checks, atomic receipt/operation acceptance, and no quote-only effects in `src/backend/mock/execution.ts`
- [ ] T058 [P] [US3] Build the shared payment review content for network, asset, exact amount, destination, itemized fee assets, net proceeds, expiry, approval terms, and material-change reconsent in `src/features/payments/PaymentReview.tsx`
- [ ] T059 [US3] Implement Shield allowance gating and `approve_operation_token` so approval and deposit are separate transactions and deposit waits for confirmed approval plus refreshed sufficient allowance for the same account/asset/spender in `src/backend/mock/shield.ts`
- [ ] T060 [P] [US3] Build Shield amount/private-destination entry and validation using exact available public funds, gas, account association, permissions, and current spender in `src/features/payments/ShieldForm.tsx`
- [ ] T061 [US3] Build the Shield flow connecting estimate, explicit review/consent, keyed creation, conditional approval consent, refreshed allowance, operation status, and safe negative paths in `src/features/payments/ShieldFlow.tsx`
- [ ] T062 [P] [US3] Build reusable operation status that shows actual service stages, optional measured percent, pending deposit availability, and separate transaction counts without inferring completion in `src/features/payments/OperationStatus.tsx`
- [ ] T063 [US3] Integrate operation snapshots with private pending-deposit/reservation and public allowance refreshes after authoritative updates in `src/session/refresh.ts`

**Checkpoint**: Story 3 passes independently and establishes the shared quote, review, operation, and refresh components used by later payment stories.

---

## Phase 6: User Story 4 - Send privately or withdraw publicly (Priority: P1)

**Goal**: Support private transfer and public withdrawal with exact review, readiness/funds/permission checks, explicit submission-method risks, proving, authorization, and submission.

**Independent Test**: From a synchronized funded full sample wallet, exercise private and public destinations with Broadcaster and Self-Relay; verify recipient/net/fees/privacy disclosures, reserved funds, actual proof stages, and rejection of wrong address types, unavailable methods, altered details, and expired quotes.

### Tests for User Story 4

- [ ] T064 [P] [US4] Add failing private-spend tests for atomic competing reservations, sync/resource checks, authorization, submission revalidation, method support, quote expiry during proof, and uncertain broadcast reservations in `tests/unit/private-spend.test.ts`
- [ ] T065 [P] [US4] Add failing review component tests for private/public address compatibility, all execution details, Broadcaster metadata exposure, Self-Relay account linkage, no anonymity claim, and no silent method fallback in `tests/component/payment-review.test.tsx`
- [ ] T066 [P] [US4] Add the failing independent Story 4 browser journey for both flows and methods, wrong address type, unavailable method, insufficient funds/permission, changed fees, and pre-creation/during-proof expiry in `tests/e2e/us4-payments.spec.ts`

### Implementation for User Story 4

- [ ] T067 [US4] Implement private transfer and unshield `start_proving`, `authorize_operation`, and `submit_operation` transitions with atomic eligible-fund reservation, current readiness/permission/destination/method checks, authorization binding, and service-only outcomes in `src/backend/mock/spend.ts`
- [ ] T068 [US4] Implement quote expiry and material-change guards that invalidate consent/authorization, stop pre-submission advancement, retain known work for review, and never release inferred-free reservations in `src/backend/mock/quote-guards.ts`
- [ ] T069 [P] [US4] Build submission-method selection limited to declared capabilities with explicit Broadcaster metadata and Self-Relay public-account linkage disclosures in `src/features/payments/SubmissionMethod.tsx`
- [ ] T070 [P] [US4] Build private-transfer/public-withdrawal forms with exact amount entry, tagged destination validation, current network/asset/funds/readiness checks, and manual address entry in `src/features/payments/PaymentForm.tsx`
- [ ] T071 [US4] Extend the shared review to show network, destination, asset, gross amount, every fee asset, net proceeds, expiry, submission actor, and applicable privacy consequences before consent in `src/features/payments/PaymentReview.tsx`
- [ ] T072 [P] [US4] Build proof progress with actual stage/sequence, optional measured percentage, keyboard-safe dismissal, and continued backend work after observation stops in `src/features/payments/ProofProgress.tsx`
- [ ] T073 [P] [US4] Build explicit sample authorization and submission controls that disable conflicting actions and honor current `allowedNext`, capabilities, lock, permissions, readiness, and quote state in `src/features/payments/ExecutionControls.tsx`
- [ ] T074 [US4] Integrate both payment flows with reservations, proof, authorization, submission, safe failures, and no unauthorized method/destination changes in `src/features/payments/PaymentFlow.tsx`
- [ ] T075 [US4] Implement client quote expiry/change invalidation that prevents create/submit under stale consent and requires a new estimate and review in `src/features/payments/useQuote.ts`

**Checkpoint**: Story 4 passes independently for both payment kinds and submission methods, including quote and negative-path guards.

---

## Phase 7: User Story 5 - Recover an interrupted operation (Priority: P1)

**Goal**: Reconcile uncertain writes, resume actual operation progress, cancel safely, and show independently changing transactions without duplicate payment or premature reservation release.

**Independent Test**: Open prepared proving, unknown-broadcast, and reversed operations; dismiss/resume progress, double-click, drop creation/submission replies, delay lookup, race cancellation, and deliver stale/newer notices while verifying one effect and authoritative history.

### Tests for User Story 5

- [ ] T076 [P] [US5] Add failing reconciliation tests for lost creation before ID arrival, delayed/unresolved/notAccepted lookup, same-key replay, changed-payload conflict, known-operation reread, and empty-history uncertainty in `tests/unit/reconciliation.test.ts`
- [ ] T077 [P] [US5] Add failing transition tests for dismiss/resume, cancellation versus submission, confirmed stop without broadcast, retained uncertain reservations, zero/one/multiple transactions, replacement, disappearance, stale notices, and reversal after completion in `tests/unit/recovery.test.ts`
- [ ] T078 [P] [US5] Add failing activity component tests for empty/unavailable/locked states, operation actions, independent transaction states, unresolved-write blocking, and keyboard navigation during stalled proof in `tests/component/activity.test.tsx`
- [ ] T079 [P] [US5] Add the failing independent Story 5 browser journey covering repeated clicks, lost replies, delayed lookup, observation disposal, cancellation races, and newer reversal in `tests/e2e/us5-recovery.spec.ts`

### Implementation for User Story 5

- [ ] T080 [US5] Add deterministic prepared proving, unknown-outcome, empty-transaction, multi-transaction, replacement, and reversed examples with scoped reservations in `src/backend/mock/fixtures/operations.ts`
- [ ] T081 [US5] Implement independent approval/deposit/transfer/withdrawal transaction histories with optional hashes/confirmations, successor links, preserved originals, and newer authoritative reversal according to `data-model.md` `Transaction.transactionId`, `Transaction.operationId`, `Transaction.scope`, `Transaction.role`, `Transaction.state`, `Transaction.hash`, `Transaction.confirmations`, `Transaction.replacementId`, and `Transaction.revision` in `src/backend/mock/transactions.ts`
- [ ] T082 [US5] Implement authoritative operation refresh, offered-only cancellation, confirmed-stop reservation release, unresolved broadcast retention, expiry review, and reversal superseding completion in `src/backend/mock/recovery.ts`
- [ ] T083 [US5] Implement `list_operations` creation-key lookup and keyed receipt integration with atomic acceptance, concurrent duplicate coalescing, definitive-notAccepted rules, and blocked unresolved retries in `src/backend/mock/receipts.ts`
- [ ] T084 [P] [US5] Build bounded activity browsing with opaque cursors, state filters, distinct empty/unavailable/locked states, and latest authoritative operation stages in `src/features/activity/ActivityList.tsx`
- [ ] T085 [P] [US5] Build operation details with quote/intent context, allowed recovery actions, reservations, progress, and independently refreshed zero/one/multiple transaction records in `src/features/activity/OperationDetails.tsx`
- [ ] T086 [P] [US5] Implement progress observation that orders only within the current channel, ignores stale/duplicate notices, disposes late registrations on exit, and re-reads on return without cancelling work in `src/features/activity/useOperationProgress.ts`
- [ ] T087 [US5] Implement user-facing reconciliation that looks up the original creation key before another attempt, re-reads known operations/transactions, refreshes balances/allowances, and leaves uncertain writes disabled in `src/features/activity/recovery.ts`

**Checkpoint**: Story 5 passes independently with no duplicate effects, false completion, fabricated progress, or premature reservation release.

---

## Phase 8: User Story 6 - Reuse contacts and preferences (Priority: P2)

**Goal**: Manage wallet-scoped contacts and supported preferences while preserving address/network compatibility, reviewed destinations, current authority, and keyboard usability.

**Independent Test**: In a populated sample wallet at both window sizes, use only the keyboard to create/select/edit/delete a dual-address contact and change/reject preferences; verify reviewed payments remain unchanged and no values leak across wallets.

### Tests for User Story 6

- [ ] T088 [P] [US6] Add failing contact/settings tests for nonblank labels, duplicate destinations, revisions, full replacement, omitted preference clearing, supported choices, rejection preservation, and wallet isolation in `tests/unit/contacts-settings.test.ts`
- [ ] T089 [P] [US6] Add failing keyboard component tests for contact CRUD/selection, network/address-kind filtering, reviewed-destination immutability, auto-lock/method preferences, and unsupported-setting rejection in `tests/component/contacts-settings.test.tsx`
- [ ] T090 [P] [US6] Add the failing independent Story 6 browser journey at 1280×800 and 800×600 with keyboard-only CRUD, payment selection, stale edits/deletion, and preference rejection in `tests/e2e/us6-contacts-preferences.spec.ts`

### Implementation for User Story 6

- [ ] T091 [US6] Implement `list_contacts`, keyed `create_contact`, `update_contact`, and `delete_contact` with wallet ownership, current revisions, full editable values, nonblank labels, unique typed destinations, and conflict reloads according to `data-model.md` `Contact.contactId`, `Contact.label`, `Contact.destinations`, and `Contact.revision` in `src/backend/mock/contacts.ts`
- [ ] T092 [US6] Implement `get_settings` and keyed `update_settings` with wallet-scoped revisions, supported network/method choices, positive auto-lock values, omitted-preference clearing, and last-confirmed-value preservation according to `data-model.md` `Settings.network`, `Settings.autoLockSeconds`, `Settings.preferredMethod`, and `Settings.revision` in `src/backend/mock/settings.ts`
- [ ] T093 [P] [US6] Build the keyboard-accessible contact editor with label, tagged public/private destinations, network, validation, revision conflict review, and explicit delete confirmation in `src/features/contacts/ContactForm.tsx`
- [ ] T094 [P] [US6] Build bounded contact browsing and create/edit/delete actions with visible focus, reachable narrow-window controls, and wallet-switch isolation in `src/features/contacts/ContactsPanel.tsx`
- [ ] T095 [P] [US6] Build contact selection that offers only operation/network-compatible destinations and copies the selected destination into the intent without mutable-contact lookups in `src/features/contacts/ContactPicker.tsx`
- [ ] T096 [P] [US6] Build network, automatic-lock, and preferred-submission settings controls that display confirmed values or explicit rejection and never grant unavailable authority in `src/features/preferences/PreferencesForm.tsx`
- [ ] T097 [US6] Integrate confirmed network/auto-lock/method settings with session rebinding, old-draft invalidation, service-clock locking, and capability-gated payment defaults in `src/session/preferences.ts`
- [ ] T098 [US6] Preserve the copied reviewed payment destination and consent when its source contact is edited or deleted, requiring review only for a user-selected payment change in `src/features/payments/PaymentFlow.tsx`

**Checkpoint**: Story 6 passes independently at both sizes with compatible contact reuse, immutable reviewed destinations, supported preferences, and wallet isolation.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Verify cross-story accessibility, privacy, pagination, release isolation, native behavior, acceptance evidence, and the Rust service handoff.

- [ ] T099 [P] Add cross-story keyboard and dialog-focus acceptance checks for all six journeys at 1280×800 and 800×600, including scroll access and loading/empty/unavailable/disabled/locked/error states in `tests/e2e/accessibility.spec.ts`
- [ ] T100 [P] Add 51-record pagination, duplicate/missing-item, stale-cursor, and wallet-switch isolation checks across applicable lists in `tests/e2e/pagination.spec.ts`
- [ ] T101 [P] Add cross-story fictitious-sentinel scans of interface persistence, diagnostics, errors, progress, events, and disabled test artifacts after errors, locks, switches, and session close in `tests/e2e/privacy.spec.ts`
- [ ] T102 [P] Implement production import-graph/bundle inspection that rejects mock fixtures, debug controls, native fallback, dynamic evaluation, and demo/native output crossover in `scripts/check-release-isolation.mjs`
- [ ] T103 [P] Add Windows WebView2 shell smoke checks for development/built launch, missing/incompatible service, malformed replies, command permissions, blocked external navigation/popups, and no working demo controls in `tests/shell/native-smoke.test.ts`
- [ ] T104 Complete the generated 35-command reference with inputs, outcomes, authorization, conditional capabilities, reconciliation, recovery, ownership, precision, expiry, listener, and unverified native-handler obligations traced to `backend-functions.md` in `docs/rust-handoff.md`
- [ ] T105 Create the append-only execution record with separate environment/command/mode/outcome sections for demo, contract, shell, Rust mapping, real service, cryptographic, and chain evidence using Pass/Failed/Not Run/Out of Scope in `docs/execution-record.md`
- [ ] T106 Run every applicable `quickstart.md` validation command and all six independent browser journeys, inspect both production outputs, and append exact results and outstanding unverified work without raw wallet data to `docs/execution-record.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; establish the toolchain and generators first.
- **Foundational (Phase 2)**: Depends on Setup and blocks every user story.
- **US1 and US2 (Phases 3–4)**: Depend only on Foundational and can proceed in parallel after it.
- **US3 (Phase 5)**: Depends on Foundational plus the exact amount, holdings, account, allowance, reservation, and readiness behavior delivered by US2.
- **US4 (Phase 6)**: Depends on US2 and the shared quote/review/operation/refresh foundation delivered by US3.
- **US5 (Phase 7)**: Depends on the shared operation/write foundation from US3; it can be developed alongside US4 once that foundation is stable.
- **US6 (Phase 8)**: Depends on US2 for scoped records and US4 for integration with reviewed payment destinations; its own CRUD and preferences remain independently testable.
- **Polish (Phase 9)**: Depends on all selected story phases and supplies final cross-story acceptance evidence.

### User Story Completion Order

```text
Setup → Foundational → ┌─ US1 ───────────────────────────────┐
                       └─ US2 → US3 → ┌─ US4 → US6 ──────────┤
                                      └─ US5 ────────────────┤
                                                             ↓
                                                           Polish
```

Priority order for sequential delivery is US1 → US2 → US3 → US4 → US5 → US6. US1 is the MVP; US2–US5 are also P1 and complete the required fictitious payment journeys.

### Within Each User Story

- Write the listed tests first and confirm they fail before implementation.
- Define fixtures and records before service handlers; service behavior before UI; shared integration last.
- Keep all write actions disabled while their outcome is unresolved and reconcile before any retry.
- Apply permission, privacy, exact-precision, keyboard, and negative-path checks within each story.
- Mark tasks complete only with their relevant automated checks passing; append phase evidence to `docs/execution-record.md` once that file exists.

### Parallel Opportunities

- Setup: T003–T007 can run in parallel after T001–T002.
- Foundational: T008–T012 define independent test suites in parallel; T015/T016 and T018–T020 have separate implementation files once their prerequisites are complete.
- US1: T027–T029 run in parallel; T033–T035 and T037 can be split after their service/session dependencies.
- US2: T039–T042 run in parallel; T045–T047 and T048/T049 can be split.
- US3: T051–T054 run in parallel; T058, T060, and T062 are separate UI workstreams.
- US4: T064–T066 run in parallel; T069/T070 and T072/T073 are separate UI workstreams.
- US5: T076–T079 run in parallel; T084–T086 are separate activity UI workstreams.
- US6: T088–T090 run in parallel; T093–T096 are separate contact/preference UI workstreams.
- Polish: T099–T103 are independent verification workstreams.

---

## Parallel Example: User Story 1

```text
Task: "T027 Add mock wallet lifecycle tests in tests/unit/mock-wallet.test.ts"
Task: "T028 Add wallet privacy component tests in tests/component/wallet-lifecycle.test.tsx"
Task: "T029 Add the Story 1 browser journey in tests/e2e/us1-wallet.spec.ts"

After T031–T032:
Task: "T033 Build sample onboarding in src/features/onboarding/SampleOnboarding.tsx"
Task: "T034 Build wallet switching in src/features/onboarding/WalletSwitcher.tsx"
Task: "T035 Build lock controls in src/features/onboarding/LockControls.tsx"
```

## Parallel Example: User Story 2

```text
Task: "T039 Add exact amount tests in tests/unit/amounts.test.ts"
Task: "T040 Add holdings/readiness tests in tests/unit/holdings.test.ts"
Task: "T041 Add holdings component tests in tests/component/holdings.test.tsx"
Task: "T042 Add the Story 2 browser journey in tests/e2e/us2-holdings.spec.ts"

After T043:
Task: "T045 Implement public balances in src/backend/mock/public-balances.ts"
Task: "T046 Implement private balances in src/backend/mock/private-balances.ts"
Task: "T047 Implement readiness in src/backend/mock/readiness.ts"
```

## Parallel Example: User Story 3

```text
Task: "T051 Add execution tests in tests/unit/execution.test.ts"
Task: "T052 Add Shield transition tests in tests/unit/shield.test.ts"
Task: "T053 Add Shield component tests in tests/component/shield.test.tsx"
Task: "T054 Add the Story 3 browser journey in tests/e2e/us3-shield.spec.ts"

After T055–T059:
Task: "T058 Build payment review in src/features/payments/PaymentReview.tsx"
Task: "T060 Build Shield entry in src/features/payments/ShieldForm.tsx"
Task: "T062 Build operation status in src/features/payments/OperationStatus.tsx"
```

## Parallel Example: User Story 4

```text
Task: "T064 Add private-spend tests in tests/unit/private-spend.test.ts"
Task: "T065 Add payment review tests in tests/component/payment-review.test.tsx"
Task: "T066 Add the Story 4 browser journey in tests/e2e/us4-payments.spec.ts"

After T067–T068:
Task: "T069 Build method selection in src/features/payments/SubmissionMethod.tsx"
Task: "T070 Build payment forms in src/features/payments/PaymentForm.tsx"
Task: "T072 Build proof progress in src/features/payments/ProofProgress.tsx"
Task: "T073 Build execution controls in src/features/payments/ExecutionControls.tsx"
```

## Parallel Example: User Story 5

```text
Task: "T076 Add reconciliation tests in tests/unit/reconciliation.test.ts"
Task: "T077 Add recovery tests in tests/unit/recovery.test.ts"
Task: "T078 Add activity component tests in tests/component/activity.test.tsx"
Task: "T079 Add the Story 5 browser journey in tests/e2e/us5-recovery.spec.ts"

After T080–T083:
Task: "T084 Build activity browsing in src/features/activity/ActivityList.tsx"
Task: "T085 Build operation details in src/features/activity/OperationDetails.tsx"
Task: "T086 Build progress observation in src/features/activity/useOperationProgress.ts"
```

## Parallel Example: User Story 6

```text
Task: "T088 Add contact/settings tests in tests/unit/contacts-settings.test.ts"
Task: "T089 Add contact/settings component tests in tests/component/contacts-settings.test.tsx"
Task: "T090 Add the Story 6 browser journey in tests/e2e/us6-contacts-preferences.spec.ts"

After T091–T092:
Task: "T093 Build contact editing in src/features/contacts/ContactForm.tsx"
Task: "T094 Build contact browsing in src/features/contacts/ContactsPanel.tsx"
Task: "T095 Build contact selection in src/features/contacts/ContactPicker.tsx"
Task: "T096 Build preferences in src/features/preferences/PreferencesForm.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and Foundational; verify contract parity, adapter isolation, and native failure behavior.
2. Complete US1 and run its independent unit, component, and browser checks.
3. Stop and validate both sample wallet types, switching, manual/timed lock, unlock refresh, native unavailability, and zero sentinel leakage.
4. Demo the offline wallet lifecycle as the MVP without claiming live custody, signing, proving, settlement, or native integration evidence.

### Incremental Delivery

1. Add US2 for exact holdings and readiness; independently verify 10 tracked/6 spendable and both precisions.
2. Add US3 for allowance-gated Shield and the shared payment/operation foundation.
3. Add US4 for Private Transfer and Unshield with both submission methods and quote guards.
4. Add US5 for reconciliation, interrupted work, cancellation, transaction history, and reversal.
5. Add US6 for wallet-scoped contacts/preferences and reviewed-destination stability.
6. Complete Polish, run the full validation guide, and append separately labelled execution evidence.

### Parallel Team Strategy

1. Complete Setup and Foundational together; resolve all contract or constitution drift before story work.
2. Assign US1 and US2 in parallel.
3. After US2, assign US3; after its shared payment foundation, assign US4 and US5 in parallel.
4. Start US6 record/UI work after US2, then finish its reviewed-payment integration after US4.
5. Bring all stories together for the independent Polish verification workstreams.

---

## Notes

- [P] tasks use separate files and have no dependencies on incomplete tasks at the point their phase/workstream starts.
- Every user story has explicit independent test criteria and test tasks before implementation.
- Field citations refer to canonical constraints in `data-model.md`; serialized names and shapes additionally follow `contracts/ipc-schema.json`.
- Mock evidence is limited to fictitious offline behavior; native shell, contract, Rust, future real-service, cryptographic, and chain evidence remain separately reported.
- Commit after each task or logical group, update task status as work completes, and stop at story checkpoints to validate the increment.
