# Validation guide — Privacy Wallet Frontend

Run from the repository root. Use invented data only. Sections 1–4 apply to the
current implementation as each story lands. Section 5 is mandatory at final
acceptance after T080, Phase 6A and convergence. Its commands are deliverables
of T136. Do not substitute earlier demo results for this run.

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

Use Node 24 and the npm version in `package.json`. Desktop validation additionally needs Windows 11 x64,
WebView2, Visual Studio C++ Build Tools with Windows SDK and Rust stable MSVC.
Check `rustc -vV` for `x86_64-pc-windows-msvc`. Install dependencies with network
access before isolating the demo. Use `npm ci` on a clean checkout and install
Chromium once with the verified, pinned local Playwright. Never supply a wallet key
or RPC credential.

```powershell
node --version
npm --version
rustc -vV
npm run contracts:check
npm run lint
npm run typecheck
npm run test:setup
npm run test:contract
npm test
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run build:demo
npm run build
npm run test:e2e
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

For **SC-008**, reconcile every command, read and keyed write with the active
[inventory](backend-functions.md). The through-T080 baseline is 35 names, 19
reads and 16 writes. Check the migrated counts again after Phase 6A.
Confirm every required action is defined and
conditional capabilities stay hidden when absent. Repeat applicable journeys against
a future approved service before claiming integration.

Initialize the execution record and Rust handoff at T001 or preserve existing
entries. After every phase update task status and append environment, command,
mode, outcome and outstanding work to the record. Append interface changes,
limitations and verification status to the handoff even when no handler changed. Use Pass, Failed, Not Run or Out of Scope. Record browser
demo, contract, shell, Rust mapping, real service, cryptographic and chain evidence
separately. Never attach raw wallet data.

## 5. Unchanged production frontend

**Final gate for SC-009–013.** Build both entries as in section 2 after the last
change. Complete the normal Tauri build first because its default
`beforeBuildCommand` invokes the frontend build. Use the following planned
commands for the final run and for reuse. Neither may run a frontend build.

```powershell
npm run acceptance:native -- --freeze
npm run acceptance:native -- --verify
npm run package:frozen
```

1. Serve the finished `dist/native/index.native.html` without rewriting assets.
   Before testing, hash each relative path and file content with SHA-256 in a
   sorted manifest outside the bundle. Include the schema digest, IPC version
   and immutable artifact identifier. Use a candidate manifest until all checks
   pass. Never overwrite an accepted baseline during verification.
2. Use the real native entry, adapter, validation and session code. Extend the
   test-only transport in `tests/e2e/startup.spec.ts` from outside the bundle.
   Supply deterministic independent responses at the named Tauri invocation,
   channel and event boundary. Check outgoing messages and expected ordering.
   Do not import the demo service to calculate expected results. Do not inject
   application state, patch UI code, swap adapters or expose a runtime test flag.
   Use fresh offline contexts and redacted output with traces, screenshots and
   video disabled. Exercise both window sizes with the keyboard.
3. Replay both profiles below. Vary only service responses and user choices.
   Check the manifest before, between and after runs. Require every in-scope
   action to have a positive case and each restricted action a denied case.
   Test negative controls separately. A missing service cannot satisfy the
   positive cases.
4. Fail on a skipped scenario, changed file set, mismatched digest or version,
   drift in generated files, fixture code in production, fallback, hidden
   prerequisite or any required frontend edit. Fix and repeat the full gate
   before accepting a new baseline. Preserve the tested assets and manifest
   together outside the source tree as a versioned release artifact.
5. Verify from the retained artifact. Package the desktop shell against exactly
   those assets with a dedicated Tauri build configuration that skips the
   normal frontend build hook. Check the input manifest before and after
   packaging. Keep CSP, navigation guards and least-privilege grants intact.
   Launch the package without a service and confirm the unavailable state.

| Case | Minimum coverage and expected result |
| --- | --- |
| Profile A · full access | Service-managed create, restore, public account choice, lock/unlock, receive, both submission methods and all three payment kinds. Exercise sufficient and insufficient allowance, third-party and self Shield, same-asset fees, full-input holds, proof progress, operations, contacts and preferences. |
| Profile B · changed service configuration | Different chain, deployment, token identities including equal symbols, resource versions and fee token. Start with a view-only restore. Deny private spends even with a public signer. Switch to an authorized wallet without a public signer. Permit broadcaster payment using a different fee token, block self-relay and test insufficient fee balance. |
| Eligibility and addressing | Test universal, restricted, malformed and wrong-kind addresses in forms and contacts. Exercise each FR-019 reason, unavailable eligibility, no spender with gas available, and a changed deployment on the same chain. Display accurate totals and remedies. Never credit another recipient's Shield. |
| Spending and fees | For one 10-unit input paying 3 with no fee, reject a competing payment of 1 and show no spendable change until the 7 is eligible. Test a separate fee input, gas ceiling, approval gas and protocol deductions. Changed sender visibility or fee recipient requires fresh consent. Denial before proving sends no proof request. No broadcaster payment requests a self-relay signature. |
| Fresh interface | Retain service state while discarding the entire browser context. Authenticate, rediscover a pre-ID uncertain write, reconcile without replay, scan an independent incoming receipt, then reverse it. Verify isolated balances, receipts, history and no duplicate effects. |
| Negative controls | Missing, malformed, simulated-only or wrong-version desktop service, unknown action, cancelled native prompt, stale cross-wallet reply, revoked capability, unavailable proof resource, expired quote and changed deployment. No dependent success, secret input or demo controls. |

Record pass/fail counts per profile, story, window size and negative control.
Attach only the manifest, command versions, redacted outcomes and coverage matrix.
Browser transport replay establishes frontend compatibility. Rust fixtures,
actual WebView2 launch and future live integration require their own evidence.
For backend acceptance, reuse the retained artifact with the approved service
and repeat the applicable journeys without changing the frontend. If an in-scope
interaction requires a new field or control, reopen 001 before claiming success.
