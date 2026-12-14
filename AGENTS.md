# Privacy Wallet

Full-stack desktop privacy wallet built with a React/TypeScript UI, a Tauri
desktop shell, and a Rust backend (custody, signing, proving, and chain
access). The repository also includes an offline browser demo that simulates
wallet operations. Capabilities are delivered incrementally per feature spec
(for example, live custody, signing, proving, and chain access are out of scope
for [001-privacy-wallet-frontend](specs/001-privacy-wallet-frontend/spec.md)
and will be enabled by subsequent backend/protocol specs).

Run commands from the repository root. Also read [src-tauri/AGENTS.md](src-tauri/AGENTS.md)
for Rust backend, cryptography, shell configuration, permissions, or
cross-language IPC changes.

## Start with the requested scope

- Run `git status --short` first. Preserve unrelated work. Only commit, push,
  switch branches, or rewrite history when explicitly asked, even when
  `tasks.md` suggests committing after each task.
- **Trust & privacy boundary**: Keep all secret material (keys, seeds, notes),
  signing, proving, and direct chain access strictly in the Rust backend—never
  in the React/WebView layer. Use fictitious data only in demos and tests. Keep
  wallet payloads out of WebView storage, logs, snapshots, and test artifacts.
  Preserve test output redaction and keep Playwright traces, screenshots, and
  video disabled.
- For an isolated fix, refactor, or chore unrelated to a feature, use focused
  checks. Skip Spec Kit and execution records unless asked.
- For feature work, match the requested story or task IDs to `FEATURE_DIR` from
  `pwsh -NoProfile -File .specify/scripts/powershell/check-prerequisites.ps1 -PathsOnly -Json`.
  The branch alone is ambiguous. Without PowerShell or a local pointer, locate
  the requested directory under [specs/](specs/). Set `SPECIFY_FEATURE_DIRECTORY`
  for the session if needed.

| Decision | Where to look |
| --- | --- |
| Project principles, approvals, and acceptance rules | [Constitution](.specify/memory/constitution.md) |
| User-visible behavior and acceptance scenarios | The feature's `spec.md` |
| Design, state, protocol, and service responsibilities | `plan.md`, `data-model.md`, `backend-functions.md`, and `contracts/` |
| Task dependencies, progress, and verification | `tasks.md` and `quickstart.md` |

Check prerequisites and implement only the requested IDs. Leave gaps between
task ranges untouched. Check convergence items against current code and tests
before reimplementing earlier work. For stories, write tests first and confirm
they fail for the intended reason.

Record requested behavior changes in the spec before updating affected plans
and tasks. Cite and resolve conflicting sections before implementing that part.
Ask before changing architecture, cryptographic assumptions, or schemas outside
the active spec. Follow the constitution's amendment process for changes to
project principles.

## Work within the codebase

- **Reuse & duplication**: Search modules, callers, and tests before adding
  functionality. Reuse or extend suitable code. Consolidate duplication within
  scope when the copies should evolve together. Keep independent security and
  test checks separate. Report only retained or deferred duplication, naming
  the files or symbols and why.
- **Dependencies**: Before adding or upgrading packages (npm or Cargo,
  including one-off tools), follow the [dependency policy](docs/dependency-policy.md).
  Never install or run an unverified package, including through `npx`. Report
  the pinned version, verification sources, lockfile changes, and remaining risks.
- **Frontend (`src/`)**: Follow strict TypeScript and use type-only imports.
  Put screens in `src/features/`, shared controls in `src/ui/`, and
  wallet-scoped state, refresh, and recovery in `src/session/`. Access the
  backend through [BackendClient](src/backend/client.ts). Only
  `src/app/demo.tsx` and `src/app/native.tsx` choose adapters. Keep demo
  fixtures in `src/backend/mock/` and Tauri imports in `src/backend/native/`.
  Never fall back to demo mode. See [import rules](scripts/import-boundaries.mjs).
- **Backend & desktop (`src-tauri/`)**: Keep Tauri commands thin and isolate
  core wallet, cryptography, proving, and chain logic in Rust domain modules
  (or workspace crates as introduced). Follow [src-tauri/AGENTS.md](src-tauri/AGENTS.md)
  for Rust safety, error handling, and capability boundaries.

## Change the wire contract

1. Check the active [IPC schema](specs/001-privacy-wallet-frontend/contracts/ipc-schema.json)
   and [message rules](specs/001-privacy-wallet-frontend/contracts/README.md).
   The [generator](scripts/generate-contracts.mjs) and contract checks currently
   target this directory explicitly, independent of the Spec Kit feature pointer.
2. Update the schema and [service inventory](specs/001-privacy-wallet-frontend/backend-functions.md)
   together. Bump the version for breaking changes. Run `npm run contracts:generate`.
   Never hand-edit `src/backend/generated/` or the generated Rust handoff reference.
3. Update both frontend adapters, Rust command/service mappings, and
   [shared fixtures](tests/contract/fixtures/messages.json) as applicable. Run
   the IPC and Rust checks below.

## Run and verify

Use Node 24 and the npm version in [package.json](package.json). Run `npm ci`
on a fresh checkout. Contract checks need PowerShell 7.5+. Start the demo with
`npm run dev:demo` or the desktop shell with `npm run tauri -- dev`.

| Scope | Commands |
| --- | --- |
| Static checks and production frontend | `npm run lint`, `npm run typecheck`, `npm run build` |
| Vitest, including contract and adapter tests | `npm test` |
| Focused checks | `npm run test:unit` for unit and component tests or `npm test -- tests/unit/amounts.test.ts` for one file |
| Import boundaries and generator | `npm run test:setup` |
| IPC | `npm run contracts:check`, `npm run test:contract`, and `npm test -- tests/contract` |
| Browser journeys | `npm run build:demo`, then `npm run build`, then `npm run test:e2e` |
| Rust backend, shell, and desktop build | [Rust verification](src-tauri/AGENTS.md#verify-the-shell) |

With the pinned Playwright installed locally, run `npx playwright install chromium`
once. Import `test` and `expect` from `./fixtures` in E2E specs. Rebuild both
entries because [the preview](tests/e2e/preview.ts) reuses existing bundles.
Check `dist/native/` for demo controls and mock code when changing the entry
points or preparing a release.

## Close the requested work

Mark only verified tasks in `tasks.md`. For test-only tasks, record expected
failures and pending implementation separately. Keep unfinished phases open.
For full acceptance, follow the constitution and the feature's `quickstart.md`.

At each phase or feature checkpoint, append commands, environment, outcomes,
and gaps to [the execution record](docs/execution-record.md). Append interface
changes or an explicit no-change note to [the Rust handoff](docs/rust-handoff.md)
outside the generated block. Preserve history. Report demo, contract, Rust
mappings, shell, live service, cryptography, and on-chain evidence separately.
Use `Pass`, `Failed`, `Not Run`, or `Out of Scope`.

## Current Status

[001-privacy-wallet-frontend](specs/001-privacy-wallet-frontend/) was completed. Now work on [002-minimal-wallet-engine](specs/002-minimal-wallet-engine/).