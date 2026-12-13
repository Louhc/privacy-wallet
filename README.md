<div align="center">

<img src="src-tauri/icons/icon.ico" alt="Privacy Wallet icon" width="96" height="96">

# Privacy Wallet

[![Node 24](https://img.shields.io/badge/node-24.x-339933?logo=node.js&logoColor=white)](package.json)
[![React 19](https://img.shields.io/badge/react-19-61DAFB?logo=react&logoColor=black)](package.json)
[![Tauri 2](https://img.shields.io/badge/tauri-2-24C8DB?logo=tauri&logoColor=white)](src-tauri/Cargo.toml)
[![Rust stable](https://img.shields.io/badge/rust-stable%20MSVC-000000?logo=rust&logoColor=white)](rust-toolchain.toml)
[![TypeScript strict](https://img.shields.io/badge/typescript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)

A desktop privacy wallet with a React/TypeScript interface, a Tauri shell and a Rust backend, plus an offline browser demo that simulates every wallet journey.

[Overview](#overview) • [Features](#features) • [Getting started](#getting-started) • [Project structure](#project-structure) • [Testing](#testing) • [Documentation](#documentation)

</div>

## Overview

Privacy Wallet separates the user interface from everything sensitive. Keys, seeds, notes, signing, proving and direct chain access stay in the Rust backend. The WebView only renders state and talks to the backend through a versioned, schema-checked IPC contract.

The project ships two builds from one codebase:

| Build | Entry | Purpose |
| --- | --- | --- |
| **Demo** | [`index.demo.html`](index.demo.html) | Offline browser rehearsal with fictitious wallets and simulated service responses |
| **Native** | [`index.native.html`](index.native.html) | Production desktop interface loaded by the Tauri shell, with no demo or mock code |

> [!IMPORTANT]
> The current feature, [001-privacy-wallet-frontend](specs/001-privacy-wallet-frontend/spec.md), delivers the interface and the wire contract. Live custody, signing, proving and chain access are **out of scope** for now. The desktop shell reports the wallet service as `unavailable` until a later backend spec enables it. It never falls back to demo mode.

```mermaid
flowchart LR
  UI["React UI<br/>src/features"] --> Client["BackendClient<br/>src/backend/client.ts"]
  Client -->|demo build| Mock["Mock adapter<br/>src/backend/mock"]
  Client -->|native build| Native["Native adapter<br/>src/backend/native"]
  Native -->|"IPC (versioned JSON schema)"| Shell["Tauri shell<br/>src-tauri"]
  Shell --> Service["Rust wallet service<br/>(future specs)"]
```

## Features

The interface is designed to become a RAILGUN-compatible wallet once a compatible service is connected:

- **Open and protect a wallet**: create, import or switch between full and view-only wallets, and lock them manually or automatically without leaving private data behind.
- **Know what can be spent**: separate public holdings from spendable, incoming, pending and reserved private funds, with exact precision and clear readiness reasons (sync, proof resources, PPOI).
- **Shield public tokens**: move public tokens into the private wallet with a separate public funding authority.
- **Send privately or withdraw publicly**: review amounts, fees and recipients before confirming.
- **Recover interrupted operations**: resume or resolve operations after a lock, restart or service interruption.
- **Reuse contacts and preferences**: keep an address book and wallet preferences.

Security properties enforced across both builds:

- No secret material in the WebView, storage, logs, snapshots or test artifacts.
- Strict CSP, navigation and popup guards, and minimal Tauri capability grants.
- Demo fixtures and debug code are excluded from the native bundle, checked by `npm run check:release-isolation`.
- Pinned dependencies governed by the [dependency policy](docs/dependency-policy.md).

## Getting started

### Prerequisites

- [Node.js 24](https://nodejs.org) and the npm version pinned in [package.json](package.json)
- [PowerShell 7.5+](https://learn.microsoft.com/powershell/scripting/install/installing-powershell) for contract checks

For the desktop shell you also need:

- Windows 11 x64 with WebView2
- Visual Studio C++ Build Tools and the Windows SDK
- [Rust](https://rustup.rs) stable `x86_64-pc-windows-msvc`, selected by [rust-toolchain.toml](rust-toolchain.toml)

### Install

```powershell
npm ci
```

### Run the offline demo

```powershell
npm run dev:demo
```

This opens the demo in your browser. All wallets and responses are fictitious, and the interface stays visibly labelled as a demo.

### Run the desktop shell

```powershell
npm run tauri -- dev
```

To build the desktop executable without an installer:

```powershell
npm run tauri -- build --no-bundle
```

> [!NOTE]
> Without a wallet service, the desktop app explains that the service is unavailable and keeps wallet actions disabled. This is expected.

## Project structure

```text
├── src/
│   ├── app/            # Entry points; only demo.tsx and native.tsx choose adapters
│   ├── backend/        # BackendClient, validation, generated types, mock and native adapters
│   ├── features/       # Screens: onboarding, holdings, payments, activity, contacts, preferences
│   ├── session/        # Wallet-scoped state, refresh and recovery
│   └── ui/             # Shared controls
├── src-tauri/          # Tauri shell and Rust backend (commands, contract types, capabilities)
├── specs/              # Spec Kit feature specs, plans, tasks and IPC contracts
├── scripts/            # Contract generator, import boundaries, release checks
├── tests/              # unit, component, contract, setup, shell and e2e suites
└── docs/               # Dependency policy, execution record, Rust handoff
```

## Testing

| Scope | Command |
| --- | --- |
| Lint, types and production build | `npm run lint`, `npm run typecheck`, `npm run build` |
| Unit, component, contract and adapter tests | `npm test` |
| Unit and component tests only | `npm run test:unit` |
| Import boundaries and generator | `npm run test:setup` |
| IPC contract | `npm run contracts:check`, `npm run test:contract` |
| Browser journeys (offline) | `npm run build:demo`, `npm run build`, `npm run test:e2e` |
| Rust backend | `cargo test --locked --manifest-path src-tauri/Cargo.toml` |

Install Chromium for Playwright once with `npx playwright install chromium`. End-to-end tests run against prebuilt bundles with external requests blocked, so rebuild both entries before running them.

> [!TIP]
> See the [Rust verification guide](src-tauri/AGENTS.md#verify-the-shell) for formatting, Clippy and desktop build checks, and the [validation guide](specs/001-privacy-wallet-frontend/quickstart.md) for full acceptance.

### Changing the IPC contract

The [IPC schema](specs/001-privacy-wallet-frontend/contracts/ipc-schema.json) is the source of truth. After updating it and the [service inventory](specs/001-privacy-wallet-frontend/backend-functions.md), regenerate the TypeScript types:

```powershell
npm run contracts:generate
```

> [!WARNING]
> Never hand-edit `src/backend/generated/`. Rust contract types in [contract.rs](src-tauri/src/contract.rs) are maintained by hand and must match the schema.

## Documentation

| Document | Contents |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Contributor and agent workflow, trust boundary, verification |
| [src-tauri/AGENTS.md](src-tauri/AGENTS.md) | Rust shell, IPC safety and crate management |
| [Constitution](.specify/memory/constitution.md) | Project principles and acceptance rules |
| [Feature spec](specs/001-privacy-wallet-frontend/spec.md) | User stories and acceptance scenarios |
| [Plan](specs/001-privacy-wallet-frontend/plan.md) and [tasks](specs/001-privacy-wallet-frontend/tasks.md) | Design and task breakdown |
| [Execution record](docs/execution-record.md) | Verification history per phase |
| [Rust handoff](docs/rust-handoff.md) | Interface notes for backend integration |
