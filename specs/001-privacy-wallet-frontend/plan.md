# Implementation Plan: Privacy Wallet Frontend

**Branch**: `master` · **Spec Kit feature**: `001-privacy-wallet-frontend` · **Date**: 2026-12-12

**Input**: [Feature specification](spec.md), [service inventory](backend-functions.md) and [constitution v1.0.0](../../.specify/memory/constitution.md).

## Summary

Deliver the six wallet journeys in the offline demo and the production desktop
interface. Share screens through `BackendClient`. A compatible RAILGUN service
must be able to drive the accepted native bundle unchanged (SC-009). Test the
positive desktop path with independent fictitious replies at the transport
boundary. The installed shell still reports unavailable until a service exists.
Keep proof of frontend compatibility separate from live wallet acceptance.

## Technical Context

- **Language/Version** — Strict TypeScript 6, React 19, Node.js 24 and npm for tooling.
  Rust stable MSVC for the Tauri 2 shell and contract checks. Pin exact compatible
  releases and commit both lockfiles when scaffolding.
- **Primary dependencies** — Vite 8, React DOM, Tauri API and CLI v2, Ajv 8 standalone
  validators with formats, json-schema-to-typescript and Rust serde/serde_json.
  Use React state and a session-scoped reducer. No persistent query cache.
- **Storage** — Demo records, clock, reservations and write receipts live only in the
  mock service instance. Reset discards them. Any durable native state belongs to the
  future service. Forms, session state and client requests never go to disk.
- **Testing** — ESLint import boundaries, tsc, Vitest, Testing Library, Playwright
  Chromium, JSON Schema fixtures, cargo tests for serde parity and Windows shell smoke.
- **Target platform** — Windows 11 x64 with WebView2 for initial desktop validation.
  Chromium for the standalone demo. Test 1280×800 and 800×600 CSS-pixel content areas.
- **Project type** — One desktop application with a separate development/demo entry.
- **Performance goals** — Bound list reads to one page of at most 50 items at a time.
  A second click while a write is unresolved must dispatch zero additional writes.
  With a stalled proof, keyboard navigation and dismissal must still work before the
  next progress update. The spec sets no live throughput or confirmation-time target.
- **Constraints** — No real secrets, RPC, live signer, proving, OS keystore, funds,
  localhost backend or production mock controls. No wallet work in the native adapter.
- **Scale/scope** — One selected wallet and network at a time, two wallet types,
  ERC-20 payments and receipts, two submission methods and six stories. Use the
  original demo and two distinct desktop service profiles. Vary chain, deployment,
  token identities, funding authority, fee assets and proving requirements.

## Constitution Check

Review against v1.0.0. A pass here evaluates the design. Execution evidence is separate.

| Gate | Before research | After design | How to verify during implementation |
| --- | --- | --- | --- |
| I. Isolation | Pass | Pass | Inspect imports and production bundle. Remove the native runtime and confirm a visible error with no demo substitution. |
| II. IPC contracts | Pass | Pass | Generate from one versioned schema. Check request/result pairing, malformed payloads, drift and Rust round trips. |
| III. Security | Pass | Pass | Restrict commands and windows. Test denial after permission change, lock and stale replies. Scan storage and diagnostics with a fictitious sentinel. |
| IV. Data integrity | Pass | Pass | Exercise both precisions, spender-specific approval, quote changes, empty transaction sets and concurrent reservations. |
| V. Recovery | Pass | Pass | Drop replies and notices. Reconcile by key or ID. Retain uncertain reservations and honor a newer reversal. |
| Governance and evidence | Pass | Pass | Keep live paths unavailable. Record evidence separately for demo, contract, shell, Rust, cryptography and chain. |

No exceptions. The design authorizes no real credentials, custody, signing policy,
network deployment, fee schedule or finality rule. These need explicit review before
any live work. The native entry can validate compatibility without enabling live writes.

## Project Structure

### Documentation (this feature)

