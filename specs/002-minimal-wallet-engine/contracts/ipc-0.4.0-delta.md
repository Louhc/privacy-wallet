# IPC Contract Delta (`0.3.0` → `0.4.0`) & Desktop Sample Engine Profile

**Feature**: `002-minimal-wallet-engine`  
**Date**: 2026-12-14  
**Authoritative Schema**: `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json`  
**Authoritative Inventory**: `specs/001-privacy-wallet-frontend/backend-functions.md`

Per repository contract rules (`AGENTS.md`), `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` remains the **single source of truth** targeted by `scripts/generate-contracts.mjs`, `specs/001-privacy-wallet-frontend/contracts/check-contract.ps1`, `tests/contract/schema.test.ts`, and `src-tauri/tests/contract_fixtures.rs`. This document specifies the exact `0.4.0` contract changes, the desktop sample/evaluation capability profile, and the least-privilege Tauri command surface for `002-minimal-wallet-engine`.

---

## 1. Wire Contract Changes (`0.3.0` → `0.4.0`)

Version `0.4.0` is a breaking wire bump. Versions `0.1.0`, `0.2.0`, and `0.3.0` are rejected across every message branch (`Request`, `Success`, `Failure`, `Channel`, `Refresh`), including on reconnect.

| Schema Definition | `0.3.0` | `0.4.0` | Purpose |
| --- | --- | --- | --- |
| `Version` | `const: "0.3.0"` | `const: "0.4.0"` | Explicit breaking version bump. |
| `Method` | `"broadcaster" \| "selfRelay"` | `"broadcaster" \| "selfRelay" \| "direct"` | Supports immediate direct local sample ledger execution without broadcaster fees or public signing. Forbidden in `profile: "railgun"`. |
| `Capabilities` | 14 required fields | Adds required `resetSample: boolean` (15 required fields) | Explicitly gates sample session reset (`true` for desktop sample engine; `false` for `railgun` and default demo). |
| `WalletSetup` | `Sample \| ProtectedCreate` | `Sample \| SampleNamed \| ProtectedCreate` where `SampleNamed = { kind: "sampleNamed", label: Label }` | Supports named sample wallet creation (FR-002) without altering demo `Sample` (`sampleA \| sampleB`) or `ProtectedCreate`. |
| `WalletSummary` | `{ walletId, locked, revision }` | Adds optional `label?: Label` | Displays user-chosen wallet name in selector while keeping prior summaries valid. |
| `Wallet` (`locked` & `unlocked`) | No `label` field | Adds optional `label?: Label` on both variants | Displays user-chosen wallet name in active wallet header and locked state. |
| `Transaction` | No `counterparty` field | Adds optional `counterparty?: Destination` | Identifies the other party's sample address on incoming (`role: "receive"`) and outgoing transfers (FR-012, US3 AC2). |
| `Command` / `PendingCommand` / `Request` / `Success` | 38 commands (20 reads, 18 writes) | 39 commands (20 reads, **19 writes**): adds keyed write `reset_sample_session(args: {}) -> { reset: true }` | Resets all in-memory sample wallets, balances, treasury, quotes, submissions, and activity on demand (FR-015, SC-006). |

### New Command Wire Specification (`reset_sample_session`)

- **Command**: `"reset_sample_session"` (Write — requires `idempotencyKey`)
- **Request**:
  ```json
  {
    "kind": "request",
    "version": "0.4.0",
    "command": "reset_sample_session",
    "requestId": "r-reset-1",
    "idempotencyKey": "k-reset-1",
    "args": {}
  }
  ```
- **Success**:
  ```json
  {
    "kind": "success",
    "version": "0.4.0",
    "command": "reset_sample_session",
    "requestId": "r-reset-1",
    "result": { "reset": true }
  }
  ```
- **Constraints**: Accepted only when the backend declares `profile: "sample"` and `resetSample: true`. Rejected with `ErrorCode::Unsupported` on `railgun` profiles or when `resetSample: false`. Identical replay of the same `idempotencyKey` returns `{ "reset": true }`.

