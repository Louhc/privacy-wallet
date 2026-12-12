# Validation guide — Privacy Wallet Frontend

Run from the repository root. Use invented data only. The current repository
contains the design and schema. Application commands below are an implementation
target and require the future package manifest and tests.

## 1. Check the contract now

Use PowerShell 7.5 or later. Check the function inventory against request and
result definitions, enforce read/write classification and exercise accepted
and rejected messages including discovery, lookup, lock and version cases.
Run from the repository root without network or wallet access.

```powershell
./specs/001-privacy-wallet-frontend/contracts/check-contract.ps1
```

See [message rules](contracts/README.md) and [record invariants](data-model.md).
A successful shape check says nothing about authorization or service behavior.

## 2. Prepare the implementation environment

Use Node 24 and npm. Desktop validation additionally needs Windows 11 x64,
WebView2, Visual Studio C++ Build Tools with Windows SDK and Rust stable MSVC.
Check `rustc -vV` for `x86_64-pc-windows-msvc`. Install dependencies with network
access before isolating the demo. Never supply a wallet key or RPC credential.

```powershell
node --version
npm --version
rustc -vV
npm ci
npx playwright install chromium
npm run contracts:check
npm run lint
npm run typecheck
npm run test:unit
npm run test:contract
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run build:demo
npm run test:e2e
npm run build
npm run tauri -- build --no-bundle
```

Expect zero generated drift and passing tests. Check schema and serde round trips,
both adapters against the same cases, mismatched command/result rejection and safe
error mapping. The native transport stub is contract evidence only. The demo build
and production build must have distinct outputs. Inspect the production import graph
for fixture, mock and debug code. Any inclusion fails the release check.

## 3. Exercise the demo

Use `npm run dev:demo` for exploration. For offline acceptance use the prebuilt
demo with `npm run test:e2e`. The test harness should serve only local static assets,
block external requests and WebSockets from startup, then switch offline after load.
Use a fresh context for each scenario, a controllable service clock and deterministic
failure injection. Disable traces, screenshots and video. Confirm a visible demo
label throughout. Reset explicitly between cases.

| Check | Actions | Expected result |
| --- | --- | --- |
| US1 · SC-002 | Create a sample full wallet, import a view-only sample, switch with a read in flight. Exercise permission changes, manual and timed lock. Force an error with an invented sentinel value. | No secret input. Old state never reappears. No forbidden action. Unlock reloads without old forms. Zero sentinel matches in storage, diagnostics, errors, progress or events. |
| US2 · SC-003 | Load 6 spendable, 2 incoming, 1 pending deposit and 1 reserved. Try spending 7. Check decimal counts 0, 18, 19 and an oversized string before scaling. Review one base unit for 6- and 18-decimal tokens, then `9007199254740993` base units and an excess fractional digit. | 10 tracked, 6 spendable. Accept 0 and 18, block 19 and larger metadata, overspend and excess precision. Exact round trips. Public funds, gas and spender allowances stay separate. |
| US2 · SC-001 | Before the first quote, discover the spender and scoped resource versions. Omit the spender, change a version, pause sync, remove a verified resource and exercise a failed preparation. Restore readiness. | Invalidate stale terms. Unavailable differs from zero. Only affected actions are blocked. Recovery is offered only when supported. |
| US3 · SC-001, SC-004 | Shield with sufficient and insufficient allowance. Repeat with declined, failed and uncertain approval. Change spender before continuing. | Skip unnecessary approval. Otherwise show distinct approval and deposit records. No deposit before confirmation and refreshed sufficient allowance for the correct spender. |
| US4 · SC-001, SC-005 | Transfer privately and withdraw publicly with each method. Inspect review, try a wrong address kind, change fees, expire a quote before creation and again during proof. | Verify network, recipient, amount, fee assets, net, expiry and metadata or linkage risk. No silent fallback, reused consent or expired submission. |
| US5 · SC-006 | Double-click, drop the creation reply, delay lookup and lose a submission reply. Dismiss progress. Race cancellation with submission. Deliver an older notice and a newer reversal. | One effect per key. No guess from an empty list. Hold uncertain funds. Release only on confirmed stop without broadcast. Show updated history with zero, one and multiple transactions. |
| US6 · SC-007 | Create a dual-address contact. Select, edit and delete it after review. Change auto-lock and preferred method. Reject an unsupported setting. | Only matching addresses selectable. Reviewed destination remains unchanged. Preferences cannot grant authority. No cross-wallet leakage. |

Run all six stories at **1280×800** and **800×600** using Tab, Shift+Tab, arrows,
Enter, Space and Escape. Check visible focus, dialog focus return, scroll access,
readable review and no unreachable actions. Include empty, loading, unavailable,
disabled, locked and error states. With 51 records verify pagination without
duplicates and no leakage after a wallet switch.

## 4. Separate desktop and integration evidence

Launch `npm run tauri -- dev` and the built executable. Without a service, expect a
clear unavailable state and zero working demo controls. Check that blocked external
navigation and new windows remain blocked. Test an incompatible version and malformed
reply with a controlled transport fixture. Label those runs separately from shell launch.

For **SC-008**, reconcile all 35 names, 19 reads and 16 writes with the
[inventory](backend-functions.md). Confirm every required action is defined and
conditional capabilities stay hidden when absent. Repeat applicable journeys against
a future approved service before claiming integration.

Initialize the execution record and Rust handoff at T001 or preserve existing
entries. After every phase update task status and append environment, command,
mode, outcome and outstanding work to the record. Append interface changes,
limitations and verification status to the handoff even when no handler changed. Use Pass, Failed, Not Run or Out of Scope. Record browser
demo, contract, shell, Rust mapping, real service, cryptographic and chain evidence
separately. Never attach raw wallet data.
