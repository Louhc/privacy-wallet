# Phase 0 Research: Minimal Wallet Engine

**Feature**: `002-minimal-wallet-engine`  
**Date**: 2026-12-14  
**Spec**: [spec.md](spec.md)

## Research Summary

Every technical unknown from the specification, constitution, and existing `001-privacy-wallet-frontend` codebase has been resolved against the live repository. No external runtime dependencies (npm or Cargo) are needed, and all changes preserve the single authoritative IPC contract workflow, native release isolation, and RAILGUN incremental extension path.

---

## 1. Versioned IPC Contract Evolution (`0.3.0` → `0.4.0`)

- **Decision**: Bump the single authoritative wire contract at `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` (and `specs/001-privacy-wallet-frontend/backend-functions.md`) from `0.3.0` to `0.4.0`, expanding the command inventory from 38 commands (20 reads, 18 writes) to 39 commands (20 reads, 19 writes).
- **Rationale**:
  - `AGENTS.md` designates `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` as the single generator and verification target across the repository.
  - `002-minimal-wallet-engine` requires breaking/additive wire changes that cannot be expressed cleanly in `0.3.0`:
    1. **Desktop sample/evaluation profile acceptance**: `0.3.0` contract rules and `src/app/bootstrap.ts` unconditionally reject `profile: "sample"` in desktop builds.
    2. **Named sample wallets (FR-002)**: `0.3.0` restricts `Sample` to `sampleA | sampleB` and has no `label` field on `WalletSummary` or `Wallet` (both enforce `additionalProperties: false`).
    3. **Direct local sample execution method (FR-014, FR-019)**: `0.3.0` `Method` is `"broadcaster" | "selfRelay"`, both of which carry broadcaster-fee or public-signer requirements incompatible with declaring signing, proving, and gas fees unavailable/not required.
    4. **Session reset (FR-015)**: `0.3.0` has no command or capability flag to reset sample session state.
    5. **Incoming transfer counterparty visibility (FR-012, US3 AC2)**: Recipient wallets receive independent `Transaction` records (`role: "receive"`) without an `Operation`, and `0.3.0` `Transaction` has no `counterparty` field.
  - Bumping `Version` to `"0.4.0"` rejects `0.1.0`, `0.2.0`, and `0.3.0` across every message branch and enforces mechanical synchronization across TypeScript (`scripts/generate-contracts.mjs`), PowerShell (`check-contract.ps1`), Rust (`src-tauri/src/contract.rs`), and shared fixtures (`tests/contract/fixtures/messages.json`).
- **Alternatives considered**:
  - *Separate sample-only IPC schema or commands*: Rejected by Spec Clarification Q2 and FR-018/FR-020; would duplicate screens and break the incremental foundation for the full RAILGUN engine.
  - *Reusing `0.3.0` with overloaded `walletId` strings and `"selfRelay"`*: Rejected because `Id` forbids whitespace (`^\S+$`), `additionalProperties: false` blocks adding `label`/`counterparty`, and `"selfRelay"` requires public signing and displays misleading privacy/gas disclosures.

---

## 2. Explicit Sample/Evaluation Capability Profile & Native Gate Separation

- **Decision**: Declare an explicit closed sample/evaluation capability profile in the desktop Rust backend (`profile: "sample"`, `interactions: "simulated"`, `publicSigning: "unavailable"`, `privateSpending: "unavailable"`, `actions: ["view", "receive", "shield", "transfer", "unshield"]`, `methods: ["direct"]`, `userPreparation: false`, `shieldPreparation: false`, `createSample: true`, `importSample: false`, `createProtected: false`, `restoreProtected: false`, `resetSample: true`). Update `src/app/bootstrap.ts` so desktop builds accept **either** a valid `railgun` protected profile **or** this exact closed `sample` evaluation profile, while continuing to reject any hybrid/simulated `railgun` authority (e.g., `profile: "railgun"` with `simulated` authority, `createSample`, `importSample`, or `methods: ["direct"]`) as `incompatible`.
- **Rationale**:
  - Satisfies FR-019 ("marks proving, synchronization, signing, token approval, and recovery-phrase steps as not required or unavailable, and leaves every undeclared capability unavailable") and Constitution Principle I & III.
  - Preserves the security boundary for future `railgun` desktop builds: simulated authority or `direct` execution can never slip into a `railgun` profile, and a `sample` evaluation profile can never claim signing, proving, custody, or real-funds capabilities.
  - Drives a persistent non-dismissible "Sample Evaluation Mode — Fictitious Funds Only" banner in `App.tsx` whenever `gates.profile === 'sample'` (FR-001, FR-016), without importing any demo/mock module into `dist/native/`.
