# Implementation Plan: Minimal Wallet Engine

**Branch**: `002-minimal-wallet-engine` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-minimal-wallet-engine/spec.md`

## Summary

Build an authoritative, in-memory minimal sample wallet engine in the Tauri Rust desktop backend (`src-tauri/src/wallet/`) that powers the existing React/TypeScript wallet journeys (named sample wallet creation and switching, funding vs private balances, receive addresses, shield, unshield, two-wallet private transfers, activity inspection, and session reset) with zero cryptography, signing, proving, or blockchain access. To deliver this cleanly as the incremental foundation for the future RAILGUN wallet engine, bump the single authoritative IPC wire contract (`specs/001-privacy-wallet-frontend/contracts/ipc-schema.json`) from `0.3.0` to `0.4.0` (adding named sample wallet creation, wallet labels, `Method::Direct`, `Transaction.counterparty`, `Capabilities.resetSample`, and `reset_sample_session`), declare a closed desktop sample/evaluation capability profile, compute RAILGUN-style shield/unshield protocol fees (`floor(amount × feeBps / 10000)`, default 25 bps, credited to a fictitious non-user protocol treasury) using overflow-free `u128` integer arithmetic, and register only the 20 least-privilege Tauri commands required by the desktop shell while leaving the offline browser demo unchanged.

## Technical Context

**Language/Version**:
- Backend / Desktop Shell: Rust `stable-x86_64-pc-windows-msvc` (Edition 2021, pinned via `rust-toolchain.toml`)
- Frontend UI: TypeScript `6.0.3` (strict mode), React `19.2.7`, Node `24.x`

**Primary Dependencies**:
- Backend (`src-tauri/Cargo.toml`): `tauri = "=2.11.5"`, `serde = "=1.0.229"`, `serde_json = "=1.0.151"`, `tauri-build = "=2.6.3"`, dev-dep `jsonschema = "=0.65.0"`. **Zero new Cargo crates required** (pure `std::sync::Mutex`, `std::collections`, overflow-free `u128` math, and zero-dependency `std::time::SystemTime` UTC RFC-3339 formatter).
- Frontend (`package.json`): `@tauri-apps/api = "2.11.0"`, `react = "19.2.7"`, `react-dom = "19.2.7"`, `vite = "8.1.5"`, `ajv = "8.20.0"` (contract validator generation). **Zero new npm dependencies required.**

**Storage**: Authoritative in-memory Rust session state (`Arc<Mutex<WalletState>>` managed by Tauri) — intentionally non-persistent across full app restarts and clearable on demand via `reset_sample_session`. Zero WebView persistence.

**Testing**:
- Rust: `cargo test --locked --manifest-path src-tauri/Cargo.toml` (domain unit/precision/concurrency/idempotency/conservation tests, shell handler & navigation guard tests, `contract_fixtures` cross-language JSON schema + serde round-trip tests)
- IPC Contract: `npm run contracts:check`, `npm run test:contract` (PowerShell 7.5+ `check-contract.ps1` + generator tests), `npm test -- tests/contract`
- Frontend: `npm run lint`, `npm run typecheck`, `npm run test:setup`, `npm run test:unit` (Vitest + Testing Library), `npm run check:release-isolation`, `npm run test:e2e` (Playwright Chromium with traces/screenshots/video disabled)
- Desktop Shell: `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `npm run tauri -- build --no-bundle`, and Windows WebView2 interactive launch checks

**Target Platform**: Windows 11 x64 desktop application (Tauri 2 + WebView2, `x86_64-pc-windows-msvc`); offline browser demo remains unchanged on Chromium/modern browsers.

**Project Type**: Desktop application (React/TypeScript frontend + Tauri Rust shell + pure-Rust wallet engine domain module).

**Performance Goals**: Instantaneous (<10 ms) in-memory quote estimation, atomic operation commit, balance/activity reads, and wallet switching; single-mutex critical sections complete in microseconds with zero I/O or network calls.

**Constraints**:
- Zero cryptography, real keys, seeds, recovery phrases, signing, proving, or network/RPC access (FR-016).
- Exact `u128` integer arithmetic only; zero floating-point math; canonical decimal strings over IPC; overflow-free basis-point fee calculation across the full `u128` range.
- Strict CSP, local-only navigation allowlist (`is_allowed_navigation`), popup denial (`NewWindowResponse::Deny`), and least-privilege main-window Tauri capability grants (20 commands + event listen/unlisten).
- Native bundle (`dist/native/`) must contain zero demo/mock code or demo fixture tokens and never fall back to demo mode.

