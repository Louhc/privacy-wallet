# Privacy Wallet execution record

Append one entry per phase and verification run. Preserve the command,
environment, evidence category, outcome and outstanding work. Record only
invented identifiers and aggregate results. Never attach private payloads.

## 2026-12-12 — Design revision before Phase 1

Feature [001-privacy-wallet-frontend](../specs/001-privacy-wallet-frontend/plan.md)
uses IPC 0.2.0. Task numbers were reassigned before implementation. The
current [backlog](../specs/001-privacy-wallet-frontend/tasks.md) is authoritative.

| Mode | Outcome | Evidence and limitations |
| --- | --- | --- |
| Contract | Pass | PowerShell 7.6.9 on Windows. Ran `./specs/001-privacy-wallet-frontend/contracts/check-contract.ps1`. Verified 35 signatures, 19 reads, 16 writes, three inventory mutations and 17 wire cases. |
| Planning | Pass | Static comparison of the spec, plan, model, schema and tasks found 24 requirement IDs in the plan, 113 ordered tasks in ten phases, all 35 mock commands and implementation references for all 139 indexed fields. |
| Frontend and Mock | Not Run | No application scaffold. Lint, type checks, automated journeys and production builds remain pending. |
| Native shell | Not Run | WebView2 launch and command permissions require the shell. |
| Rust mapping | Not Run | Generated fixtures and serde round trips are pending. |
| Real service | Out of Scope | No approved live handler integration. |
| Cryptography | Out of Scope | No key handling or proof generation. |
| On-chain | Out of Scope | No network execution or settlement. |

No implementation phase has passed acceptance. Record the first phase separately.

## 2026-12-12 - Phase 1 setup (T001-T008)

Windows x64, build 26300. Started from 81b6aaf on master. The requirements
checklist passed 16/16. PowerShell 7 ran
`./specs/001-privacy-wallet-frontend/contracts/check-contract.ps1` before setup.
Contract design checks passed for 35 signatures, three mutations and 17 wire cases.
Frontend builds, Mock, native shell and Rust mappings were Not Run at entry.
Real service, cryptography and on-chain checks remain Out of Scope.

### Phase 1 verification - partial

Node 24.22.3, npm 11.19.0, Windows x64. The registry was unavailable. Frontend
checks used an isolated copy and locally available packages. This does not
verify a clean install. Rust 1.98.1 on this host targets windows-gnu.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| T001 records | Pass | Compared both files with the Git baseline. Earlier records, checklist and reference block are unchanged. |
| T002 installation | Failed | Exact direct pins verified. `npm install --package-lock-only --ignore-scripts` timed out. Offline resolution lacked `@eslint/js`. No npm lock or clean `npm ci` run. |
| T003 frontend builds | Pass | TypeScript 6.0.3 checked Vite, Vitest and Playwright configs and the browser harness. Vite 8.1.5 ran `npm run build:demo` and `npm run build`. Each output contains only its own static HTML. React composition is pending. |
| T004 import rules | Pass | `node --check eslint.config.js` and the two boundary tests in `npm run test:setup` passed, covering 17 allowed and blocked imports. |
| Full lint | Not Run | ESLint and typescript-eslint are missing from the local cache. Recheck the complete plugin with `npm run lint`. |
| T005 reporter | Pass | Vitest 4.1.11 ran an isolated intentional failure with the DOM setup excluded. The reporter omitted the sample from both console and assertion output. |
| T005 DOM and full type check | Failed | `vitest run` and `tsc --noEmit` could not load Testing Library. DOM cleanup and matchers need a complete install. |
| T006 Chromium | Pass | Playwright 1.65.1 ran `playwright test`. Four tests passed at 1280 x 800 and 800 x 600. Verified cross-origin blocking before offline mode, local page load, viewport, offline state and WebSocket closure. |
| T007 shell scaffold | Pass | Validated the config against the Tauri CLI schema. In a disposable GNU copy, `cargo check --locked --offline` passed with and without `--features custom-protocol` using a local Wry 0.55.1 patch. This does not verify the checked-in dependency selection. |
| T007 locked MSVC build | Failed | Cargo could not resolve the registry host or find Wry in the offline index. The lock uses Wry 0.55.0 and its checksum from Tauri 2.11.5's published lock. Verified package checksums are present and ran `cargo metadata --locked --offline --no-deps`. Full resolution and the MSVC toolchain remain unverified. |
| T008 contract | Pass | `npm run test:contract` and `npm run test:setup` passed in isolation. Repeated Ajv 8.20.0 generation produced identical code. Loaded all five standalone guards. Checked date validation, 19 reads, 16 writes, marker errors and preservation in memory. |
| T008 type generation | Failed | `node scripts/generate-contracts.mjs --check` could not load json-schema-to-typescript. Verify full generation in a disposable copy. T015 owns adding generated files and replacing the reference in the repository. |
| Mock and native service | Not Run | No adapter, handlers or application journeys in this phase. |
| WebView2 launch | Not Run | Requires the native build. |
| Rust mappings | Not Run | No serde mappings or parity tests yet. |
| Real service | Out of Scope | No live integration. |
| Cryptography | Out of Scope | No custody, signing or proving. |
| On-chain | Out of Scope | No blockchain access. |

Phase 1 remains open. Resolve the npm graph and repeat lint, full type checks,
DOM tests, full generation and both builds from a clean install. Run the locked
MSVC checks with registry access. Git denied creation of the index lock, so
the phase changes remain uncommitted.

## 2026-12-12 - Phase 1 follow-up (T001-T008)

Node 24.21.0, npm 11.19.0 and Rust 1.98.1 on Windows x64. The npm registry and
crates.io were reachable. The active Rust host is x86_64-pc-windows-gnu. No
rustup/MSVC Rust installation, Visual Studio C++ installation or PowerShell 7
executable was available on PATH or in the detected installation locations.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| T002 dependency graph | Pass | `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` created `package-lock.json`; `npm ci --no-audit --no-fund` installed 242 packages from the lockfile. `npm ls --depth=0` confirmed all exact direct pins. |
| Frontend static checks | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup`, `npm run test:unit` and `npm test` passed. The Vitest run loaded Testing Library and the privacy-safe DOM setup successfully. |
| T003/T006 builds and browser harness | Pass | `npm run build:demo`, `npm run build` and `npm run test:e2e` passed. Both separate HTML outputs built; four Chromium tests passed at 1280 x 800 and 800 x 600. |
| T007 locked GNU shell | Pass | `cargo check --locked --manifest-path src-tauri/Cargo.toml` resolved the checked-in Wry 0.55.0 dependency without a patch. `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed with zero tests, and the locked `custom-protocol` check passed. |
| T007 locked MSVC shell | Not Run | `rustup`, an MSVC Rust host, Visual Studio C++ tools and the Windows SDK were not detected. T007 remains open pending the required MSVC verification. |
| T008 full generation | Pass | In a disposable directory, ran the generator, `--check`, a second generation and SHA-256 comparisons. Generated messages and validators passed strict TypeScript compilation. The reference contained 35 rows and all text outside the generated markers was preserved. No T015 repository output was published. |
| Contract command | Failed | `npm run test:contract` could not start because `pwsh` was unavailable. Its generator tests passed through `npm run test:setup`; the earlier PowerShell 7 schema result remains recorded above. |
| WebView2 launch | Not Run | Native launch and shell permission checks belong to later shell verification. |
| Rust mappings | Not Run | Serde mappings and shared corpus parity belong to T011/T016. |
| Real service | Out of Scope | No live integration. |
| Cryptography | Out of Scope | No custody, signing or proving. |
| On-chain | Out of Scope | No blockchain access. |

T002, T005 and T008 are complete. Phase 1 remains open only for the T007 MSVC
verification in this follow-up; T009-T113 remain outside this requested scope.

## 2026-12-12 - Phase 1 toolchain completion (T007)

Installed Visual Studio Build Tools 2022 17.14.46 with the VCTools workload and
recommended components, rustup with stable Rust 1.100.1 for
x86_64-pc-windows-msvc, and PowerShell 7.7.1. `vswhere` detected the C++ tool
installation and `rustc -vV` confirmed the MSVC host.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Contract | Pass | `npm run test:contract` passed under PowerShell 7.7.1: 35 signatures, 19 reads, 16 writes, three drift mutations, wire checks and both generator tests. |
| T007 MSVC Rust | Pass | With rustup's Cargo first on PATH, `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed with zero tests. `cargo check --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol` passed. |
| T007 native build | Pass | `npm run tauri -- build --no-bundle` completed the native frontend and optimized MSVC shell build. Output: `src-tauri/target/release/privacy-wallet.exe`. |
| WebView2 launch | Not Run | The shell executable built successfully; interactive launch, navigation and permission checks remain later shell verification. |
| Rust mappings | Not Run | Serde mappings and shared corpus parity remain T011/T016. |
| Real service | Out of Scope | No live integration. |
| Cryptography | Out of Scope | No custody, signing or proving. |
| On-chain | Out of Scope | No blockchain access. |

