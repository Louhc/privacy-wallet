# Data Model: Minimal Wallet Engine

**Feature**: `002-minimal-wallet-engine`  
**Date**: 2026-12-14  
**Spec**: [spec.md](spec.md) · **Research**: [research.md](research.md)

All authoritative state described below lives strictly in memory inside the Rust desktop backend (`src-tauri/src/wallet/`). The React/TypeScript WebView never computes, caches authoritatively, or persists balances or ledger entries.

---

## 1. Domain Entities & Relationships

```text
WalletConfig (immutable per engine instance)
  ├── network: SampleNetworkConfig (exactly 1 network: chainId "9001")
  ├── gas_asset: GasAssetConfig (1 native public-only asset: sGAS, 18 decimals)
  ├── tokens: [TokenAssetConfig; 2] (sWGAS 18 decimals, sUSD 6 decimals)
  ├── shield_spender: Public ("sample-contract:9001:shield-vault")
  ├── treasury_address: Public ("sample-treasury:9001:protocol")
  ├── fee_bps: u16 (default 25, invariant: < 10_000)
  └── opening_balances: OpeningBalancesConfig

WalletState (shared across all sample wallets in one session, guarded by a single std::sync::Mutex<WalletState>)
  ├── session_revision: u64
  ├── next_wallet_seq: u64
  ├── next_quote_seq: u64
  ├── next_operation_seq: u64
  ├── next_transaction_seq: u64
  ├── wallets: BTreeMap<WalletId, SampleWallet>
  ├── receive_index: HashMap<String, WalletId>     (canonical receive address -> WalletId)
  ├── treasury: ProtocolTreasury                   (assetId -> u128 accumulated fees)
  ├── quotes: HashMap<QuoteId, IssuedQuote>        (active & consumed quotes for binding checks)
  ├── operations: HashMap<OperationId, OperationRecord>
  ├── transactions: HashMap<TransactionId, TransactionRecord>
  ├── creation_keys: HashMap<(WalletId, ChainId, String), CreationOutcome>
  └── idempotency: HashMap<(Command, String), IdempotencyEntry>
```

---

## 2. Entity Definitions & Field Rules

### 2.1 `SampleNetworkConfig` & `AssetConfig`

| Entity | Field | Type (Rust / Wire) | Exact Sample Value / Rule |
| --- | --- | --- | --- |
| Network | `chain_id` | `String` (`UInt`) | `"9001"` (single fictitious EVM-style network) |
| Network | `label` | `String` (`Label`) | `"Sample Evaluation Network (Fictitious)"` |
| Network | `deployment_id` | `String` (`Id`) | `"eval-railgun-sim-v1"` |
| Network | `protocol_version` | `String` (`Id`) | `"sample-bookkeeping-0.1"` |
| Network | `shield_spender` | `Public` | `{ kind: "public", chainId: "9001", value: "sample-contract:9001:shield-vault" }` |
| Native Gas Asset | `asset_id` / `symbol` / `decimals` | `Id` / `Label` / `u8` (`UInt`) | `"eval-gas"` / `"sGAS"` / `18` (`"18"`). Held **only** in public funding balance; rejected for shield, unshield, and private transfer (`ErrorCode::Unsupported`). |
| ERC-20 Token 1 | `asset_id` / `symbol` / `decimals` / `contract` | `Id` / `Label` / `u8` / `Public` | `"eval-wgas"` / `"sWGAS"` / `18` / `"sample-contract:9001:wgas"` (wrapped-native-like). |
| ERC-20 Token 2 | `asset_id` / `symbol` / `decimals` / `contract` | `Id` / `Label` / `u8` / `Public` | `"eval-usd"` / `"sUSD"` / `6` / `"sample-contract:9001:susd"` (stablecoin-like). |

**Disclosed Opening Balances (per newly created wallet)**:
- Funding (public) account:
  - `eval-gas` (`sGAS`): `10_000_000_000_000_000_000` (`10 sGAS`)
  - `eval-wgas` (`sWGAS`): `25_000_000_000_000_000_000` (`25 sWGAS`)
  - `eval-usd` (`sUSD`): `1_000_000_000` (`1000 sUSD`)
- Private (wallet) spendable balance:
  - `eval-wgas` (`sWGAS`): `5_000_000_000_000_000_000` (`5 sWGAS`)
  - `eval-usd` (`sUSD`): `250_000_000` (`250 sUSD`)