---

## 2. Desktop Sample/Evaluation Capability Profile (FR-019)

When the desktop Rust minimal wallet engine is active, `get_app_health` and `get_capabilities` return:

```json
// get_app_health result
{ "status": "ready" }
```

```json
// get_capabilities result
{
  "contractVersion": "0.4.0",
  "profile": "sample",
  "networks": ["9001"],
  "actions": ["view", "receive", "shield", "transfer", "unshield"],
  "methods": ["direct"],
  "interactions": "simulated",
  "publicSigning": "unavailable",
  "privateSpending": "unavailable",
  "userPreparation": false,
  "shieldPreparation": false,
  "createSample": true,
  "importSample": false,
  "createProtected": false,
  "restoreProtected": false,
  "resetSample": true
}
```

### Desktop Bootstrap Compatibility Rules (`src/app/bootstrap.ts`)

Native desktop builds (`allowSampleInteractions: false`) accept **strictly** two closed profiles and reject every other combination as `incompatible`:

1. **Future Real RAILGUN Profile (`profile === "railgun"`)**:
   - `interactions === "protected"`, `publicSigning !== "simulated"`, `privateSpending !== "simulated"`, `createSample === false`, `importSample === false`, `resetSample === false`, and `!methods.includes("direct")`.
2. **Explicit Desktop Sample/Evaluation Profile (`profile === "sample"`)**:
   - `interactions === "simulated"`, `publicSigning === "unavailable"`, `privateSpending === "unavailable"`, `createProtected === false`, `restoreProtected === false`, `importSample === false`, `methods` contains only `"direct"`, and `actions` excludes `"authorize"`, `"prove"`, `"submit"`, `"approve"`, `"sync"`, `"prepare"`, `"prepareShield"`.
   - Frontend displays a persistent non-dismissible fictitious-funds evaluation banner and gates all actions solely on declared capabilities.

Any hybrid or inconsistent capability payload (e.g., `profile: "railgun"` with `simulated` authority or `direct` method, or `profile: "sample"` claiming `protected` signing) fails visibly with `phase: "incompatible"` (`incompatibilityReason: "sampleAuthority"`) and `DISABLED_GATES`.

---

## 3. Sample Network & Command Semantics

### `get_network_status({ chainId: "9001" })`

```json
{
  "chainId": "9001",
  "available": true,
  "deploymentId": "eval-railgun-sim-v1",
  "protocolVersion": "sample-bookkeeping-0.1",
  "gasAsset": {
    "chainId": "9001",
    "assetId": "eval-gas",
    "symbol": "sGAS",
    "decimals": "18"
  },
  "shieldSpender": {
    "kind": "public",
    "chainId": "9001",
    "value": "sample-contract:9001:shield-vault"
  },
  "proofResources": [],
  "methods": ["direct"],
  "feeAssets": []
}
```
Any other `chainId` returns `Failure { code: "unsupported", message: "checkInput", retry: "never" }`.

### `list_assets({ chainId: "9001", page })`

Returns the two fictitious ERC-20-style tokens only (`eval-wgas` / `sWGAS` / 18 decimals; `eval-usd` / `sUSD` / 6 decimals). The native gas asset (`eval-gas`) is **never** included in `list_assets`.

### `get_sync_status({ scope })`

Returns:
```json
{
  "scope": { "walletId": "<id>", "chainId": "9001" },
  "origin": "0",
  "current": "0",
  "target": "0",
  "stage": "ready",
  "eligibilityStage": "ready",
  "supportedActions": [],
  "updatedAt": "<utc>",
  "canRetry": false,
  "unavailableReason": "notNeeded"
}
```

### Error Code Mapping (FR-009, FR-010, FR-013)

