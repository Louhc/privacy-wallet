# Quickstart Validation Guide: Minimal Wallet Engine

**Feature**: `002-minimal-wallet-engine`  
**Date**: 2026-12-14  
**Spec**: [spec.md](spec.md) · **Data Model**: [data-model.md](data-model.md) · **Contract Delta**: [contracts/ipc-0.4.0-delta.md](contracts/ipc-0.4.0-delta.md)

Use this guide after implementation to verify every requirement and acceptance scenario end-to-end. Record each verification track separately (`Pass`, `Failed`, `Not Run`, or `Out of Scope`) in `docs/execution-record.md` and `docs/rust-handoff.md`.

---

## 1. Prerequisites & Setup

- **OS / Native Shell**: Windows 11 x64 with WebView2 Runtime, Visual Studio C++ Build Tools, Windows SDK, and `x86_64-pc-windows-msvc` Rust toolchain (pinned in `rust-toolchain.toml`).
- **Node & PowerShell**: Node 24.x, npm pinned in `package.json`, PowerShell 7.5+ (`pwsh`) for contract checks.
- **Dependencies** (from repository root):
  ```powershell
  npm ci
  rustc -vV
  ```

---

## 2. Automated Verification Tracks

Run all commands from the repository root (`d:\workspace\privacy-wallet`).

### Track A — IPC Contract (`0.4.0`) & Cross-Language Parity
```powershell
npm run contracts:check
npm run test:contract
npm test -- tests/contract
cargo test --locked --manifest-path src-tauri/Cargo.toml --test contract_fixtures
```
**Expected outcome**:
- `0.4.0` schema, 39-command inventory (20 reads, 19 writes), generated TypeScript types/validators, and Rust `serde` mappings match with zero drift.
- Superseded versions (`0.1.0`, `0.2.0`, `0.3.0`), unknown fields, explicit nulls, and secret-bearing fields are rejected by both Ajv and Rust `jsonschema` + `serde`.

### Track B — Rust Minimal Wallet Engine & Shell Tests
```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
```
**Expected outcome**:
- Zero formatting diffs, zero Clippy warnings, all unit and integration tests pass:
  - **US1**: Wallet creation with custom labels, disclosed opening balances (`sGAS`, `sWGAS`, `sUSD`), separate funding vs private balances, empty initial activity, multi-wallet isolation.
  - **US2**: Shield and unshield exact debits, `floor(amount * feeBps / 10000)` protocol fee credited to non-user treasury (default `25` bps plus custom `0` bps test), conservation invariant `debit = fee + credit`, immediate completion, insufficient-funds rejection with zero state change.
  - **US3**: Two-wallet private transfer by sample receive address (`fee = 0`), sender operation + recipient incoming `receive` transaction with `counterparty`, unknown/malformed/self-recipient rejection with zero state change.
  - **Precision & Fee Boundaries (SC-004)**: `1` base unit, `399` vs `400` base units at 25 bps (fee 0 → 1), `u128`-scale large valid balance without overflow, overdraft by 1 base unit rejected, native `sGAS` rejected on shield/unshield/transfer.
  - **Idempotency (SC-005)**: Repeating a completed `create_operation` 10 times with the same `idempotencyKey` returns the exact original completed `Operation` with exactly 1 debit/credit/activity record; reusing the key with altered payload returns `ErrorCode::Conflict`.
  - **Concurrency (FR-008)**: Concurrent threads racing to spend the same balance cannot both succeed past available funds and never produce negative balances.
  - **Reset (SC-006)**: `reset_sample_session` removes all wallets, balances, treasury fees, quotes, operations, and transactions.
  - **Shell Guards**: Navigation allowlist, popup denial, command-envelope mismatch rejection, and least-privilege 20-command registration pass.

### Track C — Frontend Static Checks, Unit/Component Tests & Release Isolation
```powershell
npm run lint
npm run typecheck
npm run test:setup
npm run test:unit
npm run build:demo
npm run build
npm run check:release-isolation
```
**Expected outcome**:
- Zero ESLint warnings, zero TypeScript errors, all Vitest unit/component tests pass (including `bootstrap.ts` desktop sample vs `railgun` profile gating, `SampleWalletSetup`, `PaymentForm` `direct` mode, `OperationDetails` fee/debit/credit display, and `ActivityList` incoming transfer counterparty display).
- `dist/native/` contains zero demo/mock modules, fixtures, or demo tokens.

