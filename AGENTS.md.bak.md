# Privacy Wallet

This repository contains a React and TypeScript wallet UI with separate browser
demo and Tauri desktop entries. Run commands from the repository root.

## Find the right instructions

Use this file for repository navigation, commands and working conventions.
Keep requirements, design decisions and progress in Spec Kit. The feature
links below point to the wallet frontend.

| Question | Source |
| --- | --- |
| Which principles, security boundaries and acceptance rules apply across features? | [Constitution](.specify/memory/constitution.md) |
| What behavior is in scope, and which scenarios must pass? | [spec.md](specs/001-privacy-wallet-frontend/spec.md) |
| How is the feature implemented? | [plan.md](specs/001-privacy-wallet-frontend/plan.md), `data-model.md` and `contracts/` |
| What is the task order and status? | [tasks.md](specs/001-privacy-wallet-frontend/tasks.md) |
| How do I verify the feature? | [quickstart.md](specs/001-privacy-wallet-frontend/quickstart.md) |

For feature work, start with the requested task IDs or story. Resolve the active
directory with `pwsh -NoProfile -File .specify/scripts/powershell/check-prerequisites.ps1 -PathsOnly -Json`.
Check the result against the request. The Git branch alone can be ambiguous.
If the local pointer is missing, use the requested directory under [specs/](specs/)
or set `SPECIFY_FEATURE_DIRECTORY` for the session.

Read the relevant requirements and task dependencies before editing. Record
requested behavior changes in the feature spec, then update affected plans and
tasks. If documents conflict, cite the relevant sections and resolve the conflict
before implementing that part. Follow the constitution's amendment process for
changes to project principles.

## Set up and run

- Use Node 24 and the npm version pinned in [package.json](package.json). Run
  `npm ci` on a fresh checkout. Contract checks need PowerShell 7.5 or later.
- Run `npm run dev:demo` for the browser demo. Use fictitious data only.
- Run `npm run tauri -- dev` for the desktop shell. It starts Vite itself.
  See `quickstart.md` for Windows, WebView2 and Rust MSVC prerequisites.

## Make changes

- Check `git status --short` first. Preserve unrelated work and stay within the
  requested task range. For story work, run the new tests and confirm they fail
  for the expected reason before implementing the change.
- Follow the existing strict TypeScript style. Use two spaces, single quotes,
  type-only imports and no trailing semicolons.
- Put screens in `src/features/`, shared controls in `src/ui/` and wallet-scoped
  state in `src/session/`. Import backend types and operations through
  `src/backend/client.ts`. Only `src/app/demo.tsx` and `src/app/native.tsx` select
  adapters. See [import boundaries](scripts/import-boundaries.mjs) for the lint rules.
- For wire format changes, edit the [IPC schema](specs/001-privacy-wallet-frontend/contracts/ipc-schema.json)
  and run `npm run contracts:generate`. Never hand-edit `src/backend/generated/`
  or the marked reference in [the Rust handoff](docs/rust-handoff.md). Check
  both adapters and Rust mappings against `tests/contract/fixtures/messages.json`.

### Reuse existing code

- Before creating a module, search for the behavior in existing code, callers
  and tests. Reuse or extend a suitable implementation when its responsibilities
  and import boundaries fit.
- Whenever you notice duplication, assess whether the copies should change
  together. Consolidate clear duplication within scope. Keep independent checks
  separate when sharing would weaken isolation or make tests verify themselves.
- In your final response, report duplication even when it is justified. Name
  the files or symbols, explain why and say what you consolidated, kept or
  deferred. Flag unrelated cleanup without expanding the task.

### Verify dependencies before use

- Before adding or upgrading a dependency, including development tools and
  one-off CLI packages, check whether existing code or dependencies suffice.
- Before installation or execution, cross-check the exact name, scope, publisher
  and version against the upstream project's official documentation or source
  and the intended registry (npm or crates.io). Registry presence alone cannot
  establish identity. Never use `npx` or an install command to test a guess.
- Review release history, provenance when available, install or build scripts
  and version-specific advisories in the [GitHub Advisory Database](https://github.com/advisories)
  or [RustSec](https://rustsec.org/). If identity is unclear or a security
  concern remains unresolved, leave the dependency out and report the issue.
- Pin the reviewed version, inspect the lockfile diff for unexpected sources
  and transitive dependencies, and report the version, verification sources
  and any remaining risks.

## Verify the change

| Scope | Commands |
| --- | --- |
| Static checks | `npm run lint` and `npm run typecheck` |
| Unit, component and contract tests | `npm test` or a focused run such as `npm test -- tests/unit/amounts.test.ts` |
| Import boundaries and generator | `npm run test:setup` |
| IPC drift, schema and generator | `npm run contracts:check` and `npm run test:contract` in addition to Vitest |
| Production frontend | `npm run build` writes to `dist/native/` |
| Browser journeys | `npm run build:demo`, then `npm run build`, then `npm run test:e2e` |
| Rust and desktop | `cargo test --locked --manifest-path src-tauri/Cargo.toml` and `npm run tauri -- build --no-bundle` |

Install Chromium once with `npx playwright install chromium`. Rebuild both
entries before browser tests because [the preview server](tests/e2e/preview.ts)
reuses existing bundles. Import `test` and `expect` from `./fixtures` in E2E
specs to keep traffic local. Keep wallet payloads out of logs and test artifacts.

Use focused checks while iterating. Follow the constitution and feature
quickstart for full acceptance. Update `tasks.md` only for verified work.
When a task specifically calls for a failing test, record the expected failure
and the pending implementation separately.

At phase or feature completion, append results to the
[execution record](docs/execution-record.md) and update the Rust handoff outside
the generated block. Preserve prior entries. Separate demo, contract, shell,
Rust and live integration results. Identify failures, skipped checks and
unverified behavior.
