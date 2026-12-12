# Feature Specification: Privacy Wallet Frontend

**Feature Branch**: Current checkout `master` (no feature branch created)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Build a desktop privacy wallet that works with fictitious funds today. Define
the functions a future wallet core must provide so users can follow the same journeys
when it is connected.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open and protect a wallet (Priority: P1)

As a new user, I want to explore a wallet without exposing a real recovery phrase or
mistaking a rehearsal for a real payment.

**Why this priority**: Every journey depends on selecting the right wallet and knowing
which actions and funds are real.

**Independent Test**: Start a fresh demo without a wallet service, create a sample
wallet, import a second sample, switch between them and lock the active one.

**Acceptance Scenarios**:

1. **Given** a new demo, **When** I create or import a full or view-only wallet,
   **Then** only fictitious choices are offered, the demo stays visibly labelled and
   there is no field for real credentials or recovery material.
2. **Given** two wallets with different permissions, **When** I switch wallets,
   **Then** the previous wallet's private information disappears and available actions
   reflect the selected wallet's current permissions.
3. **Given** an open form and private history, **When** a manual or automatic lock
   takes effect, **Then** sensitive information disappears, attempts to continue are
   blocked and unlocking retrieves the current state without restoring the old form.
4. **Given** a desktop session expecting a real service, **When** it is missing or
   incompatible, **Then** the problem is explained, affected actions stay unavailable
   and no demo wallet or apparent success takes its place.
5. **Given** a distinctive fictitious private value in a prepared wallet, **When**
   I trigger an error, lock the wallet and close the session, **Then** the value
   appears in none of the saved interface data, diagnostics, errors or progress notices.

### User Story 2 - Know what can be spent (Priority: P1)

As a wallet holder, I want to distinguish public holdings from available, pending
and reserved private funds before deciding what I can send.

**Why this priority**: Counting an unavailable balance twice can lead to an invalid payment.

**Independent Test**: Open a sample wallet with two assets of different precision,
pending receipts, a pending deposit and funds reserved by an operation.

**Acceptance Scenarios**:

1. **Given** 6 spendable, 2 incoming, 1 pending deposit and 1 reserved unit of the same
   asset in mutually exclusive categories, **When** I open the dashboard, **Then** I see
   10 tracked and only 6 spendable. Public holdings and network gas remain separate.
2. **Given** a partially synchronized wallet or missing proof resources, **When** I
   review readiness, **Then** I see the affected action, reason and available recovery
   action. Unavailable balances are distinguishable from zero.
3. **Given** values of different precision, **When** I inspect or enter an amount,
   **Then** its smallest unit survives display and review unchanged. Unsupported
   precision is rejected before confirmation.

### User Story 3 - Move public tokens into the wallet (Priority: P1)

As a holder of public tokens, I want to shield a specified amount and understand
each authorization before proceeding.

**Why this priority**: A token approval alone does not put funds in the private balance.

**Independent Test**: Start with a funded sample public account. Run a deposit with
sufficient allowance and repeat with insufficient allowance.

**Acceptance Scenarios**:

1. **Given** enough tokens, gas and allowance, **When** I confirm the deposit,
   **Then** no extra approval is requested and the amount stays unavailable for private
   spending until the wallet reports it spendable.
2. **Given** insufficient allowance, **When** I approve the requested amount,
   **Then** approval and deposit are separate transactions in one operation. The deposit
   waits for confirmed approval and a fresh allowance check.
3. **Given** declined, failed or uncertain approval, **When** I revisit the operation,
   **Then** I see its actual state and no deposit proceeds on assumed approval.

### User Story 4 - Send privately or withdraw publicly (Priority: P1)

As a sender, I want to review the recipient, net amount and privacy consequences
before authorizing a transfer or withdrawal.

**Why this priority**: Address type, fees and submission method affect the outcome
the user authorizes.

**Independent Test**: Use a synchronized, funded sample wallet with spending permission,
a private recipient and a public destination. Exercise both supported submission methods.

**Acceptance Scenarios**:

1. **Given** a private recipient, **When** I request a private transfer, **Then** the
   wallet checks available funds and readiness, shows the quote, and after confirmation
   identifies reserved funds and reports actual proof stages before submission.
2. **Given** a public destination, **When** I review a withdrawal, **Then** I see the
   network, destination, asset, amount, fees, net proceeds and who submits it.
   A broadcaster may see request metadata. Self-relay may link my public account.