| Artifact | Role |
| --- | --- |
| [spec.md](spec.md) and [requirements checklist](checklists/requirements.md) | Scope and success criteria |
| [backend-functions.md](backend-functions.md) | Behavioral inventory for the Rust handoff |
| [research.md](research.md) | Phase 0 decisions, sources and alternatives |
| [data-model.md](data-model.md) | Phase 1 records, validation and transitions |
| [contracts/ipc-schema.json](contracts/ipc-schema.json) | Single versioned message schema for both adapters |
| [contracts/README.md](contracts/README.md) | Command binding, authorization, reconciliation and compatibility |
| [quickstart.md](quickstart.md) | Current schema check and future acceptance runs |

### Source code (planned paths from repository root)

| Path | Responsibility |
| --- | --- |
| `src/app/` | Separate demo/native entries and composition. Inject one client into shared views. |
| `src/backend/` | Typed client, shared validation, safe errors and generated message types. |
| `src/backend/mock/` | In-memory service, sample records, controllable clock and failure scenarios. |
| `src/backend/native/` | Tauri invocation, channel and listener lifetimes, conversion and validation. |
| `src/session/` | Selected scope, view generation, request correlation and invalidation. |
| `src/features/` | Onboarding, holdings, payments, activity, contacts and preferences. |
| `src/ui/` | Keyboard-accessible controls, review dialogs, shell layout and status presentations. |
| `src-tauri/` | Minimal desktop shell, explicit command permissions, CSP and serde conformance tests. |
| `scripts/` and `tests/` | Contract generation and drift checks, unit, component, contract and browser tests. |
| `docs/rust-handoff.md` | Generated command reference and reviewed service obligations, gaps and evidence. |

Use a single frontend project. Only entry modules choose an adapter. Business logic
imports the client contract without importing either implementation, fixtures, native
APIs or browser storage. The native build excludes the demo graph. A failed native
startup stays unavailable. No new backend service is part of this feature.

## Phase 0 — Decisions

[Research](research.md) resolves the target platform, dependency families, contract
tooling, fixture boundaries and recovery choices. The through-T080 baseline is
`0.2.0`. Phase 6A targets `0.3.0` before further payment work. The checked-in
schema determines the active version. Validate every message. The service
retains authority over permissions and state transitions. No in-scope decision
depends on live key management or a specific deployed network.

### Discovery and authority

