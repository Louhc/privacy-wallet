---

description: "Task list for Minimal Wallet Engine implementation"
---

# Tasks: Minimal Wallet Engine

**Input**: Design documents from `/specs/002-minimal-wallet-engine/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ipc-0.4.0-delta.md, quickstart.md

**Tests**: Included because the feature specification defines acceptance scenarios and the implementation plan requires Rust, contract, frontend, and E2E verification. Write each story's tests first and confirm that they fail for the intended missing behavior before implementation.

**Organization**: Tasks are grouped by user story. The IPC 0.4.0 migration, exact arithmetic primitives, authoritative engine state, and least-privilege desktop shell are blocking shared prerequisites.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel after all earlier dependencies are complete
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Every task lists its implementation or verification file paths

## Path Conventions

- **Frontend**: `src/`, with tests in `tests/unit/`, `tests/component/`, and `tests/e2e/`
- **Desktop backend**: `src-tauri/src/`, with Rust tests in `src-tauri/tests/`
- **Authoritative IPC contract**: `specs/001-privacy-wallet-frontend/contracts/`
- Generated files under `src/backend/generated/` and the generated block in `docs/rust-handoff.md` must only be changed by `npm run contracts:generate`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the failing cross-language IPC 0.4.0 acceptance corpus before changing the authoritative contract. The existing project and pinned dependencies are reused; no package initialization or dependency installation is needed.

- [X] T001 Extend the accepted/rejected cross-language corpus in `tests/contract/fixtures/messages.json` for IPC 0.4.0, rejection of 0.1.0/0.2.0/0.3.0, `SampleNamed`, `Method::Direct`, wallet labels, `Transaction.counterparty`, keyed `reset_sample_session`, omitted-versus-null fields, and secret-field rejection
- [X] T002 [P] Add failing IPC 0.4.0 version, 39-command/19-write inventory, closed-union, fixture, and validation assertions in `tests/contract/schema.test.ts`
- [X] T003 [P] Add failing JSON Schema rejection, structural serde failure, and exact round-trip assertions for the new 0.4.0 fixtures in `src-tauri/tests/contract_fixtures.rs`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Synchronize the versioned wire contract and adapters, establish the pure-Rust engine foundation and closed sample capability profile, and expose only the 20 permitted desktop commands.

**CRITICAL**: No user story implementation can begin until this phase passes the contract checks and the shared engine/shell foundation is available.

- [ ] T004 Update IPC 0.4.0 definitions and the 39-command inventory in `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` and `specs/001-privacy-wallet-frontend/backend-functions.md`, document the closed desktop sample profile in `specs/001-privacy-wallet-frontend/contracts/README.md`, and update version/command-count drift checks in `specs/001-privacy-wallet-frontend/contracts/check-contract.ps1`
- [ ] T005 Run `npm run contracts:generate` to regenerate `src/backend/generated/messages.ts`, `src/backend/generated/validators.ts`, and the generated command table in `docs/rust-handoff.md` without hand-editing generated content
- [ ] T006 Hand-maintain IPC 0.4.0 serde mappings in `src-tauri/src/contract.rs`: `Version::V0_4_0`, 39 `Command::ALL` entries, `Method::Direct`, `Capabilities.reset_sample`, `WalletSetup::SampleNamed`, optional wallet labels, optional transaction counterparty, and keyed reset request/result types with unknown-field and explicit-null rejection
- [ ] T007 [P] Add failing native/mock adapter assertions for IPC 0.4.0 and `reset_sample_session` in `tests/contract/adapters.test.ts`
- [ ] T008 [P] Add failing closed-profile desktop compatibility cases in `tests/unit/session-bootstrap.test.ts` and migrate existing native RAILGUN profiles to 0.4.0 with `resetSample: false` in `tests/e2e/native-railgun.spec.ts`, `tests/e2e/native-lifecycle.spec.ts`, and `tests/e2e/native-recovery.spec.ts`
- [ ] T009 Set `CONTRACT_VERSION` to 0.4.0 and add typed `resetSampleSession` in `src/backend/client.ts`, and register its keyed-write validation in `src/backend/validation.ts`
- [ ] T010 Make only schema-conformance changes for 0.4.0, `resetSample: false`, optional labels/counterparty, and direct-method fixtures in `src/backend/mock/runtime.ts`, `src/backend/mock/discovery.ts`, `src/backend/mock/wallets.ts`, and `src/backend/mock/transactions.ts`, preserving existing offline-demo behavior
- [ ] T011 Implement the two closed native profiles and `sampleAuthority` incompatibility handling in `src/app/bootstrap.ts`, accepting only the exact sample/evaluation profile or a protected RAILGUN profile and rejecting every hybrid capability combination
- [ ] T012 [P] Implement immutable sample configuration in `src-tauri/src/wallet/config.rs`, citing `data-model.md` for `WalletConfig.network`, `WalletConfig.gas_asset`, `WalletConfig.tokens`, `WalletConfig.shield_spender`, `WalletConfig.treasury_address`, `WalletConfig.fee_bps`, `WalletConfig.opening_balances`, `Network.chain_id`, `Network.label`, `Network.deployment_id`, `Network.protocol_version`, `Network.shield_spender`, `Native Gas Asset.asset_id`, `Native Gas Asset.symbol`, `Native Gas Asset.decimals`, `ERC-20 Token 1.asset_id`, `ERC-20 Token 1.symbol`, `ERC-20 Token 1.decimals`, `ERC-20 Token 1.contract`, `ERC-20 Token 2.asset_id`, `ERC-20 Token 2.symbol`, `ERC-20 Token 2.decimals`, and `ERC-20 Token 2.contract`
- [ ] T013 [P] Implement canonical `u128` decimal parsing, checked arithmetic, overflow-free quotient/remainder fee math, and zero-dependency UTC RFC-3339 formatting in `src-tauri/src/wallet/arithmetic.rs`
- [ ] T014 [P] Implement sample funding, private receive, shield-spender, and non-user treasury address construction/parsing in `src-tauri/src/wallet/addresses.rs` according to `data-model.md` `SampleWallet.funding_address`, `SampleWallet.receive_address`, `Network.shield_spender`, and `ProtocolTreasury.address`
- [ ] T015 Define the `WalletEngine` facade, authoritative state, monotonic sequences, indexes, `WalletHandle(Arc<Mutex<WalletState>>)`, and an injectable clock in `src-tauri/src/wallet/state.rs` and `src-tauri/src/wallet/mod.rs`, citing every constrained field in `data-model.md`: `WalletState.session_revision`, `WalletState.next_wallet_seq`, `WalletState.next_quote_seq`, `WalletState.next_operation_seq`, `WalletState.next_transaction_seq`, `WalletState.wallets`, `WalletState.receive_index`, `WalletState.treasury`, `WalletState.quotes`, `WalletState.operations`, `WalletState.transactions`, `WalletState.creation_keys`, and `WalletState.idempotency`
- [ ] T016 Add failing tests for closed-profile discovery, unsupported commands/networks, command-envelope mismatch, lock-poisoning errors, navigation allowlisting, popup denial, and the exact 20-command surface in `src-tauri/src/lib.rs` and `src-tauri/tests/wallet_integration.rs`
- [ ] T017 Implement pure-Rust routing and read handlers for app health, closed sample capabilities, network discovery/status, token-only asset listing, ready/no-sync status, and empty pending requests in `src-tauri/src/wallet/handlers.rs`, with explicit `Unsupported` rejection for all 19 unregistered commands
- [ ] T018 Wire `WalletHandle`, thin command envelopes, safe error mapping, minimal `wallet-refresh` topics, and exactly the 20 allowed handlers into `src-tauri/src/lib.rs` while preserving existing CSP, navigation, and popup guards
- [ ] T019 Align the same 20-command surface and two event grants in `src-tauri/build.rs` and `src-tauri/capabilities/main.json`, and enforce that exact least-privilege allowlist in `scripts/check-native-compatibility.mjs`
- [ ] T020 Replace the obsolete two-probe behavior documentation with the sample engine's actual command availability, unsupported-command policy, and verification requirements in `src-tauri/AGENTS.md`
- [ ] T021 Run the foundational contract and Rust checks from `specs/002-minimal-wallet-engine/quickstart.md`, then append the 0.4.0 interface entry outside the generated block in `docs/rust-handoff.md` and the phase evidence in `docs/execution-record.md`

**Checkpoint**: IPC 0.4.0 and both adapters agree, Rust fixtures pass, the engine has exact shared primitives, and the desktop exposes only the permitted command surface.

---

## Phase 3: User Story 1 - Create a wallet and inspect its funds (Priority: P1) MVP

**Goal**: Create and switch among named sample wallets with disclosed opening balances, stable sample receive addresses, separate public/private totals, empty initial activity, and clear fictitious-funds disclosure.

**Independent Test**: Through the existing desktop journeys, create Alice and Bob, inspect all three assets and both balance buckets, verify empty initial activity and unique receive addresses, switch away and back, and confirm each wallet retains only its own exact state.

### Tests for User Story 1

> Write these tests first and confirm they fail because named desktop wallet creation and its UI are not implemented.

- [ ] T022 [P] [US1] Add Rust tests for custom labels, idempotent creation, disclosed opening balances, public-only gas, separate funding/private tokens, empty initial operations/transactions, stable unique addresses, revision changes, multi-wallet isolation, and unknown-wallet reads in `src-tauri/tests/wallet_integration.rs`
- [ ] T023 [P] [US1] Add component tests for capability-gated named creation, label validation errors, fictitious-funds disclosure, wallet labels, switching, and unsupported lock controls in `tests/component/wallet-lifecycle.test.tsx` and `tests/component/shell-ui.test.tsx`
- [ ] T024 [P] [US1] Add the desktop sample-profile create/inspect/switch journey through `App` and `NativeClient` in `tests/e2e/native-sample.spec.ts`

### Implementation for User Story 1

- [ ] T025 [US1] Implement named sample-wallet provisioning and per-wallet opening state without activity fabrication in `src-tauri/src/wallet/state.rs`, citing `data-model.md` for `SampleWallet.wallet_id`, `SampleWallet.label`, `SampleWallet.funding_account_id`, `SampleWallet.funding_address`, `SampleWallet.receive_address`, `SampleWallet.gas_balance`, `SampleWallet.funding_tokens`, `SampleWallet.private_tokens`, `SampleWallet.operation_ids`, `SampleWallet.transaction_ids`, and `SampleWallet.revision`
- [ ] T026 [US1] Implement keyed `create_wallet` plus `list_wallets`, `get_wallet`, `get_public_account`, public/private balance reads, and empty activity reads with scoped pagination and specific errors in `src-tauri/src/wallet/handlers.rs`
- [ ] T027 [US1] Add named sample-wallet creation and wallet-scoped refresh actions through the typed client in `src/session/wallet-scope.ts`, clearing selected-wallet and recovery state on switches without storing authoritative balances in the WebView
- [ ] T028 [P] [US1] Create the non-demo, capability-gated named wallet setup experience in `src/features/onboarding/SampleWalletSetup.tsx`, including disclosed opening funds and backend validation errors without importing demo/mock modules
- [ ] T029 [P] [US1] Display backend-provided wallet labels alongside identifiers in `src/features/onboarding/WalletSwitcher.tsx`
- [ ] T030 [US1] Wire `SampleWalletSetup`, the persistent non-dismissible fictitious-funds banner, and capability-based `LockControls` hiding into `src/app/App.tsx`
- [ ] T031 [US1] Run the US1 Rust, component, and native-sample E2E scenarios from `specs/002-minimal-wallet-engine/quickstart.md` and append their separate results to `docs/execution-record.md`

**Checkpoint**: US1 is usable and testable on the existing desktop screens with no credentials, demo fallback, or fabricated opening activity.

---

## Phase 4: User Story 2 - Move funds between funding and wallet balances (Priority: P1)

**Goal**: Quote and immediately complete exact shield/unshield transfers with backend-declared protocol fees, treasury conservation, itemized review/history, and rejection without partial mutation.

**Independent Test**: Shield and unshield known amounts of each token, compare requested debit/fee/net credit at review and completion, verify treasury-backed conservation and one activity record, then repeat insufficient, invalid-precision, fee-boundary, expired/changed-quote, replay, and native-gas cases with exact outcomes.

### Tests for User Story 2

> Write these tests first and confirm they fail because direct quotes and shield/unshield commits are not implemented.

- [ ] T032 [P] [US2] Add Rust tests for exact shield/unshield debits and credits, default and zero fee rates, 399/400-unit fee boundary, smallest and `u128`-scale amounts, overdraft by one unit, insufficient funds, invalid precision, unsupported gas, quote expiry/binding/consumption, atomicity, concurrent spends, replay/conflict, treasury conservation, and immediate completed/confirmed records in `src-tauri/tests/wallet_integration.rs`
- [ ] T033 [P] [US2] Add component tests for direct-method funding-total quotes, linked funding destination on unshield, absent signer/gas/broadcaster prerequisites, itemized review, and subsequent estimates after completion in `tests/component/shield.test.tsx`, `tests/component/payment-shared.test.tsx`, `tests/component/payment-review.test.tsx`, and `tests/component/quote-recovery.test.tsx`
- [ ] T034 [P] [US2] Add activity assertions for source debit, itemized protocol fee, net destination credit, completion state, and recorded time in `tests/component/activity.test.tsx`
- [ ] T035 [P] [US2] Extend the desktop sample E2E journey with shield, unshield, exact fee review/completion, insufficient-funds rejection, and repeat-estimate coverage in `tests/e2e/native-sample.spec.ts`

### Implementation for User Story 2

- [ ] T036 [US2] Implement issued-quote and completed-operation records in `src-tauri/src/wallet/state.rs`, citing `data-model.md` for `IssuedQuote.quote`, `IssuedQuote.expires_at_secs`, `IssuedQuote.consumed_by_key`, `OperationRecord.operation`, the `IssuedQuote` shield/unshield arithmetic invariants, and the single-step `estimate_operation` to `create_operation` lifecycle
- [ ] T037 [US2] Implement shield/unshield estimation and validation-before-mutation atomic commits in `src-tauri/src/wallet/handlers.rs`, including source sufficiency, owned destinations, exact fee/net math, completed operation and confirmed shield/unshield transactions, and `data-model.md` `ProtocolTreasury.address`, `ProtocolTreasury.balances`, `TransactionRecord.role`, `TransactionRecord.source`, `TransactionRecord.state`, `TransactionRecord.operationId`, `TransactionRecord.value`, `TransactionRecord.fee`, `TransactionRecord.counterparty`, and `TransactionRecord.updatedAt`
- [ ] T038 [US2] Implement create-operation replay, changed-payload conflicts, creation-key lookup, and rejected-operation behavior in `src-tauri/src/wallet/handlers.rs` and `src-tauri/src/wallet/state.rs`, citing `data-model.md` for `IdempotencyEntry.idempotency_key`, `IdempotencyEntry.canonical_args`, `IdempotencyEntry.success`, and the `CreationOutcome.(WalletId, ChainId, creation_key)` key with `CreationOutcome.Found` and `CreationOutcome.NotAccepted` outcomes
- [ ] T039 [P] [US2] Support `Method::Direct`, funding-total amount mode, sample execution disclosure, and editable linked funding-address defaults for unshield in `src/features/payments/PaymentForm.tsx` and `src/features/payments/SubmissionMethod.tsx`
- [ ] T040 [P] [US2] Derive shield signer prerequisites from authorize/submit capabilities in `src/features/payments/ShieldForm.tsx`, `src/features/payments/ShieldFlow.tsx`, and `src/features/payments/useQuote.ts`
- [ ] T041 [P] [US2] Allow a new estimate after a terminal completed operation with no reservations or uncertain transactions in `src/session/recovery.ts`
- [ ] T042 [US2] Render completed source debits, every itemized fee and recipient, net destination credit, and recorded time in `src/features/activity/OperationDetails.tsx`
- [ ] T043 [US2] Run the US2 precision, concurrency, component, and native-sample E2E scenarios from `specs/002-minimal-wallet-engine/quickstart.md` and append their separate results to `docs/execution-record.md`

**Checkpoint**: US2 completes exact, conserved shield/unshield journeys entirely through backend quotes and atomic state transitions.

---

## Phase 5: User Story 3 - Transfer funds to another sample wallet (Priority: P2)

**Goal**: Transfer tokens between sample wallets by stable receive address, with zero fees, one atomic debit/credit, directional history for both parties, and idempotent submission.

**Independent Test**: Create Alice and Bob, copy Bob's address from Receive, transfer from Alice, verify exact balances and counterparty history for both, replay the same submission ten times, and verify malformed, unknown, self, mismatched, gas, and insufficient-funds attempts leave both wallets unchanged.

### Tests for User Story 3

> Write these tests first and confirm they fail because two-wallet transfer commits and incoming history are not implemented.

- [ ] T044 [P] [US3] Add Rust tests for zero-fee two-wallet transfer, sender operation and recipient receive transaction, counterparty attribution, exact full-balance transfer, unknown/malformed/self recipient and asset/network mismatch rejection, native-gas rejection, insufficient funds, concurrent spends, ten identical replays, changed-payload conflict, and global conservation in `src-tauri/tests/wallet_integration.rs`
- [ ] T045 [P] [US3] Add incoming/outgoing direction and counterparty display assertions in `tests/component/activity.test.tsx`
- [ ] T046 [P] [US3] Extend the desktop sample E2E journey with Receive-to-Send address copying, sender/recipient balances and history, unknown/self recipient rejection, and idempotent replay in `tests/e2e/native-sample.spec.ts`

### Implementation for User Story 3

- [ ] T047 [US3] Implement receive-address resolution and atomic zero-fee private transfer in `src-tauri/src/wallet/handlers.rs`, creating linked outgoing and independent incoming records according to `data-model.md` `TransactionRecord.role`, `TransactionRecord.source`, `TransactionRecord.state`, `TransactionRecord.operationId`, `TransactionRecord.attributionId`, `TransactionRecord.value`, `TransactionRecord.fee`, `TransactionRecord.counterparty`, and `TransactionRecord.updatedAt`, while rejecting the `ProtocolTreasury.address` and self-recipient destinations
- [ ] T048 [P] [US3] Label local receive transactions as incoming transfers and show their counterparty in `src/features/activity/ActivityList.tsx`
- [ ] T049 [US3] Show transfer direction, other party, exact amount, zero fee, completion state, and recorded time in `src/features/activity/OperationDetails.tsx`
- [ ] T050 [US3] Run the US3 Rust, component, and native-sample E2E scenarios from `specs/002-minimal-wallet-engine/quickstart.md` and append their separate results to `docs/execution-record.md`

**Checkpoint**: US3 provides a balanced, replay-safe sender/recipient journey on the existing Receive, Send, and Activity screens.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Complete session lifecycle behavior and validate all stories, native isolation, the unchanged browser demo, and the built Windows desktop application.

- [ ] T051 [P] Add failing Rust reset tests for removal of wallets, balances, treasury fees, quotes, operations, transactions, creation keys, and old idempotency entries, plus same-reset-key replay and changed-key conflicts in `src-tauri/tests/wallet_integration.rs`
- [ ] T052 [P] Add failing frontend reset and clean-restart assertions in `tests/component/wallet-lifecycle.test.tsx` and `tests/e2e/native-sample.spec.ts`
- [ ] T053 Implement keyed `reset_sample_session` as a fresh-state atomic replacement in `src-tauri/src/wallet/handlers.rs` and `src-tauri/src/wallet/state.rs`, retaining only the reset request's own idempotency entry and enforcing the sample-only `resetSample` capability
- [ ] T054 Wire capability-gated reset and local discovery/recovery/form clearing into `src/session/wallet-scope.ts`, `src/features/onboarding/SampleWalletSetup.tsx`, and `src/app/App.tsx`
- [ ] T055 Run quickstart Tracks A-D in `specs/002-minimal-wallet-engine/quickstart.md`, including both production entries and release isolation for `dist/native/`, and append separate contract, Rust, frontend, demo, native-profile, and sample E2E outcomes to `docs/execution-record.md`
- [ ] T056 Run the desktop executable build and every interactive Windows WebView2 scenario in `specs/002-minimal-wallet-engine/quickstart.md`, then append build and interactive evidence separately to `docs/execution-record.md`
- [ ] T057 Finalize the non-generated integration and verification notes in `docs/rust-handoff.md` and `docs/execution-record.md`, explicitly marking any unrun cryptography, live-service, or on-chain tracks Out of Scope and recording every remaining gap

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No implementation dependencies; establish failing 0.4.0 fixtures and tests first.
- **Foundational (Phase 2)**: Depends on Setup. T004-T006 establish the contract; adapter, engine, and shell work follows. This phase blocks every story.
- **US1 (Phase 3)**: Depends on Foundational completion and supplies named wallets used by later stories.
- **US2 (Phase 4)**: Depends on US1 wallet provisioning; adds the shared quote/operation execution path.
- **US3 (Phase 5)**: Depends on US1 wallet provisioning and US2 operation/idempotency infrastructure; its two-party behavior remains independently testable once those shared prerequisites are complete.
- **Polish (Phase 6)**: Depends on all desired stories; reset and full acceptance cover the integrated session.

### User Story Dependencies

- **User Story 1 (P1)**: No dependency on another story.
- **User Story 2 (P1)**: Integrates with US1 wallet creation and balance reads, with independent shield/unshield acceptance tests.
- **User Story 3 (P2)**: Integrates with US1 wallets and US2 quote/operation primitives, with independent transfer acceptance tests.

### Within Each User Story

- Write the story's tests first and confirm the intended failures.
- Implement records and validation before state transitions.
- Complete backend behavior before wiring existing frontend journeys.
- Run the story's independent test checkpoint before moving to the next priority.

### Parallel Opportunities

- T002 and T003 can proceed in parallel after the shared fixture corpus T001 is ready.
- T007 and T008 can proceed in parallel; T012, T013, and T014 are separate engine modules and can also be parallelized after the Rust bindings exist.
- Each story's Rust, component, and E2E test tasks touch different files and can be written in parallel.
- US1 UI tasks T028 and T029 can proceed in parallel after their backend/session dependencies are ready.
- US2 UI tasks T039, T040, and T041 can proceed in parallel after backend quote behavior is defined.
- US3 T048 can proceed alongside final transfer review work T049 only if their shared activity test expectations are already settled; they touch different source files.
- Reset tests T051 and T052 can be written in parallel.

---

## Parallel Example: User Story 1

```text
T022: Add Rust wallet provisioning and isolation tests in src-tauri/tests/wallet_integration.rs
T023: Add named creation and switching component tests in tests/component/wallet-lifecycle.test.tsx
T024: Add the desktop create/inspect/switch journey in tests/e2e/native-sample.spec.ts

