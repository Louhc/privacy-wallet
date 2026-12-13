# Phase 0 research — Privacy Wallet Frontend

The [specification](spec.md) fixes the user journeys. These decisions fill in the
choices needed to test them. The [service inventory](backend-functions.md) remains
the behavioral reference. Sections 1–6 record the original planning baseline.

## 1. Runtime and build separation

**Decision.** Target Windows 11 x64, WebView2, MSVC Rust stable, Tauri 2 and a
separate Chromium demo. Use Node 24, npm, React and React DOM 19, strict TypeScript 6
and Vite 8. Check peer compatibility at scaffolding and lock the resolved versions.
Give Vite distinct demo and native entry modules and output directories. Tauri
packages only the native output. Development can serve static assets locally.

**Rationale.** An explicit import graph makes it possible to inspect the release
for demo code. Keep type checking independent of transpilation. The current PATH
selects an unconfigured Node shim and a GNU Rust host. A separate Node 24 executable
exists. Select the intended toolchains before build validation. No global changes
are needed to review this design.

**Alternatives considered.** A runtime switch permits an unintended fallback. A
second UI duplicates workflows. A browser-only release omits shell validation.

Sources — [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/),
[React with TypeScript](https://react.dev/learn/typescript), [Vite](https://vite.dev/guide/),
[type checking](https://vite.dev/guide/features.html#typescript).

## 2. Desktop authority and transport

**Decision.** Use a single bundled main window. Register only required commands,
declare them in the Tauri build manifest and explicitly grant them to that window.
Disallow remote capabilities, unused plugins, external navigation and popups.
Restrict production CSP to packaged assets and necessary Tauri IPC sources. Retain
asset hashes or nonces. Deny dynamic code evaluation. Commands carry validated
requests and results. Channels report advisory progress. Events request refreshes.

**Rationale.** Shell permissions limit the caller surface. Every service action
still needs independent authorization. A missed notification must never decide
whether funds are spendable. Events carry no private payload.

**Alternatives considered.** A localhost wallet server adds another access path.
Global event payloads expose state across listeners. Polling alone loses stage detail.

Sources — [Capabilities](https://v2.tauri.app/security/capabilities/),
[CSP](https://v2.tauri.app/security/csp/), [commands](https://v2.tauri.app/develop/calling-rust/),
[channels and events](https://v2.tauri.app/develop/calling-frontend/).

## 3. Wire types, errors and precision

**Decision.** Use JSON Schema draft-07 and local references, a closed branch per
message tag, and exact version matching for this first contract. Generate TypeScript
and the command reference, compile Ajv validators at build time with date-time format
checks, and reject coercion, implicit defaults and extra fields. Check Rust mappings
against the same valid and invalid corpus. Keep optional fields distinct from null.
Use unsigned decimal strings on the wire and exact integers for arithmetic.

**Rationale.** Generated types alone cannot check incoming data or enforce patterns.
Precompilation keeps dynamic evaluation out of the WebView. Preserve large balances
and never infer monetary precision from a ticker. The schema constrains shape.
Ownership, expiry and state transitions still require service checks.

**Alternatives considered.** Parallel handwritten wire schemas drift. A single
permissive result object loses command correlation. Floating-point rounding can
change the amount a user confirms.

Sources — [Ajv standalone](https://ajv.js.org/standalone.html),
[Ajv security](https://ajv.js.org/security.html#content-security-policy),
[formats](https://ajv.js.org/guide/formats.html),
[TypeScript generator](https://github.com/bcherny/json-schema-to-typescript),
[serde tags](https://serde.rs/enum-representations.html),
[Rust schema validation](https://docs.rs/jsonschema/latest/jsonschema/).

## 4. Lost replies and interrupted work

**Decision.** Keep all 35 command names. Extend the existing `list_operations`
filter with an exact creation-key lookup, separate from paged browsing. Bind every
write key to caller, command and applicable wallet/network context. Keep receipts
for the mock instance lifetime. Accept an operation and record its key atomically.
Return a definitive rejection only for an existing service receipt that prevents
later acceptance under the same key. The lookup itself is read-only.
An unresolved lookup blocks another attempt. Known operations use `get_operation`.
Detach observation on navigation, invalidate views on lock and re-read on resume.

**Rationale.** A timeout may follow acceptance. No amount, timestamp or empty page
can identify the original write. A conclusive negative must also exclude a delayed
first delivery. A restarted demo is a new dataset. Native recovery would require a
durable service journal, an authenticated way to restore outstanding work and an
agreed retention policy before enabling real writes.

**Alternatives considered.** Blind retries risk duplicate effects. Adding a new
command duplicates the scoped lookup. Storing request bodies in the WebView violates
session isolation.

Source — [AWS Builders' Library on retries, client keys and late arrivals](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).

## 5. Quote expiry and authorization

**Decision.** In the simulated service, stop advancement on expiry or changed terms.
After creation, keep the affected operation visible. For unbroadcast work, require
confirmed cancellation and reservation reconciliation before a fresh operation with
a new quote, key and consent. Preserve any prior approval transaction and re-read its
allowance. If a deposit or spend might have been broadcast, reconcile it first.

**Rationale.** The existing cancellation and creation commands can express this flow.
A new intent cannot inherit a prior proof, reservation or authorization. A confirmed
token approval is a separate effect.

**Alternatives considered.** Updating a quote in place would need explicit proof
invalidation and reservation transfer semantics. Silent renewal bypasses review.

## 6. Demo records and evidence

**Decision.** Use two sample wallets and fixture-only permissions, one invented
network, two tokens with 6 and 18 decimals and a separate gas balance. Scope contacts
and settings to a wallet. Filter destinations by network and kind. Use a controllable
mock clock, injected delivery failures and a maximum of 50 items per page. Verify six
journeys at 1280×800 and 800×600 with keyboard-only Playwright tests in fresh contexts.
Use Vitest and Testing Library for transitions and focused component checks.

**Rationale.** Two different precisions expose rounding, two wallets expose stale
responses, and 51 records expose pagination mistakes. Blocking external traffic from
startup and switching offline after loading the local bundle tests independence.
A separate native smoke test verifies actual shell behavior.

**Alternatives considered.** Shared preferences risk cross-wallet surprises. Persisted
demo data is unnecessary. Browser coverage cannot validate the native permission file.

Sources — [Vitest](https://vitest.dev/guide/), [Playwright prerequisites](https://playwright.dev/docs/intro#system-requirements),
[keyboard](https://playwright.dev/docs/api/class-keyboard), [offline contexts](https://playwright.dev/docs/api/class-browsercontext#browser-context-set-offline).

## 7. RAILGUN integration after T080 · 2026-12-13

**Decision.** Freeze the production bundle and its versioned service boundary
before handing off to the Rust team. Use the upstream
[Wallet SDK 10.9.0](https://github.com/Railgun-Community/wallet/tree/5c9d04c844879b8377d91775052e88c836b48730)
and [Engine 9.6.0](https://github.com/Railgun-Community/engine/tree/6e2614d53a106dd62abad91e7ce03ee4a3956138)
as reference snapshots. No SDK, deployment or cryptographic parameter is selected.

| Reference | Consequence for frontend acceptance |
| --- | --- |
| [Address encoding](https://github.com/Railgun-Community/engine/blob/6e2614d53a106dd62abad91e7ce03ee4a3956138/src/key-derivation/bech32.ts) | Keep selected network separate from universal or restricted private address scope. The service validates the address. |
| [Balance callbacks](https://docs.railgun.org/developer-guide/wallet/private-balances/balance-and-sync-callbacks) and [chain policy](https://github.com/Railgun-Community/engine/blob/6e2614d53a106dd62abad91e7ce03ee4a3956138/src/poi/poi.ts#L295-L315) | Present service eligibility by reason. A successful scan says nothing about a required proof's status. |
| [Shield](https://docs.railgun.org/developer-guide/wallet/transactions/shielding/shield-erc-20-tokens) and [treasury deductions](https://docs.railgun.org/community-faqs/readme/costs-and-fees) | Separate public payer, private beneficiary, preparation, allowance and quoted deductions. Avoid hardcoded rates. |
| [Broadcaster selection](https://docs.railgun.org/developer-guide/wallet/broadcasters) and [private transfer](https://docs.railgun.org/developer-guide/wallet/transactions/private-transfers/private-erc-20-transfers) | Review the fee asset, recipient, submission method and payer. Preserve the bound selection through proving. |
| [Change outputs](https://github.com/Railgun-Community/engine/blob/6e2614d53a106dd62abad91e7ce03ee4a3956138/src/transaction/transaction-batch.ts#L328-L357) and [spending signature](https://github.com/Railgun-Community/engine/blob/6e2614d53a106dd62abad91e7ce03ee4a3956138/src/transaction/transaction-batch.ts#L479-L555) | Reserve whole inputs in the service. The signature is needed for proof generation. A later public signature is independent. |

**Evidence limits.** Compare two independent sets of service replies through
the production adapter. A shared implementation of both sides could hide the
same incorrect assumption. A Rust message round trip checks serialization only.
Real protocol vectors, deployment verification, native custody and settlement
remain separate backend acceptance work.

## Scope decision

All planning questions for the fictitious delivery are resolved. The demo cannot
establish real phrase handling, custody, signer responsibilities, permission defaults,
proof limits, deployment, transaction finality or durable recovery. Keep those paths
disabled until separately confirmed. No fixture value defines a live protocol rule.