IPC 0.2.0 extends `get_network_status` with the optional public Shield spender
and common proof resource requirements on available chains. Resolve configuration
through the client before allowance and readiness queries. Revalidate affected
terms after changes and add quote-specific resources before confirmation. See
[discovery](contracts/README.md#discovery-before-review). Compare precision
before scaling. The UI accepts 0–18 decimals inclusive, independently of the
wire format. Never infer a missing value.

Only the service owns write receipts. Atomically record outcomes for all writes
and retain them across session invalidation for the demo lifetime. The client
coordinates in-flight requests and obtains authoritative outcomes through reads.

### RAILGUN integration decision · 2026-12-13

Resolve the following limits before accepting the frontend. T075–T080 remain
the original demo Shield delivery. Apply these changes afterwards, reusing that
implementation and closing only demonstrated gaps.

| Existing rule or behavior | Resolution for FR-016–024 |
| --- | --- |
| [IPC 0.2.0](contracts/ipc-schema.json) limits signing and interactions to simulation or absence. T024, T036 and T074 implement those limits. | Migrate the [service inventory](backend-functions.md#planned-railgun-service-contract) and schema together. Deliver protected interaction UI, account selection and receive in 001. Keep simulated controls exclusive to the demo. |
| [Holdings and readiness](data-model.md#holdings-and-readiness) describe four amounts. The demo reserves the requested value and applies every pending Shield to its initiator. | Add eligibility breakdown, whole-input holds, owner-aware deposits, scanned receipts and change. Keep secret input identities in the service. |
| T060, T065 and T068 use synthetic fees and a single sample authorization. | Model actual payer and asset totals, fee selection, protocol deductions and distinct authorizations. Follow the service's next actions. Never assume a private proof can precede its spending signature. |
| [Reconciliation](contracts/README.md#reconciliation) assumes an in-memory key or known operation. | Add authenticated rediscovery after a cold start, even without either identifier. The service retains the durable journal. The demo remains temporary. |
| T013 and T022 cover unavailable or incompatible startup. | Also run the production entry against conforming service responses. Keep the shipped shell's two unavailable probes and existing permissions until backend integration is approved. |

**Freeze boundary.** At the end of 001, freeze all frontend sources, generated
messages and validators, both adapters, assets, localization, dependencies, build
configuration, the accepted IPC schema and the entire `dist/native/` tree. T136
must supply a packaging path that verifies the retained artifact and skips the
default Tauri `beforeBuildCommand` that would regenerate these assets. The
later backend may implement Rust services, native protected dialogs, command
handlers, approved grants, packaging and deployment configuration. It must consume
the frozen messages and reuse the exact assets. No frontend configuration file,
environment toggle, regeneration, replacement script or recompilation is allowed.
Keep network-specific behavior in service data. A missing UI action or field
within scope is a defect in 001 and reopens acceptance.

## Phase 1 — Design and delivery order

The [task phases](tasks.md#dependencies-and-execution-order) implement the following increments. Each feature can start with
a prepared sample state. Do not wait for a live backend to test the demo.

| Increment | Depends on | Deliverable and exit check | Coverage |
| --- | --- | --- | --- |
| 1. Contract and shell | Design | Generate types and validators, verify Rust mappings, implement the two entry points and enforce import boundaries. Demo starts offline. Native absence fails visibly. | FR-001, FR-002, FR-016 · SC-008 |
| 2. Wallet and holdings | 1 | Exercise both wallet types, switching, lock, precision, readiness and privacy checks with distinct fixture permissions. | FR-003, FR-004, FR-005, FR-006, FR-007 · SC-002, SC-003 |
| 3. Payment and recovery foundation | 2 | Implement shared review, scoped receipt lookup, shared submission, activity reads and refresh before enabling payments. Exercise lost replies and superseded snapshots on prepared operations. | FR-009, FR-012, FR-013 · SC-005, SC-006 |
| 4a. Original Shield | 3 | Complete T075–T080 under the existing demo contract. | FR-008–010 · SC-001, SC-004 |
| 4b. RAILGUN compatibility | 4a | Migrate both adapters and Rust mappings. Exercise protected interactions, receive, eligibility, quote and Shield ownership. | FR-016–021, FR-024 · SC-008–012 |
| 4c. Private payments and recovery | 4b | Exercise both methods, input holds, spending authorization, proof, submission, scanned activity and cold restart. | FR-008–013, FR-021–024 · SC-001, SC-005, SC-006, SC-011–013 |
| 5. Contacts and preferences | 4b for records, 4c for payment review | Test wallet isolation, address selection, stale edits, confirmed preferences and keyboard operation. | FR-014, FR-015, FR-018 · SC-007, SC-010 |
| 6. Acceptance and handoff | 1–5 | Recheck convergence, run the frozen production bundle against both service profiles, repeat negative tests and record the hash manifest. | FR-015–024 · SC-007–013 |

Apply accessibility, privacy and negative-path tests in each increment. For each
write, disable conflicting actions until the service reconciles the outcome. The
[recovery rules](contracts/README.md#reconciliation) use a creation-key lookup
when the caller has no operation ID. An expired quote cannot authorize a replacement.

## Verification and reporting

Follow the [validation guide](quickstart.md). Require passing lint, type checks,
automated tests and a production build before accepting implementation. Track each
phase in the task list. Start the [execution record](../../docs/execution-record.md)
and [Rust handoff](../../docs/rust-handoff.md) in Phase 1 and append results,
limitations and interface changes at every checkpoint. Regenerate only the
command reference section. Preserve the evidence history.

| Evidence | Status at planning |
| --- | --- |
| Design and constitution review | Pass before research and after design. No exception required. |
| Schema structure | Historical 0.1.0 check passed for 35 signatures, 74 accepted and 49 rejected examples. See the execution record for 0.2.0. |
| Generated types, Ajv and Rust serde parity | Not Run. The implementation toolchain and generated outputs are pending. |
| UI, demo, native transport, shell, lint, type checks and builds | Not Run. No application scaffold exists yet. |
| Real service, cryptography and chain execution | Out of Scope. No real-funds or security assurance is implied. |

The table above is the original planning baseline. For execution history see the
execution record. Follow the dependency table in [tasks.md](tasks.md#dependencies-and-execution-order),
including Phase 6A after T080 and the final compatibility run after convergence.
Task numbers remain stable across revisions.