3. **Given** a reviewed quote, **When** it expires or I change an execution detail,
   **Then** I cannot create or submit under that approval. I must review and confirm
   an updated quote.
4. **Given** a wrong address type, unavailable submission method, insufficient funds
   or missing permission, **When** I try to proceed, **Then** the reason is visible
   and no unauthorized payment or silent change of method occurs.

### User Story 5 - Recover an interrupted operation (Priority: P1)

As a sender, I want to find out what happened after a timeout without paying twice.

**Why this priority**: A lost response can hide a successful submission.

**Independent Test**: Open prepared examples of an operation awaiting proof, one with
unknown broadcast status and one whose prior confirmation was reversed.

**Acceptance Scenarios**:

1. **Given** a running proof, **When** I dismiss progress or navigate away and return,
   **Then** activity shows the latest known stage. Stopping observation leaves work running.
2. **Given** work that permits cancellation, **When** I request cancellation,
   **Then** funds remain reserved until the service confirms that work stopped before broadcast.
3. **Given** a lost submission response, **When** I reopen activity or click again,
   **Then** the wallet checks the existing outcome before retrying. Uncertainty stays
   visible, funds remain reserved and no duplicate submission is created.
4. **Given** an operation with zero, one or several transactions, **When** I open its
   details, **Then** each transaction has its own status. Replacement, disappearance
   or a chain reversal updates the history even after an earlier confirmation.

### User Story 6 - Reuse contacts and preferences (Priority: P2)

As a returning user, I want to reuse the right address and manage the wallet's
supported preferences without accidentally changing the destination or privacy mode.

**Why this priority**: These conveniences reduce repeated entry while manual entry
remains possible.

**Independent Test**: In a populated sample wallet, use the keyboard in a narrow
window to create, select, edit and delete a contact and change allowed preferences.

**Acceptance Scenarios**:

1. **Given** a contact with both address types, **When** I select it for payment,
   **Then** only an address compatible with the operation and network can be used.
   An edited or deleted contact cannot silently change an already reviewed payment.
2. **Given** a supported network and submission options, **When** I change automatic
   locking or a preferred method, **Then** I see the saved selection or an explicit
   rejection. A preference cannot enable an unavailable action.

### Edge Cases

- When network configuration is unavailable or changes, affected actions stay blocked
  until the wallet refreshes the relevant allowance and proof requirements. Users
  can check readiness before requesting their first estimate.
- A late response from another wallet or a previous unlocked session must not restore
  private data. Stale progress cannot undo a newer update, but a confirmed reversal can.
- If a quote expires during proving, stop before submission, retain the operation for
  review and obtain current instructions. Never infer that reserved funds are free.
- If the first response is lost before an operation number arrives, reconcile the original
  request before permitting another attempt. Do not infer failure from an empty history.
- If proof progress cannot be measured, show the stage without a fabricated percentage.
  If a required service becomes unavailable, explain the limitation and preserve context.
- An empty history, unavailable history and a locked wallet must be distinguishable.
  A demo reset must never suggest that fictitious funds were transferred or lost.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** The wallet MUST support an independent, visibly labelled demonstration
  with fictitious data only. It MUST neither solicit real secrets nor access real funds.
- **FR-002** A real session MUST check service compatibility and capabilities before
  enabling dependent actions. Missing or invalid responses MUST fail visibly without
  simulated success.
- **FR-003** Users MUST be able to create, import, select, lock and unlock sample full
  and view-only wallets. Current permissions MUST govern every sensitive action,
  including whether a view-only wallet can shield.
- **FR-004** The wallet MUST isolate sessions, clear sensitive views and temporary data
  on lock, and refresh on return. It MUST exclude secrets and private payloads from
  persistent interface storage, diagnostics, errors and progress notices.
- **FR-005** Users MUST be able to distinguish public accounts and private addresses,
  inspect holdings by network and asset, and distinguish gas, spending allowance by
  recipient contract, spendable funds, pending funds and reservations without overlap.
- **FR-006** All amounts MUST preserve each asset's exact precision, including large
  balances and the smallest supported unit. Invalid precision MUST block review.
- **FR-007** Users MUST see synchronization and proof readiness, failures and supported
  recovery actions. The wallet MUST block operations whose prerequisites are unmet.
