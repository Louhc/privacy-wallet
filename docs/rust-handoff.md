# Privacy Wallet Rust handoff

The [wire schema](../specs/001-privacy-wallet-frontend/contracts/ipc-schema.json)
defines serialized messages. The [function inventory](../specs/001-privacy-wallet-frontend/backend-functions.md)
and [message rules](../specs/001-privacy-wallet-frontend/contracts/README.md)
describe their behavior. Regenerate only the section between the markers below.
Keep dated entries in chronological order.

## Command reference

<!-- BEGIN GENERATED IPC REFERENCE -->
The 35 signatures are available in the linked function inventory. T015 will
generate the reference from the schema after the toolchain is available.
<!-- END GENERATED IPC REFERENCE -->

## 2026-12-12 — Design revision before Phase 1

- IPC 0.2.0 requires an exact version match. Update both transports and Rust
  mappings together. The previous network status shape is incompatible.
- For available chains, return common proof requirements and the public
  spender when Shield is supported. Revalidate the spender, chain, resource
  scope and versions in the service. Recheck quote terms before submission.
- A sample wallet setup takes a sample ID and wallet type. Keep live credential
  handling disabled. The desktop display limit of 18 decimals is a UI decision.
- Own write receipts, deduplication and finality in the service. Enforce
  authorization on replay. Separate activity pages from creation-key lookup.
  Keep uncertain reservations and prior approvals until reconciled.
- All 35 native service handlers remain unverified. Rust mapping and shell
  tests are Not Run. Real custody, signing, proving, deployment, durable
  recovery policy and settlement remain Out of Scope pending separate review.

The [execution record](execution-record.md) separates contract checks from
runtime evidence.