- **Alternatives considered**:
  - *Setting `allowSampleInteractions: true` in `src/app/native.tsx`*: Rejected because it would weaken release isolation (`scripts/check-release-isolation.mjs`), allow simulated authority under `profile: "railgun"`, and pull demo `SampleOnboarding` semantics into native builds.
  - *Declaring `publicSigning: "simulated"` and `privateSpending: "simulated"` in desktop*: Rejected because FR-019 explicitly requires marking signing and authorization steps as not required or unavailable rather than simulating them.

---

## 3. RAILGUN-Aligned Fictitious Network, Assets, Addresses & Protocol Fee Arithmetic

- **Decision**:
  - **Single fictitious EVM-style network**: `chainId = "9001"`, `label = "Sample Evaluation Network (Fictitious)"`, `deploymentId = "eval-railgun-sim-v1"`, `protocolVersion = "sample-bookkeeping-0.1"`, `shieldSpender = { kind: "public", chainId: "9001", value: "sample-contract:9001:shield-vault" }`, `proofResources = []`, `methods = ["direct"]`, `feeAssets = []`.
  - **Assets**:
    - Native gas asset (`NetworkStatus.gasAsset`, public funding balance only, never shieldable/transferable): `assetId = "eval-gas"`, `symbol = "sGAS"`, `decimals = "18"`.
    - Wrapped-native-like ERC-20 token: `assetId = "eval-wgas"`, `symbol = "sWGAS"`, `decimals = "18"`, `contract = "sample-contract:9001:wgas"`.
    - Stablecoin-like ERC-20 token: `assetId = "eval-usd"`, `symbol = "sUSD"`, `decimals = "6"`, `contract = "sample-contract:9001:susd"`.
  - **Disclosed opening balances per new wallet** (no activity entries generated):
    - Funding (public) account: `10 sGAS` (`10000000000000000000`), `25 sWGAS` (`25000000000000000000`), `1000 sUSD` (`1000000000`).
    - Private spendable wallet balance: `5 sWGAS` (`5000000000000000000`), `250 sUSD` (`250000000`).
  - **Visibly sample addresses**:
    - Funding account address: `{ kind: "public", chainId: "9001", value: "sample-pub:9001:wallet-<n>" }`.
    - Receive (private) address: `{ kind: "private", applicability: "universal", value: "sample-addr:wallet-<n>" }` (works seamlessly on Receive, Shield, and Send where `PaymentForm` defaults private destinations to `universal`, and is visibly non-real).
    - Protocol treasury destination (non-user account): `{ kind: "public", chainId: "9001", value: "sample-treasury:9001:protocol" }`.
  - **Exact integer arithmetic (`u128`) & overflow-free protocol fee**:
    - Default `fee_bps: u16 = 25` (configurable on the Rust engine struct, validated `< 10_000`).
    - For shield and unshield: write `amount = q * 10_000 + r` (`q = amount / 10_000`, `r = amount % 10_000`), then `fee = q * fee_bps + (r * fee_bps) / 10_000` and `net = amount - fee`.
    - For private transfer: `fee = 0`, `net = amount`.
    - Because `fee_bps < 10_000` and `amount >= 1`, `fee` never overflows `u128`, `fee < amount`, `net >= 1`, and `debit == fee + net` holds identically across the entire `u128` range.
- **Rationale**:
  - Satisfies FR-003, FR-004, FR-004a, FR-007a, FR-014a, SC-002, SC-004 with zero external math crates (complying with `docs/dependency_policy.md`).
  - Distinct identifiers (`9001`, `eval-*`, `sample-addr:wallet-*`, `sample-contract:9001:*`) cannot collide with real deployed tokens/addresses or with `001` browser-demo fixture tokens checked by `scripts/check-release-isolation.mjs`.
  - Non-zero opening balances in both funding and private accounts allow immediate inspection of separate non-combined balances (US1 AC2) and immediate testing of shield, unshield, and transfers without fabricated activity entries (FR-004, US1 AC3).