### Track D — Browser & Native-Profile E2E Journeys
```powershell
npm run test:e2e
```
**Expected outcome**:
- Existing `001` offline browser demo journeys remain green (demo unchanged).
- Native RAILGUN dual-profile checks (`profile: "railgun"`) remain green under `0.4.0`.
- Desktop sample-profile E2E journeys exercise US1, US2, US3, invalid-operation rejection, idempotent replay, and session reset through the real `App` + `NativeClient` transport boundary.

### Track E — Desktop Executable Build
```powershell
npm run tauri -- build --no-bundle
```
**Expected outcome**:
- `src-tauri/target/release/privacy-wallet.exe` builds cleanly with `--locked` Cargo dependencies and regenerated least-privilege permissions for the 20 registered commands.

---

## 3. Interactive Desktop Validation Scenarios (Windows WebView2)

Launch the desktop app via `npm run tauri -- dev` (or run the built `src-tauri/target/release/privacy-wallet.exe`).

1. **Evaluation Mode Disclosure (FR-001, FR-016, FR-019)**:
   - Verify startup completes with IPC `0.4.0` and displays the persistent **Sample Evaluation Mode — Fictitious Funds Only** banner.
   - Verify no recovery phrase, password, signing, token approval, sync, or proving controls are offered, and Contacts/Preferences/Lock controls remain disabled/absent.
2. **US1 — Create Named Wallets & Inspect Separate Balances**:
   - Create wallet `"Alice"` → verify disclosed opening balances appear (`10 sGAS` public gas, `25 sWGAS` and `1000 sUSD` public funding; `5 sWGAS` and `250 sUSD` private spendable) and Activity is empty.
   - Create wallet `"Bob"` → switch between `"Alice"` and `"Bob"` and confirm each displays its own unique `sample-addr:wallet-*` receive address, balances, and activity.
3. **US2 — Shield & Unshield with Itemized Protocol Fee**:
   - On `"Alice"`, Shield `100 sUSD`:
     - Review shows requested amount `100 sUSD`, itemized protocol fee `0.25 sUSD` (`250000` units at 25 bps), and net credit `99.75 sUSD`.
     - Confirm → completes immediately; funding `sUSD` decreases by `100` (`900 sUSD`), private `sUSD` increases by `99.75` (`349.75 sUSD`), and Activity shows 1 completed shield operation with debit, fee, and net credit (`debit = fee + credit`).
   - On `"Alice"`, Unshield `10 sUSD` to Alice's funding address:
     - Review shows `10 sUSD`, fee `0.025 sUSD`, net credit `9.975 sUSD`.
     - Confirm → completes immediately; private `sUSD` decreases by `10`, funding `sUSD` increases by `9.975`.
   - Attempt to Shield or Unshield more than available balance → verify specific insufficient-funds error and unchanged balances/activity.
4. **US3 — Two-Wallet Private Transfer**:
   - Switch to `"Bob"`, copy Bob's `sample-addr:wallet-2` from Receive.
   - Switch to `"Alice"`, open Payments → Private transfer, select `sUSD`, enter `50`, paste Bob's receive address.
   - Review shows `50 sUSD`, zero fees, net `50 sUSD`, direct sample execution.
   - Confirm → completes immediately; Alice's private `sUSD` decreases by `50`, Alice's Activity shows the completed outgoing transfer to Bob's address.
   - Switch to `"Bob"` → Bob's private `sUSD` increased by `50` and Bob's Activity shows the incoming transfer from Alice's address.
   - Attempt transfer to `sample-addr:wallet-999` (unknown recipient) and to Alice's own address → verify rejection with specific reason and unchanged balances.
5. **Session Reset & Restart (FR-015, SC-006)**:
   - Click **Reset sample session** → verify all wallets, balances, and activity disappear cleanly and wallet list returns to empty.
   - Create a wallet, close the desktop app, and relaunch → verify a clean empty session starts with no persisted prior state.