T001-T008 are now complete. This closes the Phase 1 toolchain checkpoint;
T009-T113 remain for subsequent implementation phases.


## 2026-12-12 - Phase 2 contract, transports, and shell security (T009-T012, T015-T022)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.7.1, and Rust 1.100.1
(`x86_64-pc-windows-msvc` via rustup). Continued from the uncommitted workspace
after T015 generation outputs were already present. Added `jsonschema = "=0.65.0"`
(`default-features = false`, local references only) as a Rust dev-dependency in
`src-tauri/Cargo.toml` and locked it in `src-tauri/Cargo.lock`.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Contract and T015 drift | Pass | `npm run contracts:check` and `npm run test:contract` passed (35 signatures, 19 reads, 16 writes, 3 drift mutations, generator marker/repeatability tests). `tests/contract/schema.test.ts` validated 95 accepted and 52 rejected corpus fixtures in `tests/contract/fixtures/messages.json` against Ajv and standalone validators, 5 inventory drift mutations, zero generated drift, and history preservation. |
| Rust mappings (T011/T016) | Pass | `cargo test --locked --manifest-path src-tauri/Cargo.toml` ran `src-tauri/tests/contract_fixtures.rs` against the shared corpus: all 95 accepted messages passed Draft-07 `jsonschema` format checks, closed tagged-serde deserialization, and exact JSON-value round trips across all 35 Request and 35 Success commands plus Failure, Channel, and Refresh; all 52 rejected fixtures failed schema validation and all 35 structural fixtures (unknown fields, nulls, missing fields, wrong version/tag) failed raw serde deserialization. |
| Mock and native adapters (T012/T017-T021) | Pass | `npm test` passed `tests/contract/adapters.test.ts`, `tests/contract/schema.test.ts`, and `tests/unit/setup.test.tsx` (0 unhandled errors). Verified identical results across mock and controlled native transports, bidirectional schema validation, command/request/version/filter correlation, sentinel-safe error mapping, progress channels, refresh listeners, late listener disposal, missing-runtime native failure without fallback, bounded opaque pagination, caller/lock/permission enforcement, controllable clock, and reset-only lifetime. |
| Static checks and builds | Pass | `npm run lint` (`--max-warnings 0`), `npm run typecheck`, `npm run test:setup`, `npm run build:demo`, and `npm run build` passed. |
| Native shell security (T022) | Pass | `cargo test --locked --manifest-path src-tauri/Cargo.toml` and `cargo check --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol` passed. Unit tests verified explicit `get_app_health` / `get_capabilities` command matching, unavailable reporting, and navigation origin restrictions; `src-tauri/capabilities/main.json` grants only `allow-get-app-health`, `allow-get-capabilities`, `core:event:allow-listen`, and `core:event:allow-unlisten` to `main` with `local: true`; `tauri.conf.json` enforces packaged-asset CSP without dynamic evaluation. |
| WebView2 interactive launch | Not Run | Interactive desktop launch, popup blocking in WebView2, and browser startup smoke belong to T013/T023+/T111. |
| Real service | Out of Scope | Native shell registers only unavailable compatibility probes; no approved live service handlers. |
| Cryptography | Out of Scope | No custody, signing, or proving. |
| On-chain | Out of Scope | No network execution or settlement. |

T009-T012 and T015-T022 are complete. Phase 2 remains open for T013, T014, and
T023-T029 (startup smoke, receipt tests, entry composition, bootstrap gates,
session reducer/records, shared UI shell, write coordinator, and mock receipts).