**Scale/Scope**: Single-user desktop evaluation session supporting multiple named sample wallets, 1 fictitious EVM-style network (`9001`), 1 public-only native gas asset (`sGAS`, 18 decimals), 2 fictitious ERC-20 tokens (`sWGAS` 18 decimals, `sUSD` 6 decimals), 1 fictitious non-user protocol treasury, 39 IPC `0.4.0` contract commands (20 registered in desktop shell), and full US1/US2/US3 journeys on existing screens.

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-evaluated after Phase 1 design. All gates PASS with zero violations.*

| Constitution Principle | Pre-Research Gate | Post-Design Re-Check | Design Evidence |
| --- | --- | --- | --- |
| **I. Frontend isolation** | PASS | PASS | Desktop entry `src/app/native.tsx` binds only `createNativeClient()`. `src-tauri/src/wallet/` is sole authority for wallets, balances, fees, validation, and activity. `SampleOnboarding.tsx` and `src/backend/mock/` stay strictly demo-only; new `SampleWalletSetup.tsx` is capability-gated with zero mock imports, preserving `scripts/check-release-isolation.mjs`. |
| **II. IPC contracts** | PASS | PASS | Single authoritative schema `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` bumped cleanly `0.3.0` → `0.4.0` (`39` commands: `20` reads, `19` writes). Closed tagged unions (`WalletSetup::SampleNamed`, `Method::Direct`), omitted absent fields, explicit null rejection, canonical `UInt`/`Positive` strings, UTC timestamps, and cross-language fixtures verified in TS and Rust. |
| **III. Security** | PASS | PASS | Zero secrets, keys, signing, proving, or chain access (FR-016). Desktop `bootstrap.ts` accepts only closed `railgun` protected or closed `sample` evaluation profiles (rejecting mixed/simulated `railgun` authority). Least-privilege `src-tauri/capabilities/main.json` grants only the 20 needed commands + 2 event permissions. Rust validates every command independently; CSP, navigation, and popup guards remain unchanged. |
| **IV. Data integrity** | PASS | PASS | All base-unit amounts and fees use canonical decimal strings over IPC and overflow-free `u128` arithmetic in Rust (`q * feeBps + (r * feeBps) / 10000`). Native gas (`sGAS`) stays public-only and is rejected for shield/unshield/transfer. Funding and private balances are separate and conserved (`debit = fee + credit`, treasury receives fees). Quote expiry and parameter binding verified on `create_operation`. |
| **V. State recovery** | PASS | PASS | All write commands (`create_wallet`, `create_operation`, `reset_sample_session`) enforce `idempotencyKey` replay and payload conflict detection (`ErrorCode::Conflict`). `list_operations` supports `creationKey` lookup. Operations complete atomically on creation inside one mutex lock; `wallet-refresh` notices emit only minimal topics without addresses or values. |
| **Dependencies & Verification** | PASS | PASS | Zero new npm or Cargo runtime dependencies. `quickstart.md` separates contract, Rust domain, Rust shell, frontend unit/component, release-isolation, E2E, desktop build, and interactive Windows WebView2 evidence. |

## Project Structure

### Documentation (this feature)

```text
specs/002-minimal-wallet-engine/
├── plan.md                        # This implementation plan
├── research.md                    # Phase 0 technical decisions and trade-offs
├── data-model.md                  # Phase 1 domain entities, invariants, and arithmetic rules
├── quickstart.md                  # Phase 1 automated and interactive validation guide
├── contracts/
│   └── ipc-0.4.0-delta.md         # Phase 1 IPC 0.4.0 wire delta & desktop sample profile contract
└── tasks.md                       # Phase 2 output (/speckit-tasks command - NOT created here)
```

### Source Code (repository root)