- **Alternatives considered**:
  - *Adding `num-bigint` or `rust_decimal`*: Unnecessary; `u128` covers up to `3.4 × 10^38` base units (far above realistic 18-decimal balances) and quotient/remainder decomposition avoids multiplication overflow completely.
  - *Starting private balances at zero*: Would prevent US1 AC2 from verifying separate non-zero funding and private balances immediately after wallet creation and would require shielding before testing unshield/transfer.

---

## 4. Rust Engine Domain Architecture, Atomicity, Idempotency & Timestamps

- **Decision**:
  - Isolate all wallet domain logic in a pure-Rust module tree `src-tauri/src/wallet/` (`mod.rs`, `config.rs`, `state.rs`, `arithmetic.rs`, `addresses.rs`, `handlers.rs`) with **zero `tauri` imports**.
  - Expose the engine through the `WalletEngine` facade. Wrap authoritative in-memory `WalletState` in `WalletHandle(Arc<Mutex<WalletState>>)` (with injectable clock trait for deterministic quote-expiry and timestamp tests) and attach it via `tauri::Builder::manage(...)` in `src-tauri/src/lib.rs`.
  - Implement UTC RFC-3339 / ISO-8601 formatting (`YYYY-MM-DDTHH:MM:SSZ`) directly from `std::time::SystemTime` using standard civil-calendar conversion (zero external `chrono`/`time` crate needed).
  - Execute every write (`create_wallet`, `create_operation`, `reset_sample_session`) inside a single mutex lock with **idempotency lookup first**, followed by **complete validation before any state mutation**, followed by **atomic commit** of balances, treasury, operation, linked/recipient transaction records, and idempotency entry.
  - Never panic (`unwrap`/`expect`) in command handlers; map lock poisoning to `SafeError { code: Unavailable, message: Unavailable, retry: ReadAgain }`.
- **Rationale**:
  - Satisfies FR-008 (atomic debit/credit), Edge Cases (concurrent competing spends serialized with no negative balances), FR-013 & SC-005 (idempotent replay returns original completed result even after quote consumption/expiry; payload mismatch returns `ErrorCode::Conflict`), FR-017 & FR-020 (Rust backend is sole authority and serves as the clean foundation for future custody/crypto/proving/chain modules behind the same command interface).
  - Zero new Cargo dependencies avoids security review risk and keeps `Cargo.lock` minimal.
- **Alternatives considered**:
  - *Adding `chrono` or `time` crates*: Rejected under dependency minimization; UTC second-precision timestamps from `UNIX_EPOCH` require ~20 lines of pure, unit-tested `std` Rust.
  - *Per-wallet locks*: Rejected because two-wallet transfers mutate sender and recipient atomically; a single coarse `Mutex<WalletState>` guarantees deadlock-free linearizability for single-user desktop sessions with microsecond critical sections.

---

## 5. Least-Privilege Tauri Shell & Native Compatibility Alignment

- **Decision**:
  - Register **only the 20 Tauri commands** actually used by the sample wallet engine in `src-tauri/src/lib.rs` (`tauri::generate_handler!`), `src-tauri/build.rs` (`AppManifest::commands`), and `src-tauri/capabilities/main.json` (plus `core:event:allow-listen` and `core:event:allow-unlisten`):
    - Startup & discovery (5): `get_app_health`, `get_capabilities`, `list_networks`, `get_network_status`, `list_assets`
    - Wallet lifecycle & holdings (7): `list_wallets`, `create_wallet`, `get_wallet`, `get_public_account`, `get_public_balances`, `get_private_balances`, `get_sync_status`
    - Execution, activity & reset (8): `estimate_operation`, `create_operation`, `list_operations`, `get_operation`, `list_transactions`, `get_transaction`, `list_pending_requests`, `reset_sample_session`
  - Keep the remaining 19 unsupported commands (`import_wallet`, `unlock_wallet`, `lock_wallet`, `select_public_account`, `start_sync`, `get_artifact_status`, `ensure_artifacts`, `prepare_shield`, `approve_operation_token`, `start_proving`, `authorize_operation`, `submit_operation`, `cancel_operation`, `list_contacts`, `create_contact`, `update_contact`, `delete_contact`, `get_settings`, `update_settings`) unregistered and ungranted in the shell, while the domain engine router still explicitly rejects them with `ErrorCode::Unsupported` in Rust unit tests.
  - Update `scripts/check-native-compatibility.mjs` to enforce this exact 22-entry permission allowlist (20 commands + 2 event grants) on `src-tauri/capabilities/main.json`, while preserving all CSP, window (`create: false`), navigation guard, popup denial, and release-isolation checks unchanged.
