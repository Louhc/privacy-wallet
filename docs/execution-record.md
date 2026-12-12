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