| Condition | `SafeError.code` | `SafeError.message` | `SafeError.retry` |
| --- | --- | --- | --- |
| Unknown wallet, unknown operation/tx, unknown recipient sample address | `notFound` | `checkInput` | `never` |
| Unsupported network, native gas asset in shield/unshield/transfer, unsupported method/command/setup variant | `unsupported` | `checkInput` | `never` |
| Malformed amount/address/label/cursor/page, same-balance operation (self-transfer or non-owned shield/unshield destination), mismatched inner command | `invalid` | `checkInput` | `never` |
| Insufficient funding balance (shield) or private spendable balance (unshield/transfer) | `insufficient` | `checkInput` | `never` |
| Expired quote on `create_operation` | `expired` | `review` | `newReview` |
| Altered quote terms or deployment mismatch on `create_operation` | `changed` | `review` | `newReview` |
| Reused `idempotencyKey` with different payload, or quote already consumed by another key | `conflict` | `refresh` | `never` |
| Internal lock poisoning (defensive, no panic) | `unavailable` | `unavailable` | `readAgain` |

---

## 4. Least-Privilege Tauri Command & Capability Surface

Exactly **20 commands** are registered in `src-tauri/src/lib.rs` (`tauri::generate_handler!`), `src-tauri/build.rs` (`AppManifest::commands`), and `src-tauri/capabilities/main.json` (plus `core:event:allow-listen` and `core:event:allow-unlisten`):

1. `get_app_health`
2. `get_capabilities`
3. `list_networks`
4. `get_network_status`
5. `list_assets`
6. `list_wallets`
7. `create_wallet`
8. `get_wallet`
9. `get_public_account`
10. `get_public_balances`
11. `get_private_balances`
12. `get_sync_status`
13. `estimate_operation`
14. `create_operation`
15. `list_operations`
16. `get_operation`
17. `list_transactions`
18. `get_transaction`
19. `list_pending_requests`
20. `reset_sample_session`

The remaining **19 commands** in the `0.4.0` contract (`import_wallet`, `unlock_wallet`, `lock_wallet`, `select_public_account`, `start_sync`, `get_artifact_status`, `ensure_artifacts`, `prepare_shield`, `approve_operation_token`, `start_proving`, `authorize_operation`, `submit_operation`, `cancel_operation`, `list_contacts`, `create_contact`, `update_contact`, `delete_contact`, `get_settings`, `update_settings`) remain **unregistered and ungranted** in the desktop shell until future features explicitly enable them.

---

## 5. Synchronization Checklist

Before implementing engine handlers or frontend components, all of the following MUST be updated together and pass automated checks:

1. `specs/001-privacy-wallet-frontend/contracts/ipc-schema.json` (bump to `0.4.0`, 39 commands)
2. `specs/001-privacy-wallet-frontend/backend-functions.md` (bump to `0.4.0`, add `reset_sample_session`, update desktop sample profile note)
3. `specs/001-privacy-wallet-frontend/contracts/README.md` (document `0.4.0` desktop sample profile rules)
4. `specs/001-privacy-wallet-frontend/contracts/check-contract.ps1` (update version `'0.4.0'`, 39 commands / 19 writes, reject `'0.3.0'`)
5. Run `npm run contracts:generate` (regenerates `src/backend/generated/messages.ts`, `src/backend/generated/validators.ts`, and generated block in `docs/rust-handoff.md`)
6. `src-tauri/src/contract.rs` (hand-maintained `Version::V0_4_0`, `Command::ALL: [Command; 39]`, `Method::Direct`, `Capabilities::reset_sample`, `WalletSetup::SampleNamed`, `WalletSummary`/`Wallet` `label`, `Transaction::counterparty`, `ResetSampleSession` request/result)
7. `tests/contract/fixtures/messages.json`, `tests/contract/schema.test.ts`, `tests/contract/adapters.test.ts`, and `src-tauri/tests/contract_fixtures.rs` (include accepted/rejected fixtures for `0.3.0` rejection, `SampleNamed`, `Method::Direct`, `reset_sample_session`, `Transaction.counterparty`, `Wallet.label`, and secret-field rejection)
8. `docs/rust-handoff.md` (append dated `0.4.0` interface change entry outside the generated block; preserve history)