- **Rationale**:
  - Strictly follows Constitution Principle III ("Enforce least privilege per window for commands, plugins and system access") and `src-tauri/AGENTS.md`.
  - Preserves all security guards and keeps `dist/native/` 100% free of demo/mock modules.
- **Alternatives considered**:
  - *Registering all 39 commands with stub `Unsupported` handlers*: Rejected because granting capability permissions for 19 unavailable commands violates least-privilege window permissions.

---

## 6. Frontend Journey Adjustments for Existing Screens

- **Decision**: Reuse all existing screens (`App.tsx`, `WalletSwitcher`, `ReceiveAddresses`, `HoldingsDashboard`, `ShieldFlow`/`ShieldForm`, `PaymentFlow`/`PaymentForm`/`SubmissionMethod`/`PaymentReview`, `Activity`/`ActivityList`/`OperationDetails`) with focused capability-driven updates:
  1. **Named sample wallet creation & session reset**: Add a non-demo capability-gated component `src/features/onboarding/SampleWalletSetup.tsx` (rendered only when `!SampleOnboardingComponent && gates.profile === 'sample' && gates.createSample`) with a wallet-name input (sending `WalletSetup::SampleNamed`) and a "Reset sample session" button (gated on `gates.resetSample`, calling `reset_sample_session` and clearing local session/discovery/recovery state). Keep `SampleOnboarding.tsx` strictly demo-only so `check-release-isolation.mjs` remains intact.
  2. **Wallet label display**: Update `WalletSwitcher.tsx` to render `summary.label` / `wallet.label` when present.
  3. **Direct execution & immediate completion**:
     - Update `SubmissionMethod.tsx` and `PaymentForm.tsx` to handle `method === 'direct'` (`amountMode: 'fundingTotal'`, no broadcaster fee token, no gas/signing requirement, accurate sample-execution notice).
     - Update `ShieldForm.tsx` and `useQuote.ts` so `signerAvailable` / `gates.canSign()` are required only when execution requires signing/submission (`gates.canPerformAction('authorize') || gates.canPerformAction('submit')`), not when `direct` immediate completion is active.
     - Update `src/session/recovery.ts` (`canEstimate()`) so a terminal `completed` operation (with zero reservations and no uncertain transactions) permits starting a subsequent estimate on the same screen without forcing a tab switch.
     - Hide `LockControls` when `gates.profile === 'sample' && !gates.canSign() && !gates.canSpendPrivately()` so evaluators are not shown an unsupported Lock button.
     - Pre-populate or offer the wallet's own linked funding address on Unshield when `method === 'direct'` and `account.kind === 'linked'`, while keeping manual editing available for invalid-destination testing.
  4. **Activity & completed-operation transparency**:
     - Update `OperationDetails.tsx` to display `quote.debits` (source debit), itemized `quote.fees`, `quote.net` (destination credit), and `operation.updatedAt` (recorded time) clearly (US2 AC4, FR-011).
     - Update `ActivityList.tsx` and `OperationDetails.tsx` to display `tx.counterparty` when present and distinguish `source: 'local', role: 'receive'` as `"Incoming transfer"` (US3 AC2, FR-012).
- **Rationale**:
  - Delivers the complete US1, US2, and US3 desktop journeys on the existing screens with zero regression to the `001` offline browser demo or dual-profile RAILGUN acceptance tests.
- **Alternatives considered**:
  - *Reusing `SampleOnboarding.tsx` in native builds*: Rejected because `SampleOnboarding.tsx` is tied to `sampleA`/`sampleB` demo profiles and explicitly listed in `FORBIDDEN_NATIVE_SOURCE_PATTERNS` in `scripts/check-release-isolation.mjs`.