- Opening balances create **zero** `Operation` or `Transaction` records (FR-004, US1 AC3).

### 2.2 `SampleWallet`

| Field | Type | Validation / Invariant |
| --- | --- | --- |
| `wallet_id` | `String` (`Id`) | Monotonic unique ID: `eval-wallet-<n>` (`n >= 1`). |
| `label` | `String` (`Label`) | Trimmed user-supplied display name, `1..=64` non-control chars, must contain `\S`. |
| `funding_account_id` | `String` (`Id`) | `eval-funding-<n>` (1:1 with wallet). |
| `funding_address` | `Public` | `{ kind: "public", chainId: "9001", value: "sample-pub:9001:wallet-<n>" }`. |
| `receive_address` | `Private` | `{ kind: "private", applicability: "universal", value: "sample-addr:wallet-<n>" }`. Globally unique and immutable for the session. |
| `gas_balance` | `u128` | Non-negative public-only `sGAS` units. Never combined with token balances; never debited in this feature. |
| `funding_tokens` | `BTreeMap<AssetId, u128>` | Exact non-negative ERC-20 public funding balances (`eval-wgas`, `eval-usd`). |
| `private_tokens` | `BTreeMap<AssetId, u128>` | Exact non-negative ERC-20 private spendable balances (`eval-wgas`, `eval-usd`). All non-spendable buckets (`incoming`, `pendingDeposit`, `reserved`, `ineligible`) are `"0"` in this feature. |
| `operation_ids` | `Vec<OperationId>` | Chronological (newest-first on browse) operations initiated by this wallet. |
| `transaction_ids` | `Vec<TransactionId>` | Chronological (newest-first on list) transactions visible to this wallet (linked local txs + independent incoming transfer `receive` txs). |
| `revision` | `u64` | Starts at `1`, incremented monotonically on every balance or activity mutation affecting this wallet. |

### 2.3 `ProtocolTreasury`

| Field | Type | Validation / Invariant |
| --- | --- | --- |
| `address` | `Public` | `{ kind: "public", chainId: "9001", value: "sample-treasury:9001:protocol" }`. Not a user wallet; never returned by `list_wallets`; rejected as a transfer destination. |
| `balances` | `BTreeMap<AssetId, u128>` | Initialized to `0` per ERC-20 asset; incremented by `fee` on every completed shield and unshield; reset to `0` on `reset_sample_session`. |

### 2.4 `IssuedQuote` (Pre-Creation Review Record)

| Field | Type | Validation / Invariant |
| --- | --- | --- |
| `quote` | `contract::Quote` | Exact wire quote returned by `estimate_operation` (`quoteId: eval-quote-<n>`, `deploymentId`, `intent`, `amountMode: "fundingTotal"`, `debits`, `fees`, `net`, `expiresAt`, `resources: []`). |
| `expires_at_secs` | `u64` | Unix epoch seconds (`issued_at + 300s`). Checked against clock on `create_operation`; expired quotes are rejected with `ErrorCode::Expired`. |
| `consumed_by_key` | `Option<String>` | `None` until consumed by `create_operation`. A different idempotency key attempting to reuse a consumed quote is rejected with `ErrorCode::Conflict`. |

**Quote Arithmetic Invariants** (computed with exact `u128` integers only):
- Let `amount: u128 >= 1` (parsed from `Positive` canonical decimal string).
- For `shield` and `unshield`:
  - `q = amount / 10_000`, `r = amount % 10_000`
  - `fee = q * u128::from(fee_bps) + (r * u128::from(fee_bps)) / 10_000`
  - `net = amount - fee`
  - Invariant: `fee_bps < 10_000` implies `fee < amount`, `net >= 1`, and `amount == fee + net`.
  - `Quote.fees` = `[QuoteFee { category: Protocol, value: fee, payer: source, treatment: Included, recipient: Some(treasury_address) }]`.
- For `transfer`:
  - `fee = 0`, `net = amount`.
  - `Quote.fees` = `[]`.
- `Quote.debits` = `[SourceDebit { source, value: amount }]`.
- `Quote.net` = `Value { chainId, assetId, units: net }`.

### 2.5 `OperationRecord` & `TransactionRecord`

