# Implementation Plan: Privacy Wallet Frontend

**Branch**: `master` · **Spec Kit feature**: `001-privacy-wallet-frontend` · **Date**: 2026-12-12

**Input**: [Feature specification](spec.md), [service inventory](backend-functions.md) and [constitution v1.0.0](../../.specify/memory/constitution.md).

## Summary

Deliver the six wallet journeys with fictitious funds and a separate desktop build that
checks for a compatible service. Share the same screens and typed `BackendClient`.
The demo must finish Shield, Private Transfer and Unshield offline. The native build
must explain a missing service and disable dependent actions. A working demo provides
no evidence of real custody, signing, proving or settlement.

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
  one synthetic network, two fungible assets, three payment flows, two submission
  methods, 35 service functions and six stories. Fixture choices are test inputs only.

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
tooling, fixture boundaries and recovery choices. The active contract version is
`0.2.0`. Shape validation is necessary before accepting any message. The service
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

## Phase 1 — Design and delivery order

The [task phases](tasks.md#dependencies-and-execution-order) implement the following increments. Each feature can start with
a prepared sample state. Do not wait for a live backend to test the demo.

| Increment | Depends on | Deliverable and exit check | Coverage |
| --- | --- | --- | --- |
| 1. Contract and shell | Design | Generate types and validators, verify Rust mappings, implement the two entry points and enforce import boundaries. Demo starts offline. Native absence fails visibly. | FR-001, FR-002, FR-016 · SC-008 |
| 2. Wallet and holdings | 1 | Exercise both wallet types, switching, lock, precision, readiness and privacy checks with distinct fixture permissions. | FR-003, FR-004, FR-005, FR-006, FR-007 · SC-002, SC-003 |
| 3. Payment and recovery foundation | 2 | Implement shared review, scoped receipt lookup, shared submission, activity reads and refresh before enabling payments. Exercise lost replies and superseded snapshots on prepared operations. | FR-009, FR-012, FR-013 · SC-005, SC-006 |
| 4. Payment journeys | 3 | Verify allowance-gated Shield, private transfers and withdrawals, both methods, expiry, proof progress, cancellation and reversals end to end. | FR-008, FR-009, FR-010, FR-011, FR-012, FR-013 · SC-001, SC-004, SC-005, SC-006 |
| 5. Contacts and preferences | 2 for records, 4 for payment review | Test wallet isolation, address selection, stale edits, confirmed preferences and keyboard operation. | FR-014, FR-015 · SC-007 |
| 6. Acceptance and handoff | 1–5 | Repeat the six stories at both sizes, check release isolation and document each service requirement and unverified native dependency. | FR-015, FR-016 · SC-007, SC-008 |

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

The backlog contains 113 tasks across ten phases. Increments 1–6 correspond
to task phases 1–2, 3–4, 5, 6–8, 9 and 10 respectively. Start implementation
at T001. The existing design checks do not establish application acceptance.