- **FR-008** Users MUST be able to shield, transfer privately and withdraw publicly
  in the demo. Each flow MUST validate network, asset, amount, address type where
  applicable, available funds, fees and current permissions.
- **FR-009** Before confirmation, users MUST see the exact execution details, fees,
  net amount, expiry and applicable submission risks. The wallet MUST avoid anonymity
  guarantees and require a new estimate and consent after expiry or material changes.
- **FR-010** Shielding MUST request only the necessary approval by default and wait for
  confirmed approval and sufficient refreshed allowance before continuing.
- **FR-011** Private spending MUST reflect actual reservations, proof stages, authorization
  and submission outcomes. It MUST release funds on cancellation only after confirmed
  termination without broadcast.
- **FR-012** Repeated requests for the same action MUST have at most one effect. Uncertain
  writes MUST be reconciled before retry. A broadcast operation MUST remain tracked
  even if the user stops waiting.
- **FR-013** Users MUST be able to browse activity and inspect operations, required
  actions and associated transactions. Only the wallet service can establish completion,
  cancellation or reversal. Recovery MUST tolerate lost, late and repeated notices.
- **FR-014** Users MUST be able to manage contacts and supported network, auto-lock
  and submission preferences. Saved values MUST respect current permissions and address types.
- **FR-015** Core journeys MUST be usable by keyboard in normal and narrow desktop
  windows, with visible focus, reachable actions and distinct loading, empty, unavailable,
  disabled and error states.
- **FR-016** The wallet maintainer MUST receive a definition of every required service
  action, its inputs, outcomes, restrictions and recovery behavior. Connecting a compatible
  service MUST preserve the reviewed journeys without changing the user-facing workflow.

### Key Entities

- **Wallet and public account** — distinct private and public identities, with current
  permissions, network, lock state and an optional association.
- **Asset balance** — a quantity for a particular wallet, network and asset, classified
  by availability. An allowance authorizes a particular spender.
- **Quote** — a time-limited estimate tied to the execution details the user reviews.
- **Operation and transaction** — a user intention and its zero or more independently
  tracked on-chain actions. A reservation holds private funds for one operation.
- **Readiness** — current synchronization and availability of verified resources needed
  to prove a payment.
- **Contact and preferences** — labelled destinations and supported user choices.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** A reviewer can complete all three demo payment flows from prepared balances
  without a real wallet, credential, network connection or movement of real funds.
- **SC-002** Across both wallet types, manual lock, automatic lock and wallet switching
  expose zero prior-session private values and enable zero disallowed actions after
  the transition. The private test value in Story 1 has zero matches in saved interface
  data, diagnostics, errors and progress notices.
- **SC-003** For two assets of differing precision, every test amount including one
  smallest unit and a large balance survives review exactly. The 10-unit example yields
  exactly 6 spendable units.
- **SC-004** All five shielding cases (sufficient, insufficient, declined, failed and
  uncertain approval) follow the expected path with zero premature deposits.
- **SC-005** Before confirming either submission method, a reviewer can identify the
  recipient, net proceeds, fees and applicable privacy risk from the review alone.
  No expired or altered quote permits submission.
- **SC-006** Repeated clicks, lost acknowledgements, interrupted progress, cancellation
  and reversed confirmation produce zero duplicate payments, false completions or
  premature releases in the prepared scenarios.
- **SC-007** All six stories can be exercised with the keyboard at both agreed desktop
  window sizes, with no unreachable required action or unreadable confirmation.
- **SC-008** A maintainer can trace every required service interaction to a defined
  request and result or an explicitly conditional capability. No unsupported action
  appears successful. Real-service acceptance requires repeating the applicable journeys
  with that service and recording the results separately.

## Assumptions

- One test network and fungible tokens suffice for the desktop frontend. The network,
  assets and supported window sizes remain planning choices. The demonstration uses
  only invented examples.
- Each story can start from a prepared sample state. Demonstration data is temporary.
  Recovery after a full restart depends on the connected service retaining the operation.
- Live custody, signing, proof generation, network execution, real funds and real secret
  entry are outside this delivery. The service supplies permissions, limits, fee estimates
  and finality. No wallet label or example determines those policies.
- The [service function inventory](backend-functions.md) records the separate integration
  handoff. Security-sensitive choices require confirmation before live use. Demonstration
  results alone establish no claim about a future wallet service.