| Entity | Field | Rule |
| --- | --- | --- |
| `OperationRecord` | `operation` (`contract::Operation`) | Unique `operationId: eval-op-<n>`, exact `quote`, `state: OpState::Completed`, `allowedNext: []`, `authorization: { privateSpend: NotRequired, publicSign: NotRequired }`, `reserved: []`, `transactionIds: [tx_id]`, `updatedAt: Utc`, `revision: "1"`. |
| `TransactionRecord` (Shield) | `role: Deposit`, `source: Local`, `state: Confirmed` | `operationId: Some(op_id)`, `value: net`, `fee: Some(fee)`, `counterparty: Some(wallet.funding_address)`, `updatedAt: Some(now)`. |
| `TransactionRecord` (Unshield) | `role: Unshield`, `source: Local`, `state: Confirmed` | `operationId: Some(op_id)`, `value: net`, `fee: Some(fee)`, `counterparty: Some(wallet.funding_address)`, `updatedAt: Some(now)`. |
| `TransactionRecord` (Outgoing Transfer) | `role: Transfer`, `source: Local`, `state: Confirmed` | `operationId: Some(op_id)`, `value: amount`, `fee: None`, `counterparty: Some(recipient.receive_address)`, `updatedAt: Some(now)`. |
| `TransactionRecord` (Incoming Transfer) | `role: Receive`, `source: Local`, `state: Confirmed` | Owned by recipient wallet. `operationId: None`, `attributionId: Some(op_id)`, `value: amount`, `fee: None`, `counterparty: Some(sender.receive_address)`, `updatedAt: Some(now)`. |

### 2.6 `IdempotencyEntry` & `CreationOutcome`

| Entity | Key | Value / Behavior |
| --- | --- | --- |
| `IdempotencyEntry` | `(Command, idempotency_key: String)` | `{ canonical_args: serde_json::Value, success: SuccessPayload }` (only successful or definitive idempotent outcomes recorded; rejected validation failures before commit do not poison keys unless definitively recorded as `CreationOutcome::NotAccepted`). Identical replay returns recorded `success` stamped with the current `request_id`. Changed `canonical_args` returns `ErrorCode::Conflict`. |
| `CreationOutcome` | `(WalletId, ChainId, creation_key: String)` | `Found(OperationId)` or `NotAccepted`. Backs `list_operations(filters: { kind: "creationKey", key })`. |

---

## 3. Global Conservation & State-Transition Invariants

1. **Value Conservation (FR-014a, SC-002)**:
   For every ERC-20 asset $a$, after every operation (shield, unshield, or transfer):
   $$\sum_{w \in \text{wallets}} \left( w.\text{funding}[a] + w.\text{private}[a] \right) + \text{treasury}[a] = |\text{wallets}| \times \left( \text{opening\_funding}[a] + \text{opening\_private}[a] \right)$$
   And for the native gas asset `eval-gas`, every wallet's `gas_balance` remains invariant at `opening_gas`.
2. **Non-Negativity (FR-003, Edge Cases)**:
   Every balance is `u128`; every debit uses `checked_sub` after explicit sufficiency check, preventing underflow or negative balances under any single or concurrent request sequence.
3. **Single-Step Operation Lifecycle (FR-014)**:
   ```text
   estimate_operation(intent) -> IssuedQuote (no balance change, no reservation)
   create_operation(intent, confirmedQuote) -> Operation(state = completed) + Transaction(s)(state = confirmed)
   ```
   No `created`, `approvalRequired`, `approving`, `proving`, `awaitingAuthorization`, `ready`, `submitting`, `pending`, `uncertain`, `cancelling`, or `reversed` states are emitted by the minimal sample engine.
4. **Validation-Before-Mutation Atomicity (FR-008, FR-009, FR-010)**:
   All checks (wallet existence, network match, ERC-20 asset eligibility, positive canonical `u128` amount, destination format & resolution, non-self-transfer / same-balance rejection, quote binding & expiry, balance sufficiency) complete **before** any balance, treasury, revision, operation, or transaction field is mutated. Any failure leaves `WalletState` bit-for-bit unchanged.
5. **Session Reset Lifecycle (FR-015, SC-006)**:
   `reset_sample_session` replaces `WalletState` with a fresh empty state (zero wallets, zero treasury, zero quotes, zero operations/transactions, zero prior creation keys, cleared prior idempotency map) while retaining only the reset request's own idempotency entry so an immediate duplicate delivery of the same reset key succeeds cleanly.