After backend/session prerequisites:
T028: Implement src/features/onboarding/SampleWalletSetup.tsx
T029: Implement wallet labels in src/features/onboarding/WalletSwitcher.tsx
```

## Parallel Example: User Story 2

```text
T032: Add Rust fee, precision, concurrency, and conservation tests in src-tauri/tests/wallet_integration.rs
T033: Add direct-payment and quote component tests in tests/component/shield.test.tsx and related payment test files
T034: Add debit/fee/credit activity tests in tests/component/activity.test.tsx
T035: Add shield/unshield E2E coverage in tests/e2e/native-sample.spec.ts

After backend quote behavior:
T039: Update PaymentForm.tsx and SubmissionMethod.tsx
T040: Update ShieldForm.tsx, ShieldFlow.tsx, and useQuote.ts
T041: Update src/session/recovery.ts
```

## Parallel Example: User Story 3

```text
T044: Add Rust two-wallet transfer and replay tests in src-tauri/tests/wallet_integration.rs
T045: Add incoming/outgoing activity tests in tests/component/activity.test.tsx
T046: Add transfer E2E coverage in tests/e2e/native-sample.spec.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and the failing contract fixtures.
2. Complete the Foundational IPC 0.4.0, engine, adapter, and shell prerequisites.
3. Complete US1 named wallet creation, opening balances, empty activity, and switching.
4. Stop and run the US1 independent test before enabling financial operations.

### Incremental Delivery

1. Deliver Setup + Foundational + US1 as the wallet-inspection MVP.
2. Add US2 and validate exact fee-bearing shield/unshield behavior independently.
3. Add US3 and validate balanced two-wallet transfers and replay independently.
4. Add reset and complete all automated and interactive desktop acceptance checks.

### Parallel Team Strategy

1. Complete the shared contract and engine foundation together.
2. Assign Rust, frontend component, and E2E test work within a story in parallel.
3. Integrate each story at its checkpoint before starting dependent story work.

---

## Notes

- [P] tasks use different files and have no dependencies on incomplete tasks.
- [US1], [US2], and [US3] labels map directly to the stories in `specs/002-minimal-wallet-engine/spec.md`.
- `data-model.md` remains canonical for every cited field constraint; task text does not replace those definitions.
- Never hand-edit `src/backend/generated/` or the generated block in `docs/rust-handoff.md`.
- Keep the offline browser demo's user-visible behavior unchanged and keep all authoritative sample state in Rust.
- Preserve Playwright trace/screenshot/video disabling and test-output redaction.
- Commit only when explicitly requested, even though individual tasks may form logical commit groups.
