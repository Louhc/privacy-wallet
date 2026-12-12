# Privacy Wallet data model

[Contract](contracts/ipc-schema.json) · [Message semantics](contracts/README.md) · [User scenarios](spec.md)

This document defines relationships and invariants. Field names and serialized
shapes come from the schema. The simulated service owns its records in memory.
The UI keeps only the current session's view. Native ownership belongs to Rust Core.

## Identity, scope and visibility

| Record | Identity and relationships | Required behavior |
| --- | --- | --- |
| Network and asset | `chainId`, then `assetId` within that chain | Use metadata for symbol and decimals. Never merge equal symbols across chains. Reject unsupported precision before computing powers of ten. |
| Wallet | Opaque `walletId`, type, lock state, revision, allowed actions, private addresses, optional account link | A locked response contains only identity, lock tag and revision. Only sample choices are accepted for onboarding. A type label grants nothing. |
| Session | UI-only generation plus selected wallet and chain | Invalidate on switch, lock, disconnect or resume before accepting private reads. Reject older generations even after switching back to the same wallet. |
| Public account | Associated `accountId` and public address under a wallet/network scope | Explicit absence disables dependent actions. Verify association, signer availability and chain again on every applicable write. |
| Contact | Wallet and `contactId`, label, revision and one or more tagged destinations | Require a nonblank label. Reject duplicate destinations within a record. Match chain and address kind. Copy a destination into the intent, never resolve it again through a mutable contact. |
| Settings | Wallet, revision, supported network, auto-lock interval and optional submission preference | Validate against available choices. Clear an omitted preference on full replacement. Rebind on network change and invalidate old drafts. Preserve the last confirmed value on rejection. |

Each wallet has its own contacts and settings for the demo lifetime. The service
enforces auto-lock with its own clock. The demo clock can be advanced in tests.
On a manual lock request, hide private views immediately, including progress, drafts,
quotes, errors and cached queries. An ambiguous reply leaves them hidden pending
a fresh lock read. On a backend lock notification, mask first and read again.
After unlocking, reload permissions and records without restoring old forms. Dispose
subscriptions and invalidate in-flight reads. Clearing references cannot guarantee
physical erasure of JavaScript memory.

## Holdings and readiness

| Record | Fields and invariants |
| --- | --- |
| Public balances | Key by scope, account and asset. Keep gas separate. Key allowance additionally by public spender. A changed account, chain, asset or spender invalidates prior allowance checks. |
| Private balances | One row per scoped asset at a revision. `spendable`, `incoming`, `pendingDeposit` and `reserved` are mutually exclusive. The service must normalize overlaps before reporting. Unknown data stays unavailable. |
| Reservation | Each entry belongs to one operation and asset. The service atomically removes eligible value from spendable funds when reserving it. Its operation breakdown explains the balance bucket and must never be added to that bucket again. |
| Sync | Scope, origin, current and target heights, stage, update time and retry permission. Only a ready service state satisfies a sync prerequisite. Progress ratios alone cannot do so. |
| Proof resource | Scope, resource ID and version, stage, retry permission. Only verified required versions count. Fetch when supported and requested. After interruption read status again. |

Example for a six-decimal token, expressed here in display units. Six spendable,
two incoming, one pending deposit and one reserved sum to ten tracked. A transfer
of seven must fail even if the associated public account has ample funds.
Reject zero payment amounts, signs, exponential notation and excess fractional
digits. Parse whole and fractional digits as integers using the declared precision,
then serialize canonical unsigned base units. Never convert balances via floating point.
A fee in a different asset is reviewed separately. Use the quoted net value.

## Review and execution records

- **Intent** binds kind, wallet, network, asset, amount and destination. Shield binds
  the linked public account, spender and private destination. Transfer requires a
  private destination and Unshield a public one. Both specify a submission method.
- **Quote** binds a quote ID, full intent, UTC expiry, itemized fees with asset units,
  net proceeds, required resources and any approval terms. The service checks its
  own stored terms at creation and before submission. A quote alone has no effect.
- **Operation** identifies one accepted intention. Its snapshot contains the quote,
  revision, state, allowed next actions, authorization, reservations, optional progress,
  update time and zero or more transaction IDs. Each ID belongs to this operation.
- **Transaction** identifies a distinct approval, deposit, transfer or withdrawal.
  Hash and confirmation count may be absent. A replacement links to its successor.
  Preserve the original record even after replacement or reversal.
- **Write receipt** is a service record binding one scoped idempotency key to one
  command, normalized request and outcome. Its lifetime and lookup are defined in
  the [recovery contract](contracts/README.md#reconciliation).

## State transitions

The following paths describe the simulated scenarios. Each transition requires
a newer authoritative snapshot. The UI may request only actions allowed by both
current capabilities and the snapshot. A progress message never changes balances.

| Situation | Service transition and guard |
| --- | --- |
| Confirm | Valid consent creates one `created` operation with no transactions. Permissions, balances, fees, destination, quote and readiness must still match. |
| Shield | If allowance suffices, skip approval. Otherwise enter `approvalRequired`, then `approving` after explicit consent to the required amount. Await confirmed approval and a fresh sufficient allowance. Decline, failure or uncertainty blocks deposit. |
| Private spend | Reserve eligible funds atomically before accepting `proving`. Reject a competing spend if the remainder cannot cover it. Verify current sync and resource versions. |
| Authorization | When required, `awaitingAuthorization` precedes `ready`. A declined authorization never enables submission. Preserve the reviewed intent and require a new review after any change. |
| Submission | From `ready`, check binding, authorization, current permissions, prerequisites and expiry again. Move through `submitting` to `pending`, or `uncertain` if acceptance cannot be established. Preserve reservations while unresolved. |
| Completion | Only the service marks `completed` and updates balance categories. Deposit inclusion alone cannot make a private balance spendable. A definitive failure may enter `failed` with an explicit reservation outcome. |
| Expiry | Before creation discard approval of the quote. After creation block further execution and show `reviewRequired` for known unbroadcast work. Follow the cancellation and replacement rules before creating another operation. |
| Cancellation | Only if offered, request `cancelling`. Mark `cancelled` and release only when stopped without broadcasting the payment. A separate approval already sent remains tracked. A missing reply or progress channel proves nothing. |
| Reversal | A newer authoritative `reversed` snapshot supersedes even `completed`. Refresh all related transactions, allowances and balances. Re-entry to pending or a new confirmed outcome requires another authoritative update. |

Transaction state is independent. A pending transaction may become included,
confirmed, failed, dropped, replaced or unknown. A later reversal can supersede
prior confirmation. An approval and a deposit have separate histories. Never
infer settlement from a transaction count, hash, inclusion or local timer.

## Ordering and interruption

Compare revisions numerically within one record and generation. Discard older
snapshots, ignore duplicates and refetch on conflicting equal revisions. For
unversioned reads use a per-query generation to reject superseded replies. Order
progress only within its current channel, resetting on a new subscription. Use
a stage label when percent is absent. On sleep, loss of focus that suspends the
session, window close or navigation, detach observation without cancelling work.
On return, check compatibility, lock and scope before refreshing operations, holdings,
sync and resources. Closing the demo destroys the in-memory service and its examples.
A desktop restart cannot claim recovery without a compatible durable service.
