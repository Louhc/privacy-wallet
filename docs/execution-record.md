# Privacy Wallet active execution record

The [read-only frontend 0.3.0 archive](archive/execution-record-frontend-0.3.0.md)
contains the verbatim pre-implementation review and Phase 1–15 history. Preserve that
archive unchanged. Append new active entries with their commands, environment,
separated evidence categories, outcomes, and gaps. Record aggregate results and
invented identifiers only; never attach wallet payloads.

## Active baseline: frontend 0.3.0 freeze (T163)

T114–T121 and T158–T163 are complete; no frontend task remains open. The accepted
artifact and evidence below are the final Phase 15 freeze, frozen at
`2026-12-13T15:09:07.995Z`.

### Tool versions and environment

- Windows 11 x64; Node `v24.21.0`; npm `11.19.0`; PowerShell `7.7.1`.
- Rust `rustc 1.100.1` (`x86_64-pc-windows-msvc`).
- Vitest `4.1.11`; Playwright Chromium `1.65.1`.
- Specification checklist: 16/16 passed. T158–T162 regressions failed for the
  intended reasons before their fixes, then passed.

### Separated verification statuses

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Contract | Pass | `npm run contracts:check` (0 drift) and `npm run test:contract` (38 signatures, 20 reads, 18 writes, 8 drift mutations; 2 generator tests). |
| Static and setup | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup` (14/14), and `git diff --check`. |
| Unit, component and adapter tests | Pass | `npm test` passed all 28 files with 0 unhandled errors, including T158–T162 regressions. |
| Builds and release isolation | Pass | `npm run build:demo` (87 modules), `npm run build` (65 modules), and `npm run check:release-isolation` (49 native source modules, 3 native / 3 demo bundle files). |
| Browser journeys | Pass | `npm run test:e2e` passed 74/74 across `1280×800` and `800×600`, with traces, screenshots and video disabled. |
| Rust mappings | Pass | `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`, and `cargo test --locked --manifest-path src-tauri/Cargo.toml` (2 lib + 2 contract-fixture tests). |
| Desktop shell | Pass | `npm run test:shell`, `npm run tauri -- build --no-bundle`, and frozen package unavailable-launch check (`launchChecked=true`). |
| Frozen acceptance | Pass | `npm run acceptance:native -- --freeze` and `npm run acceptance:native -- --verify` each passed 16/16 with 0 skipped and identical hashes before, between and after both profiles. |
| Frozen packaging | Pass | `npm run package:frozen` packaged `src-tauri/target/release/privacy-wallet.exe` from the retained artifact without a frontend rebuild; manifest verified before and after packaging. |
| Real service | Out of Scope | Fictitious mock state and independent native transport responders only; live handlers remain unverified. |
| Cryptography | Out of Scope | No real custody, signing, PPOI proof generation or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

### Frozen artifact and exact digests

- **Artifact directory (outside source tree)**: `D:\workspace\privacy-wallet-release-artifacts\001-privacy-wallet-frontend-0.3.0\` (`bundle/` + `manifest.json`)
- **Immutable artifact ID**: `privacy-wallet-native-ipc-0.3.0-58ad29916024`
- **Contract / schema**: IPC `0.3.0`, `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json`, SHA-256 `91c3c70338fa191a52aebdbc91b00967365388ace26e776592aebaff27a93e3e`
- **Bundle root digest**: `283d4e9dfe6726f13efc517228c304b39bd7d45f218c21ffd688a1590f282ea8`

| Relative path | Bytes | SHA-256 |
| --- | ---: | --- |
| `assets/index-CWYdJaoL.css` | 11,753 | `7f8f39e852441613966e20a113f8b767fc6ffcac073dca1c12ee69bd78ec81c0` |
| `assets/index.native-ByjpXD8R.js` | 905,560 | `88846b8c5cb9fd000e642421b05baf1467526c85acb05c1db1a1a4d41f9d6fd2` |
| `index.native.html` | 566 | `9f3dfbe9a0ad07c2853e43bf9b89bb81453545b9acc7bf11d12d841f2b0af718` |

### `SC-009`–`SC-013` final coverage matrix

| Criterion | Verified production paths | Profile A (desktop / compact) | Profile B (desktop / compact) | Outcome |
| --- | --- | --- | --- | --- |
| SC-009 unchanged dual-profile interface | Identical 3-file bundle across both service configurations; all paths and negative controls | 3/3 · 3/3 | 5/5 · 5/5 | Pass |
| SC-010 lifecycle, receive and addressing | `lifecycle-receive-contacts-prefs`; changed-config view-only, malformed/wrong-kind/wrong-chain and universal/restricted addressing | 1/1 · 1/1 | 2/2 · 2/2 | Pass |
| SC-011 eligibility, Shield attribution and whole-input holds | `shield-self-and-third-party`; `private-spend-both-methods-full-input`; all six FR-019 reasons | 2/2 · 2/2 | 1/1 · 1/1 | Pass |
| SC-012 exact terms and authorization ordering | Same/different-token fees, insufficient fee, gas ceilings, changed visibility/broadcaster/expiry, private authorization before proof and separate Self-Relay signing | 1/1 · 1/1 | 1/1 · 1/1 | Pass |
| SC-013 cold restart and receipt reversal | `fresh-interface-cold-restart`: discarded context, pre-ID rediscovery without a key, no replay, scanned receipt and authoritative reversal | — | 1/1 · 1/1 | Pass |
| Negative controls | `negative-controls` and `incompatible-fixture-detection` | — | 2/2 · 2/2 | Pass |

### Outstanding gaps

The 36 non-probe native wallet handlers remain unimplemented in the shipped shell.
Live service, cryptographic and on-chain acceptance remain Out of Scope and require
separate verification against the retained artifact above.

## Rust backend execution record (append-only)

Append dated backend entries below without editing earlier entries. Include commands,
environment, gaps, and separate Rust mappings, desktop shell, real service,
cryptography, and on-chain statuses. Never record wallet payloads.

### 2026-12-13 — Frontend 0.3.0 handoff baseline

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Rust mappings | Pass | T163 formatting, Clippy, and 2 lib + 2 contract-fixture tests listed above. |
| Desktop shell | Pass | T163 shell smoke, native build, frozen packaging, and unavailable-launch check listed above. |
| Real service | Out of Scope | The 36 non-probe native wallet handlers remain unimplemented. |
| Cryptography | Out of Scope | No real custody, signing, PPOI proof generation or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

### 2026-12-14 · Minimal Wallet Engine Phase 1 (T001–T003)

Tests only. Windows x64 build 26300, PowerShell 7.6.9, Node 24.21.0, npm 11.19.0,
Rust 1.100.1 (`x86_64-pc-windows-msvc`). Used existing dependencies and offline Cargo.
Before the changes, `npm test -- tests/contract/schema.test.ts` and
`cargo test --locked --manifest-path src-tauri/Cargo.toml --test contract_fixtures`
passed against IPC 0.3.0.

| Scope | Outcome | Evidence after T001–T003 |
| --- | --- | --- |
| Shared fixtures | Pass | 135 positive and 107 negative cases. Checked 39 request and success commands, 19 keyed writes and all five branches for each of three superseded versions. The focused Vitest fixture coverage check and both Rust corpus checks passed. |
| Current IPC 0.3.0 | Pass | `npm run contracts:check` and `npm run test:contract` confirmed the existing generated files and 38-command inventory. |
| IPC 0.4.0 | Failed | Expected. `npm test -- tests/contract` passed adapter tests and failed schema tests. The current schema rejects 0.4.0 and still accepts the five 0.3.0 controls. |
| Rust mappings | Failed | Expected. Repeating the locked fixture command passed 2 corpus checks and failed 4 independent schema and serde checks. Serde cannot yet decode 0.4.0 for exact round trips and still accepts 0.3.0. |
| Frontend checks | Pass | `npm run lint`, `npm run typecheck` and `npm run build` passed. Vite warned about the native JavaScript chunk size. |
| Rust checks | Pass | `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` and `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`. |
| Browser demo | Not Run | No demo journeys exercised. |
| Desktop shell | Not Run | No desktop build or interactive launch. |
| Live service | Out of Scope | No service calls. |
| Cryptography | Out of Scope | No custody, signing or proving. |
| On-chain | Out of Scope | No chain access. |

The schema, inventory, generated bindings and Rust mappings remain at 0.3.0.
T004–T006 remain open. Repeat the contract checks after those changes.