```text
specs/001-privacy-wallet-frontend/
├── backend-functions.md           # Single authoritative 39-command IPC 0.4.0 inventory
└── contracts/
    ├── ipc-schema.json            # Single authoritative IPC 0.4.0 wire schema
    ├── README.md                  # Updated 0.4.0 desktop sample profile & wire rules
    └── check-contract.ps1         # Updated 0.4.0 schema/inventory/drift checks

src-tauri/
├── build.rs                       # AppManifest::commands aligned to 20 sample-engine commands
├── capabilities/
│   └── main.json                  # Least-privilege grants for main window (20 commands + 2 event perms)
├── src/
│   ├── main.rs                    # Existing desktop entry point (unchanged)
│   ├── lib.rs                     # Thin Tauri command handlers, window/nav guards, WalletHandle wiring
│   ├── contract.rs                # Hand-maintained IPC 0.4.0 Rust serde bindings & SafeError
│   └── wallet/                    # Pure-Rust minimal wallet engine (zero Tauri dependency)
│       ├── mod.rs                 # WalletEngine facade, WalletHandle (Arc<Mutex<WalletState>>), Clock trait
│       ├── config.rs              # Sample network (9001), assets (sGAS/sWGAS/sUSD), opening balances, feeBps
│       ├── state.rs               # Authoritative wallets, balances, treasury, quotes, ops, txs, idempotency
│       ├── arithmetic.rs          # Canonical u128 decimal parsing, overflow-free fee math, UTC formatter
│       ├── addresses.rs           # Sample public/private/treasury address formatting & validation
│       └── handlers.rs            # Command validation, atomic transitions, pagination, unsupported rejections
└── tests/
    ├── contract_fixtures.rs       # Updated 0.4.0 JSON Schema + serde round-trip fixture verification
    └── wallet_integration.rs      # Precision, fee boundary, idempotency, concurrency, conservation & reset tests

src/
├── app/
│   ├── bootstrap.ts               # Closed railgun vs desktop sample capability profile gating
│   ├── App.tsx                    # Sample evaluation banner, SampleWalletSetup wiring, LockControls gating
│   └── NativeUnavailable.tsx      # Updated incompatibility guidance if needed
├── backend/
│   ├── client.ts                  # CONTRACT_VERSION = '0.4.0', resetSampleSession typed method
│   ├── validation.ts              # 39-command read/write registry including reset_sample_session
│   ├── generated/                 # Regenerated by `npm run contracts:generate` (never hand-edited)
│   ├── native/client.ts           # Unchanged transport layer (supports all commands via typed client)
│   └── mock/                      # Updated only for 0.4.0 schema conformance (offline demo UX unchanged)
├── session/
│   ├── wallet-scope.ts            # Named sample wallet creation & session reset actions
│   └── recovery.ts                # Allow subsequent estimates after terminal completed operations
└── features/
    ├── onboarding/
    │   ├── SampleWalletSetup.tsx  # Capability-gated named sample wallet creation & session reset UI
    │   └── WalletSwitcher.tsx     # Display wallet label alongside walletId
    ├── payments/
    │   ├── ShieldForm.tsx         # Gate signer checks on authorize/submit capabilities
    │   ├── ShieldFlow.tsx         # Pass capability-derived signer requirement to useQuote
    │   ├── PaymentForm.tsx        # Support Method::Direct (fundingTotal mode, funding address helper on unshield)
    │   ├── SubmissionMethod.tsx   # Render direct sample execution disclosure without gas/broadcaster checks
    │   └── useQuote.ts            # Respect capability-derived signer requirement in shield prerequisites
    └── activity/
        ├── ActivityList.tsx       # Display incoming local transfer label and counterparty
        └── OperationDetails.tsx   # Display source debit, itemized fee, destination credit, recorded time, counterparty

scripts/
└── check-native-compatibility.mjs # Updated least-privilege permission allowlist (20 commands + 2 event perms)

tests/
├── contract/
│   ├── fixtures/messages.json     # Updated 0.4.0 accepted/rejected cross-language corpus
│   ├── schema.test.ts             # Updated 0.4.0 command/fixture assertions
│   └── adapters.test.ts           # Adapter tests for 0.4.0 commands including reset_sample_session
├── unit/ & component/             # Focused tests for bootstrap profile gating, SampleWalletSetup, direct payments, activity
└── e2e/                           # Updated 0.4.0 native RAILGUN profiles + new desktop sample-profile E2E journeys

docs/
├── rust-handoff.md                # Regenerated 39-command table + appended 0.4.0 handoff entry
└── execution-record.md            # Appended verification evidence per phase/checkpoint
```

**Structure Decision**: Retain the repository's existing desktop-app layout (`src/` frontend + `src-tauri/` Rust backend/shell) and introduce a pure-Rust `src-tauri/src/wallet/` domain module with zero Tauri coupling so future features (real custody, cryptography, proving, chain sync) can replace or extend engine internals behind the same IPC contract and thin Tauri command handlers without rewriting the shell or UI.

## Complexity Tracking

No Constitution Check violations exist; this table is intentionally empty.