## 2026-12-12 - Phase 2 completion (T013, T014, T023-T029)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.7.1, Playwright Chromium, and
Rust 1.100.1 (`x86_64-pc-windows-msvc`). Completed the remaining Phase 2
foundational tasks: startup E2E smoke checks, write receipt tests, entry
composition, bootstrap compatibility gates, session reducer and record ordering,
shared accessible UI shell/dialog/status views, client write coordinator, and
service-owned mock receipt store. Verified red-before-green on T013 and T014
prior to implementation.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Contract and drift | Pass | `npm run contracts:check` and `npm run test:contract` passed with zero generated drift (35 signatures, 19 reads, 16 writes, 3 drift mutations, generator repeatability/marker checks). |
| Mock receipts and write coordination (T014/T028/T029) | Pass | `npm test` passed `tests/unit/receipts.test.ts` and `tests/contract/adapters.test.ts` (0 unhandled errors). Verified all 16 write command scopes including onboarding, concurrent delivery coalescing with per-delivery `requestId`, changed-argument conflict rejection, replay lock/ownership/permission enforcement, duplicate-click suppression, conflicting-write blocking, lock masking, zero automatic retries, and service-owned unresolved blocking even after client key loss. |
| Bootstrap, session, and shared UI (T023-T027) | Pass | `npm test` passed `tests/unit/session-bootstrap.test.ts`, `tests/component/shell-ui.test.tsx`, `tests/contract/schema.test.ts`, and `tests/unit/setup.test.tsx`. Verified health/version/capability/network/action/method/signing/sample gates, monotonic session generations and immediate masking on switch/lock/disconnect/resume, BigInt numeric revision ordering, equal-revision conflict refetch, progress sequence ordering, return refresh without cancellation, all six distinct status kinds, arrow-key nav, and dialog focus trapping/Escape/restoration. |
| Browser startup smoke (T013) | Pass | `npm run test:e2e` passed 12/12 Chromium tests across 1280x800 (`desktop`) and 800x600 (`compact`): offline labelled demo startup with zero password inputs, plus built `dist/native/index.native.html` missing-runtime, incompatible-version (`0.1.0`), and sentinel-safe malformed-reply states with disabled navigation and zero demo substitution. Note: incompatible-version and malformed-reply browser checks used controlled Tauri IPC shims in Playwright; they do not substitute for WebView2 shell launch. |
| Static checks and build isolation | Pass | `npm run lint` (`--max-warnings 0`), `npm run typecheck`, `npm run test:setup`, `npm run build:demo`, and `npm run build` passed. Inspected `dist/native/assets/*.js`: zero mock service, mock runtime, or sample-wallet symbols present in the native output. CSS bundled externally (`style-src 'self'`, no inline styles). |
| Rust mappings and shell unit checks | Pass | `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed all 4 unit/contract tests (95 accepted / 52 rejected corpus fixtures + probe/navigation unit tests). |
| WebView2 interactive launch | Not Run | Interactive desktop executable launch and WebView2 popup/navigation smoke remain scheduled for T111. |
| Real service | Out of Scope | No approved live Rust service handlers; native entry reports unavailable without fallback. |
| Cryptography | Out of Scope | No custody, signing, or proving. |
| On-chain | Out of Scope | No network execution or settlement. |

Phase 2 (T009-T029) is now complete. Phase 3 (User Story 1: T030-T040) and
subsequent phases remain open.


## 2026-12-13 - Phase 3 User Story 1: Open and protect a wallet (T030-T040)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.7.1, Playwright Chromium, and
Rust 1.100.1 (`x86_64-pc-windows-msvc` via rustup). Verified TDD red-before-green
on T030 (`tests/unit/mock-wallet.test.ts`) and T031 (`tests/component/wallet-lifecycle.test.tsx`)
before implementing T033-T040.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Contract and drift | Pass | `npm run contracts:check` and `npm run test:contract` passed with zero generated drift (35 signatures, 19 reads, 16 writes, 3 drift mutations, generator repeatability/marker checks). |
| Mock wallet lifecycle and scope controller (T030/T033-T035/T039) | Pass | `npm test` passed `tests/unit/mock-wallet.test.ts` plus all existing unit/contract suites (8/8 suites, 0 unhandled errors). Verified isolated full/view-only sample fixtures, sample-only create/import with network-bound optional `scanOrigin`, locked-response minimization (`{ kind, walletId, revision }`), rejected unlock leaving wallet locked, backend permission overrides independent of `walletType`, service-clock auto-lock with refresh notification, write replay/conflict handling, mask-first switching with stale-reply rejection, and ambiguous lock reconciliation. |
| Onboarding, switcher, lock, and native UI components (T031/T036-T040) | Pass | `npm test` passed `tests/component/wallet-lifecycle.test.tsx` and `tests/component/shell-ui.test.tsx`. Verified visibly labelled sample-only onboarding with zero password/secret fields, immediate masking before wallet switch replies arrive, permission-driven action/nav visibility (including view-only with granted `shield` and full with revoked `transfer`), ambiguous lock blocking + fresh read, cleared drafts never restored on unlock, sentinel-safe errors, and `NativeUnavailable` recovery guidance without demo fallback. |
| Story 1 browser journey and startup smoke (T032) | Pass | `npm run test:e2e` passed 14/14 Chromium tests across 1280x800 (`desktop`) and 800x600 (`compact`): fresh offline demo create/import, keyboard activation, in-flight switch with delayed stale reply ignored, backend permission refresh, manual lock/unlock without draft restoration, service-clock timed auto-lock, and zero sentinel matches across `localStorage`, `sessionStorage`, IndexedDB, cookies, console, page errors, refresh events, progress frames, and locked DOM. Note: timed clock advance and delayed replies in the offline demo browser test used the demo-only `src/app/demo.tsx` harness (`__PW_DEMO_RUNTIME__`), which is excluded from `dist/native`. |
| Static checks and production build isolation | Pass | `npm run lint` (`--max-warnings 0`), `npm run typecheck`, `npm run test:setup`, `npm run build:demo`, and `npm run build` passed. Inspected `dist/native/assets/*.js`: confirmed zero mock symbols (`__PW_DEMO_RUNTIME__`, `createMockService`, `MockWalletService`, `sample-wallet-a`, `sample-wallet-b`, `sample-priv-addr-a`, `sample-priv-addr-b`). |
| Rust mappings and shell unit checks | Pass | With rustup MSVC Cargo first on `PATH`, `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed 4/4 tests (contract corpus parity + probe/navigation unit tests). |
| WebView2 interactive launch | Not Run | Interactive desktop launch and WebView2 navigation/popup smoke remain scheduled for T111. |
| Real service | Out of Scope | No approved live Rust wallet lifecycle handlers; native entry displays `NativeUnavailable` without fallback. |
| Cryptography | Out of Scope | No real custody, key derivation, signing, or proving. |
| On-chain | Out of Scope | No network execution or settlement. |

Phase 3 (T030-T040) is now complete. Phase 4 (User Story 2: T041-T055) and
subsequent phases remain open.


## 2026-12-13 - Phase 4 User Story 2: Discovery, exact amounts, holdings, and readiness (T041-T052)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.7.1, Playwright Chromium, and
Rust 1.100.1 (`x86_64-pc-windows-msvc` via rustup). Executed requested subset
`T041-T052` only. Verified TDD red state on `T041-T044` before implementing
`T046-T052`, and verified `T045` remains in expected TDD red state awaiting
`T053-T055`.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Contract and drift | Pass | `npm run contracts:check` and `npm run test:contract` passed with zero generated drift (35 signatures, 19 reads, 16 writes, 3 drift mutations, generator repeatability/marker checks). |
| Discovery, exact amounts, and mock holdings/readiness (T041-T043/T046-T052) | Pass | `npx vitest run tests/unit tests/contract tests/component/shell-ui.test.tsx tests/component/wallet-lifecycle.test.tsx` passed 11/11 suites (0 unhandled errors). Verified bounded multi-page network/asset discovery, non-merged equal symbols across chains, unsupported vs unreachable chains, omitted/wrong-chain spender rejection, refresh/scope/resume invalidation of stale checks and consent, exact 0–18 decimal parsing/formatting (one base unit, `9007199254740993`, pre-scaling rejection of 19 and oversized metadata), nonoverlapping 6/2/1/1 balance buckets, atomic reservations without double-counting, gas/token separation, spender/account/chain allowance binding, unavailable-vs-zero distinction, ready-only sync, exact verified artifact versions, measured optional progress, and conditional `ensure_artifacts` / retry permission. |
| Story 2 UI component and browser TDD specs (T044-T045) | Failed (expected TDD red) | `tests/component/holdings.test.tsx` (Vitest) and `tests/e2e/us2-holdings.spec.ts` (Playwright) compile and lint cleanly and fail on missing holdings/readiness UI regions because `T053-T055` (`HoldingsDashboard`, `ReadinessPanel`, `ReadinessGate`) are outside the `T041-T052` scope. |
| Existing browser E2E regressions | Pass | `npx playwright test tests/e2e/harness.spec.ts tests/e2e/startup.spec.ts tests/e2e/us1-wallet.spec.ts` passed 14/14 Chromium tests across `desktop` (1280x800) and `compact` (800x600). |
| Static checks and production build isolation | Pass | `npm run typecheck`, `npm run lint` (`--max-warnings 0`), `npm run test:setup`, `npm run build:demo`, and `npm run build` passed. Inspected `dist/native/assets/*.js`: confirmed zero mock/fixture symbols (`__PW_DEMO_RUNTIME__`, `createMockService`, `MockWalletService`, `sample-spender-1001`, `sample-common-circuit`, `asset-susd`, `asset-seth`, `asset-sgas`). |
| Rust mappings and shell unit checks | Pass | `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed 4/4 tests (95 accepted / 52 rejected corpus fixtures + probe/navigation unit tests). |
| WebView2 interactive launch | Not Run | Interactive desktop launch and WebView2 navigation/popup smoke remain scheduled for T111. |
| Real service | Out of Scope | No approved live Rust discovery, balance, sync, or artifact handlers. |
| Cryptography | Out of Scope | No real proving artifacts, verification keys, or proof generation. |
| On-chain | Out of Scope | No RPC balance, allowance, or chain state queries. |

T041-T052 are complete. Phase 4 remains open for `T053-T055` (`HoldingsDashboard`,
`ReadinessPanel`, `ReadinessGate`, and green verification of `T044`/`T045`);
Phases 5-10 remain open.


## 2026-12-13 - Phase 4 completion: Holdings and readiness UI (T053-T055)

Windows x64, Node 24.21.0, npm 11.19.0, and Playwright Chromium. Executed the
requested subset `T053-T055` only, completing the remaining Story 2 UI and its
application integration.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Holdings, readiness, and amount gate (T053-T055) | Pass | `npm test` passed all 12 Vitest suites with zero unhandled errors, including `tests/component/holdings.test.tsx`. Verified separate public/gas/spender allowance and private availability buckets, exact 6/18-decimal display, tracked versus spendable totals, reservation explanation, unavailable-versus-zero presentation, service-permitted recovery actions, exact base-unit normalization, overspend/excess-precision rejection, and permission/readiness review blocking. |
| Story 2 browser journey (T045) | Pass | `npm run build:demo` followed by `npx playwright test tests/e2e/us2-holdings.spec.ts` passed 2/2 tests at 1280x800 and 800x600. The offline journey covered fresh sample creation, both precisions, holdings, keyboard sync/resource recovery, overspend and fractional-digit blocking, and one-base-unit normalization. |
| Existing browser regressions | Pass | `npx playwright test tests/e2e/us1-wallet.spec.ts tests/e2e/startup.spec.ts` passed 10/10 tests across both viewports, including wallet switching/locking/privacy sentinel checks and native unavailable/incompatible/malformed states. |
| Static checks and production builds | Pass | `npm run lint` (`--max-warnings 0`), `npm run typecheck`, `npm run build:demo`, and `npm run build` passed. Vite reported chunk-size advisories for bundles over 500 kB; both builds completed. |
| Contract generation and Rust mappings | Not Run | No schema, generated wire type, adapter, or Rust mapping changed in this checkpoint. Earlier passing evidence is preserved above. |
| WebView2 interactive launch | Not Run | Interactive desktop launch and WebView2 navigation/popup smoke remain scheduled for T111. |
| Real service | Out of Scope | No approved live Rust holdings, readiness, or payment handlers. |
| Cryptography | Out of Scope | No real proving resources, proof generation, custody, or signing. |
| On-chain | Out of Scope | No RPC balance, allowance, synchronization, or chain execution. |

Phase 4 (`T041-T055`) is complete. Phases 5-10 and the separate convergence
backlog remain open.


## 2026-12-13 - Phase 5 partial: Shared execution tests, records, fixtures, and query handlers (T056-T064)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.7.1, Playwright Chromium, and
Rust 1.100.1 (`x86_64-pc-windows-msvc` via rustup). Executed the requested subset
`T056-T064` only. Verified TDD red state on `T056-T059` (`execution.test.ts`,
`reconciliation.test.ts`, `recovery.test.ts`, `recovery-foundation.test.tsx`) prior
to implementing `T060-T064`.

| Scope | Outcome | Command and evidence |
| --- | --- | --- |
| Contract and drift | Pass | `npm run contracts:check` and `npm run test:contract` passed with zero generated drift (35 signatures, 19 reads, 16 writes, 3 drift mutations, generator repeatability/marker checks). |
| Mock quotes, operations, prepared fixtures, transactions, and operation queries (T060-T064) | Pass | `npx vitest run tests/contract tests/unit/amounts.test.ts tests/unit/discovery.test.ts tests/unit/execution-records.test.ts tests/unit/holdings.test.ts tests/unit/mock-wallet.test.ts tests/unit/receipts.test.ts tests/unit/session-bootstrap.test.ts tests/unit/setup.test.tsx tests/component/shell-ui.test.tsx tests/component/wallet-lifecycle.test.tsx tests/component/holdings.test.tsx` passed 13/13 suites (0 unhandled errors). Verified canonical BigInt quote construction/fees/net/approval/expiry/scoped common+specific resources, authoritative operation snapshots and numeric revisions, all six prepared operation fixtures with scoped reservations, paged/scoped `list_transactions` and `get_transaction` with replacement preservation and reversal, and `list_operations` paged browse plus `creationKey` lookup (`limit: 1`, no cursor, `found`/`unresolved`/`notAccepted`, cross-wallet isolation, locked-wallet denial). |
| Phase 5 full-flow TDD specs (T056-T059) | Failed (expected TDD red) | `tests/unit/execution.test.ts`, `tests/unit/reconciliation.test.ts`, `tests/unit/recovery.test.ts`, and `tests/component/recovery-foundation.test.tsx` compile and lint cleanly with zero unhandled errors and remain in expected TDD red state on commands/UI scheduled for `T065-T074` (`estimate_operation`, `create_operation`, `get_operation`, `cancel_operation`, `submit_operation`, and shared recovery/activity integration). |
| Existing browser E2E regressions | Pass | `npm run test:e2e` passed 16/16 Chromium tests across `desktop` (1280x800) and `compact` (800x600) (`harness`, `startup`, `us1-wallet`, `us2-holdings`). |
| Static checks and production build isolation | Pass | `npm run typecheck`, `npm run lint` (`--max-warnings 0`), `npm run test:setup`, `npm run build:demo`, and `npm run build` passed. Inspected `dist/native/assets/*.js`: confirmed zero mock/fixture symbols (`__PW_DEMO_RUNTIME__`, `createMockService`, `MockWalletService`, `op-prepared-res-`, `op-prepared-unknown-`, `sample-transfer-circuit`, `sample-unshield-circuit`, `tx-prepared-approval-`). |
| Rust mappings and shell unit checks | Pass | With rustup MSVC Cargo first on `PATH`, `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed 4/4 tests (95 accepted / 52 rejected corpus fixtures + probe/navigation unit tests). |
| WebView2 interactive launch | Not Run | Interactive desktop launch and WebView2 navigation/popup smoke remain scheduled for T111. |
| Real service | Out of Scope | No approved live Rust quote, operation, transaction, or receipt handlers. |
| Cryptography | Out of Scope | No real proving circuits, proof generation, custody, or signing. |
| On-chain | Out of Scope | No RPC transaction broadcast, replacement, or reversal settlement. |

`T056-T064` are complete. Phase 5 remains open for `T065-T074` (execution, quote
guards, recovery, submission, shared review/status UI, session refresh/recovery,
and green verification of `T056-T059`); Phases 6-10 remain open.

## 2026-12-13 — Phase 5 partial (T065–T068, T071–T073)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.6.9, Chromium and
Rust 1.100.1 MSVC. The four T056–T059 suites failed before implementation.
New guard, refresh and quote recovery tests also failed before their fixes.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Mock execution and client recovery | Pass | `npm test` passed all 20 Vitest suites with zero unhandled errors, including T056–T059. Checked exact terms, one-effect creation, permission changes, confirmed cancellation, blocked replacements, retained reservations, approval and deposit separation, expiry, reversal, lost replies, mismatched lookups, refresh races and new consent after definitive rejection. |
| Static and setup | Pass | `npm run lint`, `npm run typecheck` and `npm run test:setup` passed. All four setup checks passed. |
| IPC | Pass | `npm run contracts:check` and `npm run test:contract` passed with 35 signatures, 19 reads, 16 writes, three drift mutations and unchanged generated outputs. |
| Frontend builds | Pass | `npm run build:demo` and `npm run build` passed. Both emitted Vite's 500 kB chunk warning. A targeted native bundle scan found no checked demo runtime, fixture or mock service markers. |
| Browser demo and startup regressions | Pass | After both builds, `npm run test:e2e` passed all 16 existing Chromium checks at 1280×800 and 800×600. These cover the harness, startup, wallet and holdings journeys. Payment coverage comes from unit and component tests. |
| Rust mappings and shell units | Pass | `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed four tests offline with the MSVC toolchain. |
| Desktop build and interactive WebView2 | Not Run | No shell or Rust implementation changes. |
| Real service | Out of Scope | No live handlers verified. |
| Cryptography | Out of Scope | Only simulated authorization and prepared proof states. |
| On-chain | Out of Scope | Only fictitious transactions and service-controlled outcomes. |

New mock estimates last 60 seconds to permit expiry before the default five-minute
lock. Replacement conflicts use wallet, chain, payment kind and asset. The shell
shows read-only state totals for the first page of up to 50 operations for T059.
The recovery controller and quote hook are exercised independently of payment forms.
T069, T070 and T074 remain open. T078 and T084 still own token approval and proving.


## 2026-12-13 — Phase 5 shared payment UI (T069–T070, T074)

Windows x64, Node 24.21.0 and npm 11.19.0. Executed only T069, T070 and T074.
Added focused component tests first and confirmed their initial failure on the three
missing component modules before implementation.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Shared review, operation status and execution controls | Pass | `npx vitest run tests/component/payment-shared.test.tsx` passed 4/4 tests. Covered exact amount and base-unit display, different fee assets, net, destination, expiry, approval terms, method-risk slot, material-change reconsent, actual service stage and optional measured percent, scoped pending-deposit availability, independent transaction counts, explicit sample authorization, duplicate-click suppression, and lock/permission/capability/readiness/conflict/allowedNext/current-quote gates. |
| Full Vitest suite | Pass | `npm test` passed all 21 suites with zero unhandled errors, including contract, adapter, execution, recovery and the new shared payment component coverage. |
| Static and setup checks | Pass | `npm run lint`, `npm run typecheck` and `npm run test:setup` passed; all four setup/import-boundary and generator checks passed. |
| Frontend builds | Pass | `npm run build:demo` and `npm run build` passed. Both emitted Vite's advisory for chunks over 500 kB. |
| Browser E2E | Not Run | The new components are reusable payment-flow building blocks and are not connected to a browser journey in this subset. Focused Testing Library checks exercised their rendered controls and content. |
| Contract generation and drift | Not Run | No schema, generated wire type, adapter or contract fixture changed. Earlier passing evidence is preserved above. |
| Rust mappings and desktop shell | Not Run | No Rust, shell or native IPC code changed. |
| Real service | Out of Scope | All live service handlers remain unverified. |
| Cryptography | Out of Scope | Authorization is explicitly simulated; no real signing or proving occurred. |
| On-chain | Out of Scope | Only fictitious operation and transaction records were rendered. |

T069, T070 and T074 are complete. Phase 5 implementation is complete through T074;
later payment, activity, convergence and acceptance tasks remain open.

## 2026-12-13 — RAILGUN frontend requirements revision

Design checkpoint for 001. No implementation task was closed. Keep T075–T080
on the original demo scope. Phase 6A (T125–T134) follows T080, then T081–T124
and final production verification (T135–T137). Windows x64, Node 24.21.0,
npm 11.19.0 and PowerShell 7.6.9.

| Evidence | Status | Result |
| --- | --- | --- |
| Requirements and ordering | Pass | Spec Kit prerequisites with -PathsOnly and -RequireTasks -IncludeTasks, git diff --check and in-memory document assertions. Verified 24 requirements, 13 success criteria, 137 distinct tasks in dependency order, 52 local links and unchanged phases 1–6 against the starting working tree. |
| IPC 0.2.0 | Pass | npm run contracts:check, npm run test:contract and npm test -- tests/contract. Verified the existing 35 signatures, drift checks and two contract suites. No active schema or generated output changes. |
| Demo journeys | Not Run | Requirements only. No changes to the Shield implementation or its tests. |
| Rust mappings | Not Run | No mapping changes. |
| Desktop shell | Not Run | No handler, permission or packaging changes. |
| Production compatibility | Not Run | SC-009–013 and packaging the retained assets require future implementation. |
| Live service | Out of Scope | No connected service verified. |
| Cryptography | Out of Scope | No signing or proving. |
| On-chain | Out of Scope | No network execution or funds. |

## 2026-12-13 — Phase 6 partial: Shield foundations (T075–T080)

Windows x64, Node 22.23.3 (Node 24 required by package.json; mismatch unchanged), npm 10.9.9 (package.json pins 11.19.0), Vitest 4.1.11. Executed only the requested T075–T080 subset. Tests were written first and confirmed red: `tests/unit/shield.test.ts` and `tests/component/shield.test.tsx` failed before implementation on the missing service handler and missing payment components.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Shield transition unit tests (T075) | Pass | `npx vitest run tests/unit/shield.test.ts` passed 13 tests. Covered no approval with sufficient allowance, separate consent and approval/deposit transactions, declined/failed/uncertain approval, confirmation wait, refreshed spender allowance, expiry, spender rotation, unnecessary approval, and exact funds/gas/signer/permission checks. |
| Shield backend (T078) | Pass | `src/backend/mock/shield.ts` implements `approve_operation_token` and approval stage refresh/settlement; `src/backend/mock/service.ts` wires it. Exact reviewed terms and current spender/expiry/allowance are rechecked. Only one approval transaction is accepted; uncertain approval retains `unknown` state with no deposit or inferred allowance. No wire schema or generated contract changed. |
| Shield entry (T079) | Pass | `src/features/payments/ShieldForm.tsx` validates exact amounts, compatible private destinations, public funds, gas, linked account, permissions and the service spender. `tests/component/shield.test.tsx` passed 2 form tests. |
| Shield flow (T080) | Failed | `src/features/payments/ShieldFlow.tsx` and shared recovery changes were implemented, but `npx vitest run tests/component/shield.test.tsx` failed 6 of 10 tests at the final run. Outstanding: authoritative snapshot refresh after approval settlement, unresolved-write reconciliation, and declined/spender-change UI states. T080 remains open. |
| Shield component tests (T076) | Failed (partial) | 4/10 component tests passed. The six failures above are realistic gaps, not missing modules. |
| Story 3 browser journey (T077) | Not Run | `tests/e2e/us3-shield.spec.ts` was written but not executed. Required demo runtime hooks for approval outcomes and settlement are not exposed in `src/app/demo.tsx`. |
| Full Vitest suite | Failed | `npm test` failed only because of the six T076 component failures; all other 22 suites passed with zero unhandled errors. |
| Typecheck | Pass | `npx tsc --noEmit` completed without errors after implementation. |
| Static checks, builds and E2E regressions | Not Run | Not rerun in this partial checkpoint. |
| Contract and Rust mappings | Not Run | No schema, fixture, adapter or Rust mapping changed. |
| Demo runtime hooks | Not Run | T077 requires new approval-control hooks in the demo-only entry. |
| Real service | Out of Scope | No live service handlers verified. |
| Cryptography | Out of Scope | Authorization is explicitly simulated; no real signing or proving. |
| On-chain | Out of Scope | Only fictitious operations and transactions were used. |

T075, T078 and T079 are implemented and verified. T076 is partially verified and failed at the final run. T077 and T080 remain open pending the browser runtime hooks and component-flow fixes. No task checkboxes in `tasks.md` were changed in this checkpoint.


## 2026-12-13 — Phase 6 completion: Shield (T075–T080)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.6.9, Vitest 4.1.11 and Playwright Chromium. Executed only the requested T075–T080 subset, continuing from the partial checkpoint above. Fixed authoritative revision handling, approval-state rendering and pending-write gates, unavailable-balance presentation, unresolved-approval refresh, application integration, demo clock injection and demo-only approval controls. Browser scenarios reset the in-memory service between independent approval paths and recreate the sample wallet offline.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Shield transitions (T075/T078) | Pass | `npm test -- tests/unit/shield.test.ts` passed 13 tests. Current account/asset/spender allowance, exact consent, confirmation, expiry and submission guards remain enforced; approval and deposit records stay separate. |
| Shield components and entry (T076/T079/T080) | Pass | `npm test -- tests/component/shield.test.tsx` passed 10 tests, including exact entry/review, unavailable pending balances, declined and changed-spender states, and duplicate/conflicting-write blocking. `ShieldFlow` is connected in `App.tsx` through the existing coordinator and discovered configuration. |
| Story 3 browser journey (T077) | Pass | `npm run test:e2e -- tests/e2e/us3-shield.spec.ts` passed 2/2 at 1280×800 and 800×600. Covered sufficient, insufficient, declined, failed and uncertain approval, confirmed approval plus refreshed allowance before deposit, and changed-spender rejection offline. |
| Full Vitest regression | Pass | `npm test` passed all 23 files with zero unhandled errors. Focused quote-recovery, recovery and payment-refresh regressions also passed. |
| Browser regression | Pass | After rebuilding both entries, `npm run test:e2e` passed all 18 Chromium checks across both viewports. |
| Static and setup checks | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup` and `git diff --check` passed. |
| IPC contract | Pass | `npm run contracts:check`, `npm run test:contract` and `npm test -- tests/contract` passed with 35 signatures, 19 reads, 16 writes and three drift mutations. No schema or generated output changed. |
| Frontend builds and isolation | Pass | `npm run build:demo` and `npm run build` passed. Both emitted Vite's advisory for chunks over 500 kB. A targeted `dist/native` scan found no demo runtime, mock service, sample wallet, private address or Shield spender markers. |
| Rust mappings | Not Run | No Rust source, wire mapping or schema changed in this checkpoint. |
| Desktop shell and interactive WebView2 | Not Run | No shell, permission or packaging changed. |
| Real service | Out of Scope | Only the in-memory fictitious demo was verified. |
| Cryptography | Out of Scope | Authorization remains explicitly simulated; no real signing or proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T075–T080 are complete. Phase 6A (T125–T134) is the next required phase before T081. The unchanged-production acceptance and live-service gates remain later work.


## 2026-12-13 — Phase 6A contract migration and transport alignment (T125–T127)

Windows x64, Node 24.21.0, npm 11.19.0, PowerShell 7.7.1 and Rust 1.100.1
(`x86_64-pc-windows-msvc` via rustup). T125 and T126 artifacts were already
present from other agents when this session resumed T127. Their final migrated
state was verified here; their pre-migration failing runs were not reproduced.
The schema was not edited in this checkpoint, and T128–T134 were not started.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| T125 shared contract corpus and conformance coverage | Pass (final state) | `tests/contract/fixtures/messages.json` contains 120 accepted and 76 rejected IPC 0.3.0 messages. `npm test -- tests/contract` and the Rust fixture test exercised protected versus sample interactions, separate signer scopes, universal/restricted addresses, account selection, Shield preparation, eligibility, full-input holds, fee terms, scanned receipts and pre-ID recovery. Rejected cases cover cross-mode calls, old versions, malformed fields and secret-bearing fields. |
| T125 pre-migration red state | Not Run | The tests had already been migrated by other agents at resume. No claim is made about an independently observed initial failure. |
| T126 single-schema IPC 0.3.0 migration | Pass | The authoritative schema, service inventory, message guide, data model and contract checker describe 38 commands (20 reads, 18 keyed writes), including `select_public_account`, `prepare_shield` and `list_pending_requests`. Generated TypeScript types, standalone Ajv validators and the Rust handoff reference match that schema; no second schema was introduced. |
| T126 inventory, wire checks and generated drift | Pass | `npm run contracts:check`, `npm run test:contract` and `npm run test:setup` passed. Inventory checked 38 signatures and eight drift mutations; PowerShell wire checks covered discovery, optional spender, universal/restricted addresses, scanned receipts, pre-ID recovery and secret rejection. Generated outputs have zero drift and handoff history is preserved. |
| T127 typed client and both adapters | Pass | `npm test` passed all 23 Vitest files with zero unhandled errors. Verified exact request/result correlation, optional-spender balances, tagged sample/protected interactions, safe errors, progress, refresh, old-version rejection and identical mock/native responses. Migrated existing fixtures and assertions to IPC 0.3.0. |
| T127 Rust mappings and unavailable probes | Pass | `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`, and `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed with the MSVC toolchain. All 120 accepted fixtures passed schema validation, closed serde deserialization and exact JSON round trips; structural rejected fixtures failed as required. Probe and navigation unit tests passed. Only `get_app_health` and `get_capabilities` remain registered, with unavailable responses and existing grants. |
| Static checks and frontend builds | Pass | `npm run lint`, `npm run typecheck`, `npm run build:demo` and `npm run build` passed. Both builds emitted Vite's advisory for chunks over 500 kB. |
| Browser E2E | Not Run | T127 required contract and Rust verification before later UI feature work. Unit/component adapter and flow regressions passed; no new browser journey was added. |
| Interactive desktop shell | Not Run | No WebView2 launch or packaged desktop smoke was performed. |
| Real service | Out of Scope | No live Rust wallet service or native wallet handler was verified. |
| Cryptography | Out of Scope | No real custody, signing or proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T127 is complete. This checkpoint records the verified final state of the
pre-existing T125/T126 artifacts without recreating their earlier red runs.
T128–T134 and the remainder of Phase 6A stay open.


## 2026-12-13 — Phase 6A protected lifecycle TDD red state (T128)

The requested T128 tests were added before implementation. Type checking and ESLint
passed, confirming that the failures exercise behavior rather than test syntax.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Protected lifecycle components | Failed (expected TDD red) | `npm test -- tests/component/wallet-lifecycle.test.tsx -t T128` failed with zero unhandled errors because protected onboarding, account, receive/copy, unlock and stale-callback behavior was not implemented. |
| Independent native transport journey | Failed (expected TDD red) | After `npm run build`, `npm run test:e2e -- tests/e2e/native-lifecycle.spec.ts --grep "creates and restores"` failed at both viewports while waiting for `Create wallet with service`. Replies came from the test-only IPC responder in `tests/e2e/fixtures.ts`; no production hook or mock adapter was used. |
| Static checks | Pass | `npm run typecheck` and `npm run lint -- --no-cache` passed. |
| Contract and Rust mappings | Not Run | T128 changed no wire schema, generated type, adapter, Rust mapping, command grant or shell handler. |
| Real service, cryptography and on-chain | Out of Scope | Only independent fictitious native replies and the in-memory mock are under test. |


## 2026-12-13 — Phase 6A protected lifecycle and receiving (T128–T129)

Windows x64, Node 24.21.0, npm 11.19.0, Vitest 4.1.11 and Playwright Chromium.
Executed only T128–T129. The pre-implementation red runs are preserved in the
previous checkpoint. Existing startup fixtures were aligned to IPC 0.3.0 and
existing wallet/Shield address locators now match exact complete addresses.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Protected lifecycle components and mock counterparts | Pass | `npm test` passed all 23 Vitest files with zero unhandled errors. Coverage includes protected create, full/view-only restore, public account selection/removal with fresh wallet/account reads, declined/interrupted unlock, stale create replies, receive/copy, signer/private-spending separation, permission revocation, lock and existing demo behavior. |
| Independent native transport journeys (T128) | Pass | `npm run test:e2e -- tests/e2e/native-lifecycle.spec.ts` passed 8/8 at 1280×800 and 800×600. `tests/e2e/fixtures.ts` installs an external fictitious responder at the named Tauri invocation boundary; it checks outgoing protected requests and resumed interaction references without production hooks or mock imports. |
| Complete browser regression | Pass | After final `npm run build:demo` and `npm run build`, `npm run test:e2e` passed 26/26 across both viewports, including startup missing/incompatible/malformed service cases, demo wallet/holdings/Shield journeys and the new native lifecycle journeys. |
| Static, setup and generated drift checks | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup` and `npm run contracts:check` passed. Import boundaries and generated outputs remain valid. |
| Frontend builds and native isolation | Pass | Both production frontend builds passed; Vite emitted its existing chunk-size advisory. The final `dist/native` scan found no sample-onboarding, demo-runtime, mock-service or sample wallet/account markers. `DemoApp` alone injects sample onboarding; native composition receives only protected controls. |
| Contract and Rust mappings | Not Run | No schema, generated wire type, adapter, Rust mapping, shell command or permission changed in T128–T129. TypeScript contract suites ran as part of `npm test`; generated drift was checked separately. |
| Interactive desktop shell | Not Run | No WebView2 launch or packaged desktop smoke was performed. Browser transport replay is frontend compatibility evidence only. |
| Real service | Out of Scope | Only the fictitious mock and independent native IPC responder were verified. All real wallet handlers remain unverified. |
| Cryptography | Out of Scope | No real custody, secret handling, signing or proving occurred. Protected interactions are service-managed messages only. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T128 and T129 are complete and marked in `tasks.md`. Phase 6A remains open for
T130–T134 and later acceptance work.


## 2026-12-13 — Phase 6A eligibility and holdings convergence (T130–T131)

Windows x64, Node 24.21.0, npm 11.19.0, Vitest 4.1.11 and Playwright Chromium.
Executed only T130–T131. The new unit discovery, unit holdings and component
holdings suites all failed before implementation with zero unhandled errors.
The original 10 tracked versus 6 spendable assertions remained unchanged.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| Eligibility and recovery behavior | Pass | Per-reason entries cover `shieldPending`, `shieldBlocked`, `proofSubmitted`, `missingInternalProof`, `missingExternalProof` and `unknown`. Five private buckets stay exclusive, ineligible value is included once in tracked totals, and unavailable/degraded eligibility blocks reservations and private-spend readiness even after a ready scan and artifact verification. `start_sync` accepts only declared `scan`, `refreshEligibility` and `retryProofs` actions; eligibility recovery enters `checking` without altering scan height. |
| Scoped discovery and consent | Pass | Equal symbols on distinct token contracts remain independently addressable. A deployment-only change on the same chain now invalidates Shield and private-spend consent and emits the corresponding invalidation event. Existing chain/asset scoping and optional-spender service behavior were reused. |
| Holdings and readiness UI | Pass | The dashboard displays ineligible totals, per-reason amounts/buckets/remedies and separate scan/eligibility states. Only supported recovery actions are offered. A ready scan with no eligible funds remains blocked. Public gas and token balances load without a spender and show allowance as not requested. |
| Focused tests | Pass | `npm test -- tests/unit/holdings.test.ts tests/unit/discovery.test.ts tests/component/holdings.test.tsx` passed all three files with zero unhandled errors after implementation. |
| Full Vitest and static checks | Pass | `npm test` passed all 23 files with zero unhandled errors. `npm run lint`, `npm run typecheck` and `npm run test:setup` passed; all four setup/import-boundary and generator checks passed. |
| Frontend builds and browser journeys | Pass | `npm run build:demo` and `npm run build` passed with Vite's existing chunk-size advisory. `npm run test:e2e` then passed 26/26 at 1280×800 and 800×600, including holdings, Shield, startup and protected native transport journeys. |
| IPC contract and Rust mappings | Not Run | No schema, generated wire type, adapter, fixture, Rust mapping, shell command or grant changed. TypeScript contract suites ran within `npm test`; generated drift was checked by `npm run test:setup`. |
| Interactive desktop shell | Not Run | No WebView2 launch or packaged desktop smoke was performed. Browser transport replay is frontend compatibility evidence only. |
| Real service | Out of Scope | Only the fictitious in-memory service and independent native IPC responder were verified. |
| Cryptography | Out of Scope | No real custody, signing, PPOI proof generation or verification occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T130 and T131 are complete and marked in `tasks.md`. Phase 6A remains open for
T132–T134 and later acceptance work.


## 2026-12-13 — Phase 6A shared execution, quote terms, and Shield convergence (T132–T134)

Windows x64, Node v24.21.0, npm 11.19.0, PowerShell 7.7.1, Vitest 4.1.11 and Playwright Chromium.
Executed only the requested T132–T134 subset. T125 and T126 checkboxes in `tasks.md` were left
untouched per requested-range discipline. Before implementing T133 and T134, all new T132 tests in
`tests/unit/shield.test.ts`, `tests/unit/execution.test.ts`, `tests/component/payment-shared.test.tsx`
and `tests/e2e/us3-shield.spec.ts` passed `npm run typecheck` and `npm run lint` and failed red for
their intended behavioral gaps (3/3 Vitest T132 suites failed with zero unhandled errors; 4/4
Playwright T132 checks failed across both viewports). No wire schema, generated file or Rust file
was modified.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| T132 pre-implementation TDD red state | Failed (expected TDD red) | `npm test -- tests/unit/shield.test.ts tests/unit/execution.test.ts tests/component/payment-shared.test.tsx -t T132` failed 3/3 files with zero unhandled errors; `npm run test:e2e -- tests/e2e/us3-shield.spec.ts --grep T132` failed 4/4 across desktop and compact viewports while `npm run typecheck` and `npm run lint` passed. |
| T133 shared quotes, execution, guards, operations and review/execution UI | Pass | `tests/unit/execution.test.ts`, `tests/unit/execution-records.test.ts`, `tests/unit/payment-guards.test.ts` and `tests/component/payment-shared.test.tsx` passed. Verified `deploymentId`, `broadcaster` (`broadcasterId`, `feeRecipient`, `feeAssetId`), `gasTerms` estimate vs ceiling, per-source/per-asset debit validation, mixed fee assets, non-gas protocol fees on Shield, `amountMode`/`treatment` net math without token-equality subtraction or double-charging, whole-input holds larger than debits, and purpose-specific `privateSpend` vs `publicSign` authorization (including two-step `selfRelay` and protected desktop UI without sample controls). |
| T134 Shield preparation, third-party attribution and receipt deduplication | Pass | `tests/unit/shield.test.ts` and `tests/component/shield.test.tsx` passed. Verified explicit `prepare_shield` (`purpose: shieldPreparation`) gating, refusal/declined/interrupted/resume flows, cross-mode denial, self vs external Shield attribution (zero private credit and zero recipient balance/eligibility leak to payer), scanned receipt delivery in recipient's own wallet without `operationId`, and exact-once `attributionId` deduplication across duplicate and reordered receipts. |
| Full Vitest regression | Pass | `npm test` passed all 23 files (including holdings, wallet-lifecycle, recovery, quote-recovery, and contract adapter/schema suites) with zero unhandled errors. |
| Static, boundary and setup checks | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup` (4/4) and `git diff --check` passed. |
| IPC contract and generated drift | Pass | `npm run contracts:check` and `npm run test:contract` passed (38 signatures, 20 reads, 18 writes, 8 drift mutations, 2 generator checks). Zero schema or generated drift. |
| Frontend builds and native isolation | Pass | `npm run build:demo` and `npm run build` passed (existing Vite >500 kB chunk advisory). A case-sensitive scan of `dist/native/assets/*.js` found 0 matches for `__PW_DEMO_RUNTIME__`, `MockWalletService`, `SampleOnboarding`, or sample wallet/address/spender/broadcaster fixtures. |
| Browser E2E journeys (demo + independent native transport) | Pass | `npm run test:e2e` passed 30/30 at 1280×800 and 800×600: all five original Shield approval paths + changed-spender rejection, third-party Shield attribution & no-leak, native protected Shield preparation (refusal, interruption, resume with `interactionRef`) + protected `publicSign` with zero sample controls, plus protected lifecycle (`native-lifecycle.spec.ts`), holdings (`us2-holdings.spec.ts`), wallet (`us1-wallet.spec.ts`), startup and harness suites. |
| Rust mappings | Not Run | No Rust source, wire schema, generated type or serde mapping changed in T132–T134. |
| Desktop shell and interactive WebView2 | Not Run | No shell, capability grant or packaging changed. Browser transport replay against `dist/native/` is frontend compatibility evidence only. |
| Real service | Out of Scope | Only the fictitious in-memory mock service and independent native IPC test responder were verified. |
| Cryptography | Out of Scope | No real custody, signing, PPOI checks or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

**Remaining gaps**: Private spend transitions (`start_proving` / `src/backend/mock/spend.ts`),
private transfer and unshield forms/flows, activity details, contacts/preferences, cross-story
accessibility/pagination/privacy suites, Windows WebView2 smoke tests and the unchanged-bundle
frozen acceptance gate remain Phase 7–12 work (`T081–T124`, `T135–T137`). T125 and T126
checkboxes in `tasks.md` remain unchecked from prior sessions outside this requested range.
T132, T133 and T134 are complete and marked in `tasks.md`.



## 2026-12-13 — Phase 7 private spend tests and service transitions (T081, T084)

Windows x64, Node v24, npm, Vitest. Executed only the requested `T081` and `T084`
subset; `T082`, `T083`, and `T085–T089` remain open and untouched. `tests/unit/private-spend.test.ts`
(T081) was written first and confirmed failing before implementing T084. Two legacy
Phase 5 pre-FR-022 assertions (`tests/unit/execution-records.test.ts` and
`tests/unit/payment-guards.test.ts`) were aligned to the FR-022 requirement that
`privateSpend` authorization precedes `start_proving`. No wire schema, generated
file, native adapter, or Rust file changed.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| T081 pre-implementation TDD red state | Failed (expected TDD red) | `npm test -- tests/unit/private-spend.test.ts` exited 1 with 0 unhandled errors before T084 implementation. |
| T081 / T084 private spend service transitions | Pass | `npm test -- tests/unit/private-spend.test.ts` passed. Verified single 10-unit input paying 3 (holding 10, 0 spendable, 7 expected change, zero internal input IDs on wire), competing spends and atomic multi-asset rollback, separate whole fee inputs for Broadcaster without a linked public signer, unavailable change across proving/submission/ineligible settlement until promoted eligible, PPOI/sync/resource gating, view-only denial despite a linked public signer, `privateSpend` authorization required before `start_proving`, separate post-proof `publicSign` for `selfRelay`, expiry/method/fee-schedule/destination/scope rechecks during proof, and retained whole-input holds on uncertain broadcast even past expiry. |
| Full Vitest regression (unit, component, contract) | Pass | `npm test` passed all 24 files with 0 unhandled errors. |
| Static, boundary and contract drift checks | Pass | `npm run lint` (0 warnings), `npm run typecheck`, `npm run test:setup` (4/4), and `npm run contracts:check` (0 drift) passed. |
| Frontend builds | Pass | `npm run build` (`dist/native/`) and `npm run build:demo` (`dist/demo/`) passed (existing Vite >500 kB chunk advisory). |
| Browser E2E journeys | Not Run | No UI screens or browser specs were modified in the T081/T084 backend-transition subset (`T082–T083`, `T085–T089` remain open). |
| Rust mappings and desktop shell | Not Run | No Rust source, wire schema, generated type, capability grant, or shell file changed. |
| Real service | Out of Scope | Only the in-memory fictitious mock service (`src/backend/mock/`) was exercised. |
| Cryptography | Out of Scope | No real key custody, signing, PPOI checks, or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement, or real funds were used. |

**Remaining gaps**: Phase 7 remains open for `T082`, `T083`, and `T085–T089`
(review/method/form/progress/flow UI and E2E journeys). `T081` and `T084` are complete
and marked `[X]` in `tasks.md`.



## 2026-12-13 — Phase 7 private payment review, forms, proof progress and flows (T082–T083, T085–T089)

Windows x64, Node v24.21.0, npm 11.19.0, Vitest 4.1.11 and Playwright Chromium.
Executed only T082–T083 and T085–T089, building on the completed local T081/T084
service work. T082 and T083 were written first and failed for the missing payment
controls and demo fixtures. No wire schema, generated file, native adapter or Rust
file changed.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| T082/T083 pre-implementation TDD red state | Failed (expected TDD red) | `npm test -- tests/component/payment-review.test.tsx` failed with zero unhandled errors because the payment modules were absent. After both frontend builds, the initial desktop Story 4 run failed 4/4 because the required demo controls and flows were absent. |
| Submission, destination and review controls (T085–T087) | Pass | `tests/component/payment-review.test.tsx` verifies capability-driven methods, fee-token selection, Broadcaster without a linked signer, Self-Relay public payer/linkage requirements, universal/restricted/manual addresses with service-side validation, exact private funds/fees/readiness/permission gates, per-source debits, recipient net, fee recipient, selected actor, sender visibility, metadata risk and no anonymity claim. Every edit invalidates the old draft, quote and consent; no silent method fallback occurs. |
| Proof and integrated flows (T088–T089) | Pass | `src/features/payments/{ProofProgress,PaymentFlow}.tsx` use keyed `start_proving`, actual stage/sequence/optional measured percent, stale-frame suppression and keyboard-safe observation dismissal without cancellation. Both flows follow `allowedNext`: `privateSpend` before proof, whole-input holds and unavailable expected change, separate post-proof `publicSign` for Self-Relay, explicit submission, quote-specific resource preparation and safe failures. |
| Story 4 browser journeys | Pass | `npm run test:e2e -- tests/e2e/us4-payments.spec.ts` passed 8/8 at 1280×800 and 800×600. All four transfer/unshield and Broadcaster/Self-Relay combinations completed offline. Negative journeys cover wrong address type/network, unavailable method, insufficient payment/fee funds, revoked permission, declined spending authorization, pre-creation and during-proof expiry, and changed Broadcaster fees with retained holds. |
| Full Vitest regression | Pass | `npm test` passed all 24 files with zero unhandled errors, including contract, shared payment, Shield, recovery and the new private-spend/review suites. |
| Static, setup and generated drift checks | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup` (4/4) and `npm run contracts:check` passed with zero generated drift. |
| Frontend builds and complete browser regression | Pass | `npm run build:demo` and `npm run build` passed with Vite's existing chunk-size advisory. `npm run test:e2e` passed 38/38 across both viewports, including startup, lifecycle, holdings, Shield and Story 4. |
| Rust mappings and interactive desktop shell | Not Run | No Rust source, wire schema, generated type, shell command or capability grant changed. Browser transport replay is frontend compatibility evidence only; no WebView2 launch was performed. |
| Real service | Out of Scope | Only the fictitious in-memory mock and existing independent native IPC fixtures were exercised. Real native payment handlers remain unverified. |
| Cryptography | Out of Scope | No real custody, signing, PPOI proof generation or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T082–T083 and T085–T089 are complete and marked `[X]` in `tasks.md`. Phase 7 is
complete. Activity/recovery UI, contacts/preferences, cross-story acceptance and
unchanged-bundle gates remain open in Phases 8–12.


## 2026-12-13 — Phase 8 activity browsing, progress observation, and cold-restart recovery (T090–T095)

Windows x64, Node v24.21.0, npm 11.19.0, PowerShell 7.7.1, Vitest 4.1.11 and Playwright Chromium.
Executed only the requested Phase 8 range `T090–T095`. T090 (`tests/unit/recovery.test.ts` and
`tests/component/activity.test.tsx`) and T091 (`tests/e2e/us5-recovery.spec.ts` and
`tests/e2e/native-recovery.spec.ts`) were written first; T090 was confirmed failing before
implementing T092–T095. Existing independent native transport fixtures in
`tests/e2e/native-lifecycle.spec.ts` and `tests/e2e/us3-shield.spec.ts` were extended to answer
the IPC `0.3.0` `list_pending_requests` read that now executes on wallet authentication. No wire
schema, generated file, native adapter, Rust source or shell capability grant changed.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| T090 pre-implementation TDD red state | Failed (expected TDD red) | `npm test -- tests/unit/recovery.test.ts tests/component/activity.test.tsx` exited 1 (both files failed, 0 unhandled errors) because activity components, `list_pending_requests` / `recoveryRef` mock resolution, and scanned-receipt reversal balance updates were absent. |
| T092 backend recovery extensions and ActivityList | Pass | Extended `src/backend/mock/{transactions,operation-queries,recovery,execution,service}.ts` with independent scanned `receive`/`change` records, scanned-receipt balance attribution and reversal sync, authorized `list_pending_requests` and `list_operations(recoveryRef)` resolution (denying cross-wallet, cross-caller and onboarding-leak attempts), pre-ID hold blocking, and atomic post-receipt refresh flushing. Built `src/features/activity/ActivityList.tsx` with paged browsing, state filters, revision-aware stable deduplication, distinct locked/loading/unavailable/empty states, pending recovery display and scanned records separated from local operations. |
| T093 OperationDetails and T094 useOperationProgress | Pass | Built `src/features/activity/OperationDetails.tsx` (quote/intent, reservations, progress, recovery actions, 0/1/multiple independent transactions, and independent scanned receipts/fees/change/reversals without inventing an operation) and `src/features/activity/useOperationProgress.ts` (current-channel sequence ordering, stale/duplicate suppression, late async listener disposal on exit, detach-without-cancel and `get_operation` re-read on return). Verified in `tests/component/activity.test.tsx` including keyboard navigation during stalled proof without fabricated percentages. |
| T095 integrated Activity and cold-restart recovery wiring | Pass | Connected `src/features/activity/Activity.tsx`, `src/app/App.tsx`, `src/session/recovery.ts`, `src/session/wallet-scope.ts` and `src/backend/write-coordinator.ts` (plus `canReconcile()` and coordinator subscription in `PaymentFlow`/`ShieldFlow`). Authenticated unlock/selection rediscovers `list_pending_requests` fail-closed before enabling conflicting payment writes, including pre-ID holds with zero saved client keys. Verified balance refreshes on scanned receipts, cancellation, resumed proof, replacement and reversal, and no retry from missing records. |
| Full Vitest regression (unit, component, contract) | Pass | `npm test` passed all 26 files (including `tests/unit/recovery.test.ts`, `tests/component/activity.test.tsx`, `tests/component/recovery-foundation.test.tsx`, and all contract/adapter/schema suites) with 0 unhandled errors. |
| Static, boundary and IPC contract checks | Pass | `npm run lint` (0 warnings), `npm run typecheck`, `npm run test:setup` (4/4), `npm run contracts:check` (0 drift), and `npm run test:contract` (38 signatures, 20 reads, 18 writes, 8 drift mutations, 2 generator checks) all passed. |
| Frontend builds and native isolation | Pass | `npm run build:demo` (`dist/demo/`) and `npm run build` (`dist/native/`) passed (existing Vite >500 kB chunk advisory). Case-sensitive scan of `dist/native/assets/*` found 0 matches for `__PW_DEMO_RUNTIME__`, `createMockService`, `MockWalletService`, `SampleOnboarding`, `sample-wallet-a`, or `remountFreshUi`. |
| Browser E2E journeys (demo + independent native transport) | Pass | `npm run test:e2e` passed 46/46 across desktop (1280×800) and compact (800×600) viewports, including `tests/e2e/us5-recovery.spec.ts` (6/6: repeated clicks, lost creation reply + delayed lookup, detached observation, cancellation race, fresh unpersisted UI remount with zero browser storage and scanned receipt reversal) and `tests/e2e/native-recovery.spec.ts` (2/2: cold-restart fresh BrowserContext rediscovery of pre-ID holds without saved key, conflicting-write blocking, `recoveryRef` resolution, independent scanned receipt/change and reversal updating Activity + Overview). |
| Rust mappings and interactive desktop shell | Not Run | No Rust source, wire schema, generated type, shell command or capability grant changed in T090–T095. Browser transport replay against `dist/native/` is frontend compatibility evidence only; no WebView2 launch was performed. |
| Real service | Out of Scope | Only the fictitious in-memory mock service and independent native IPC test responders were exercised. Real native recovery and history handlers remain unverified. |
| Cryptography | Out of Scope | No real custody, key handling, signing, PPOI checks or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T090–T095 are complete and marked `[X]` in `tasks.md`. Phase 8 is complete. Contacts/preferences
(Phase 9), polish/accessibility/privacy convergence, desktop shell launch and the unchanged-bundle
acceptance gate remain open in Phases 9–12.



## 2026-12-13 — Phase 9 contacts and preferences (T096–T106)

Windows x64, Node v24.21.0, npm 11.19.0, PowerShell 7.7.1, Vitest 4.1.11 and Playwright Chromium.
Executed only the requested Phase 9 range T096–T106. The requirements checklist passed 16/16.
The new unit, component and Story 6 browser tests were written first and failed for the missing
contact/settings commands and controls. Existing IPC 0.3.0 contact/settings messages were reused;
no schema, generated file, native adapter, Rust source or shell capability grant changed.

| Scope | Outcome | Evidence |
| --- | --- | --- |
| T096–T098 pre-implementation TDD red state | Failed (expected TDD red) | `npm test -- tests/unit/contacts-settings.test.ts tests/component/contacts-settings.test.tsx` failed both files with zero unhandled errors. After the demo build, `npx playwright test tests/e2e/us6-contacts-preferences.spec.ts` failed 2/2 at both viewports while waiting for the missing Create contact action. |
| Contact service and controls (T096–T099, T101–T103) | Pass | Wallet/caller/unlocked/action checks, nonblank labels, unique typed destinations, public/universal/restricted encoding and chain applicability, bounded pagination, current revisions, full replacement, conflict reload and explicit delete confirmation are implemented. Keyboard create/edit/delete and contact selection filter compatible destinations; selection copies the complete typed destination into the payment draft. |
| Settings service, controls and session (T096–T100, T104–T105) | Pass | Wallet-scoped revisions, supported network/method validation, positive decimal-string auto-lock values, omitted-method clearing, confirmed-value preservation on rejection and keyed updates pass. Confirmed network changes rebind through wallet-scope invalidation; auto-lock uses the service clock; only currently supported preferred methods supply payment defaults. |
| Reviewed destination immutability (T106) | Pass | Component and browser checks delete the source contact after estimate and confirm that the copied destination and consent remain unchanged. A user-selected payment change still invalidates prior review through the existing payment edit path. |
| Dialog keyboard reliability | Pass | `ReviewDialog` now retains current close/dismiss callbacks in refs and installs focus handling only when opened, preventing parent rerenders from stealing focus during keyboard edits. All shell UI and browser regressions passed. |
| Focused and full Vitest regression | Pass | The focused contact/settings unit and component suites passed. Final `npm test` passed all 27 files with zero unhandled errors, including contract and adapter suites. |
| Static, setup and IPC checks | Pass | `npm run lint`, `npm run typecheck`, `npm run test:setup` (4/4), `npm run contracts:check`, `npm run test:contract` (38 signatures, 20 reads, 18 writes, 8 drift mutations, 2 generator checks), and `git diff --check` passed. |
| Frontend builds and native isolation | Pass | `npm run build:demo` and `npm run build` passed with Vite's existing chunk-size advisory. Case-sensitive scan of `dist/native` found zero matches for `__PW_DEMO_RUNTIME__`, `createMockService`, `MockWalletService`, `SampleOnboarding`, `sample-wallet-a` or `remountFreshUi`. |
| Story 6 and complete browser regression | Pass | The strengthened Story 6 journey passed at 1280×800 and 800×600, including keyboard CRUD, filtered payment selection, post-review deletion and preference rejection. It then passed 10/10 repeated runs. Final `npm run test:e2e` passed 48/48 across both viewports and all existing demo/native transport journeys. |
| Rust mappings and interactive desktop shell | Not Run | No Rust source, wire schema, generated type, shell command or capability grant changed. Browser transport replay is frontend compatibility evidence only; no WebView2 launch was performed. |
| Real service | Out of Scope | Only the fictitious in-memory mock service and existing independent native IPC responders were exercised. Real contact and settings handlers remain unverified. |
| Cryptography | Out of Scope | No real custody, address cryptography, signing, PPOI checks or zero-knowledge proving occurred. |
| On-chain | Out of Scope | No RPC, broadcast, settlement or real funds were used. |

T096–T106 are complete and marked `[X]` in `tasks.md`. Phase 9 is complete. Cross-story
accessibility/pagination/privacy, release/shell checks, convergence and unchanged-bundle acceptance
remain open in Phases 10–12.
