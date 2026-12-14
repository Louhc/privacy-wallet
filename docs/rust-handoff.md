# Privacy Wallet Rust handoff

The [wire schema](../specs/001-privacy-wallet-frontend/contracts/ipc-schema.json)
defines serialized messages. The [function inventory](../specs/001-privacy-wallet-frontend/backend-functions.md)
and [message rules](../specs/001-privacy-wallet-frontend/contracts/README.md)
describe their behavior. Regenerate only the section between the markers below.
Keep dated entries in chronological order.

The [read-only frontend 0.3.0 archive](archive/rust-handoff-frontend-0.3.0.md)
contains the design revision and Phase 1 through 15 history. Preserve it unchanged.
The Phase 15 freeze below is the baseline for subsequent handoff entries.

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

## 2026-12-13 — Phase 15 final frontend artifact and interface note (T158–T163)

**Interface changes**: None. IPC `0.3.0`, the 38-command inventory (20 reads / 18 writes), generated messages and validators, both adapters, Rust `serde` mappings, the two `unavailable` shell probes, CSP/navigation guards and main-window grants remain unchanged. Phase 15 closes frontend/mock behavior within existing obligations: locked-state cleanup, onboarding/account reconciliation, sender-visibility recovery, Shield approval quote guards, partial Activity availability and terminal scanned-receipt accounting.

### Retained artifact for Rust Core integration

A conforming Rust Core service must reuse this exact artifact and IPC schema without editing, regenerating or rebuilding frontend assets:

- **Artifact directory (outside source tree)**: `D:\workspace\privacy-wallet-release-artifacts\001-privacy-wallet-frontend-0.3.0\` (`bundle/` + `manifest.json`)
- **Immutable artifact ID**: `privacy-wallet-native-ipc-0.3.0-58ad29916024`
- **IPC contract**: `0.3.0`
- **Schema**: `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json`, SHA-256 `91c3c70338fa191a52aebdbc91b00967365388ace26e776592aebaff27a93e3e`
- **Bundle root digest**: `283d4e9dfe6726f13efc517228c304b39bd7d45f218c21ffd688a1590f282ea8`
- **Frozen at (UTC)**: `2026-12-13T15:09:07.995Z`
- `assets/index-CWYdJaoL.css` (11,753 bytes): `7f8f39e852441613966e20a113f8b767fc6ffcac073dca1c12ee69bd78ec81c0`
- `assets/index.native-ByjpXD8R.js` (905,560 bytes): `88846b8c5cb9fd000e642421b05baf1467526c85acb05c1db1a1a4d41f9d6fd2`
- `index.native.html` (566 bytes): `9f3dfbe9a0ad07c2853e43bf9b89bb81453545b9acc7bf11d12d841f2b0af718`

Re-verify and package with `npm run acceptance:native -- --verify` and `npm run package:frozen`; neither command rebuilds frontend assets.

### Separated verification evidence

- **Contract**: **Pass** — `contracts:check`, `test:contract`, schema/adapter tests, 38 signatures and 8 drift mutations.
- **Frontend/demo**: **Pass** — Node `v24.21.0`, npm `11.19.0`; lint, typecheck, setup 14/14, all 28 Vitest files, both production entries, release isolation, and Playwright 74/74 at both viewports.
- **Rust mappings**: **Pass** — `rustc 1.100.1` (`x86_64-pc-windows-msvc`), formatting, locked Clippy and locked tests (2 lib + 2 contract fixtures).
- **Desktop shell**: **Pass** — shell suite, normal Tauri release build and frozen packaging with `launchChecked=true`; manifest unchanged before and after packaging.
- **Unchanged production transport replay**: **Pass** — freeze and verify each passed 16/16 with 0 skipped; Profile A 6/6, Profile B 10/10, desktop 8/8, compact 8/8.
- **Real service / Cryptography / On-chain**: **Out of Scope** — fictitious responders establish frontend compatibility only. All 36 non-probe native handlers remain unimplemented and all live handlers remain unverified.

### `SC-009`–`SC-013` handoff coverage matrix

| Criterion | Production paths | Profile A (desktop / compact) | Profile B (desktop / compact) | Outcome |
| --- | --- | --- | --- | --- |
| SC-009 | All eight paths on the identical hashed bundle | 3/3 · 3/3 | 5/5 · 5/5 | Pass |
| SC-010 | Lifecycle/receive/contacts/preferences and changed-config addressing/view-only controls | 1/1 · 1/1 | 2/2 · 2/2 | Pass |
| SC-011 | Self/third-party Shield, both private-spend methods/full-input holds, all eligibility reasons | 2/2 · 2/2 | 1/1 · 1/1 | Pass |
| SC-012 | Exact fees/debits, changed terms/expiry and purpose-specific authorization | 1/1 · 1/1 | 1/1 · 1/1 | Pass |
| SC-013 | Cold-restart pre-ID recovery, scanned receipt and reversal | — | 1/1 · 1/1 | Pass |
| Negative controls | Negative controls and incompatible-fixture detection | — | 2/2 · 2/2 | Pass |

Rust Core integration must repeat applicable journeys with the approved live service and record separate live-service, cryptographic and on-chain evidence before claiming those capabilities.

## 2026-12-14 · Minimal Wallet Engine Phase 1 (T001–T003)

No interface change. Only the shared fixtures and contract tests target IPC
0.4.0. The active schema, generated reference, Rust mappings and two desktop
probes remain at 0.3.0. The new tests require 39 commands, including 19 keyed
writes, and distinguish omitted fields from explicit nulls.

The IPC 0.4.0 and Rust mapping checks both **Failed** as expected. The current
schema and serde reject 0.4.0 and accept 0.3.0. T004–T006 remain pending.
See the [execution record](execution-record.md) for the separate verification
results. Demo and desktop shell were **Not Run**. Live service, cryptography
and on-chain checks were **Out of Scope**.
