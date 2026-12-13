# Feature Specification: Privacy Wallet Frontend

**Feature Branch**: Current checkout `master` (no feature branch created)

**Created**: 2026-12-12

**Status**: Draft · Revised 2026-12-13 for RAILGUN compatibility

**Input**: Deliver an offline demo and a production desktop interface that can become
a RAILGUN wallet by connecting a compatible wallet service alone. After frontend
acceptance, the exact same production files must support every journey below.

**Delivery boundary** — The original Shield work through T080 keeps its existing
scope. The additional scenarios below take effect in the subsequent compatibility
work and are mandatory before final acceptance. Use invented service responses
throughout this feature. Real custody, proving and settlement require separate approval.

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
6. **Given** a compatible desktop service, **When** I create a full wallet, restore a
   full or view-only wallet, unlock it or select a public funding account, **Then**
   the service handles protected interactions. I can finish, decline or recover
   from an interruption without entering secrets in the wallet page.
7. **Given** a view-only wallet and an available public signer, **When** I review my
   options, **Then** I can receive and inspect funds but cannot spend private funds.
   Shield is available only with separate public funding authority and permission.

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
4. **Given** a synchronized wallet with proof resources ready, **When** funds are
   blocked, awaiting checks or missing a required Private Proof of Innocence (PPOI),
   **Then** I can see the affected amount, reason and available remedy. Only eligible
   unreserved funds count toward a payment.
5. **Given** an unlocked wallet with viewing permission, **When** I receive funds,
   **Then** I can identify and explicitly copy the complete private receive address,
   understand which networks accept it and see incoming funds after a scan even if
   I never created a local payment. Locking clears the receive view.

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
4. **Given** A funds a Shield to B's private address, **When** the deposit is
   submitted, **Then** A sees an outgoing operation and no increase to A's private
   holdings. B learns of the receipt through B's own wallet. A self-deposit is counted
   once even if a scan arrives before the operation update.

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
5. **Given** a broadcaster accepts a different fee token, **When** I choose that
   token, **Then** I can review the submitting party, fee recipient, debits by asset
   and funding source, and net receipt. Too little fee token blocks the payment.
6. **Given** my only eligible input is worth 10 and I send 3 without fees, **When**
   the input is reserved, **Then** all 10 are unavailable. The expected 7 in change
   cannot fund another payment until the service reports it eligible.
7. **Given** a reviewed private payment, **When** I decline spending authorization,
   **Then** no spending proof or submission proceeds. If I approve, any later
   authorization for public submission is explained as a separate action.
8. **Given** a private transfer, **When** I review it, **Then** I know whether the
   recipient will see my private address. If the service permits a choice, I can
   change it before consent. An undisclosed change blocks submission.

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
5. **Given** a restarted interface with no saved request key, **When** I authenticate
   again, **Then** the service restores outstanding work and any unresolved holds,
   including requests without a known operation number. A new payment cannot bypass
   those holds. A reversed receipt updates both activity and balances.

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
3. **Given** an all-network private address and a network-restricted one, **When**
   I change network, **Then** I can use only valid destinations for that network.
   A familiar address prefix alone never makes a destination valid.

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
  in the demo and with a compatible desktop service. Each flow MUST validate network,
  asset, amount, address type where applicable, available funds, fees and permissions.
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
- **FR-016** The maintainer MUST receive a versioned definition of every required service
  action, input, outcome, restriction and recovery path. The accepted production interface
  MUST work unchanged when a conforming RAILGUN service replaces the test service.
- **FR-017** The desktop wallet MUST support service-managed onboarding, restore,
  unlock, public account selection and approval without exposing secrets or offering
  sample actions. A public signer alone MUST never enable private spending.
- **FR-018** The wallet MUST support receiving to a RAILGUN private address and
  distinguish public, network-specific private and universal private destinations.
  The service MUST validate ownership where required, encoding, network applicability
  and token identity before acceptance, including addresses from contacts.
- **FR-019** The wallet MUST distinguish scan progress, proving resources and
  eligibility. Show pending and blocked deposits, submitted proofs, missing internal
  and external proofs, and unavailable checks separately where applicable. Show
  only service-supported remedies. Exclude spent funds and avoid overlapping totals.
- **FR-020** Shield MUST distinguish the payer from the private recipient. Only a
  wallet that owns the destination may count the deposit. A payer MUST NOT learn
  another wallet's balance or private eligibility from operation status. If a
  protected preparation is needed before estimating, the wallet MUST identify its
  purpose and allow refusal without approving a payment.
- **FR-021** Review MUST show the requested amount, recipient net, total debits by
  asset and payer, protocol deductions, approval and network gas, and any broadcaster
  fee, token and recipient. Offer supported fee tokens. Distinguish estimates and
  authorized maximums. For private transfers show whether the sender's address
  will be disclosed to the recipient. A changed disclosure, payer, deployment,
  method, fee term or destination MUST invalidate consent. No amount may be
  charged or deducted twice.
- **FR-022** The service MUST reserve complete eligible inputs, including fee inputs,
  atomically. Show held value separately from actual debits and expected change.
  Spending authorization MUST precede private proof generation. Distinguish it from
  token approval, public signing and submission. Offer only currently permitted steps.
- **FR-023** Activity MUST include scanned receipts without a local operation,
  outgoing payments, fees, change and reversals without counting change as income.
  After restart, the interface MUST recover unresolved work through authenticated
  service reads without saving payment requests locally.
- **FR-024** The service MUST supply supported deployments, assets, address scope,
  permissions, methods, limits, fees, readiness and finality. Changes MUST refresh
  affected views and invalidate stale actions. Missing or incompatible information
  MUST disable dependent actions with a safe explanation.

### Key Entities

- **Wallet and public account** — distinct private and public identities, with current
  permissions, network, lock state and an optional association.
- **Asset balance** — a quantity for a particular wallet, network and asset, classified
  by availability. An allowance authorizes a particular spender.
- **Quote** — a time-limited estimate tied to the execution details the user reviews.
- **Operation and transaction** — a user intention and its zero or more independently
  tracked on-chain actions. A reservation holds whole inputs for one operation.
  Scanned incoming transactions can exist without a local operation.
- **Readiness** — synchronization, eligibility and availability of verified resources
  needed to prove a payment.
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
- **SC-009** Run the same production interface against two independently specified
  service configurations with different networks, assets, permissions and fee options.
  Across the two, exercise all six stories, all three payment kinds and both private
  submission methods. Require identical production files, no frontend edits, rebuild,
  regeneration, configuration change, test switch or demo fallback between runs.
- **SC-010** Complete desktop setup, restore, account selection, lock, unlock and
  receive scenarios. Reject malformed and wrong-network destinations, allow a valid
  universal private address and reject every attempted view-only private spend.
  Zero secret inputs or sample actions appear in the production interface.
- **SC-011** Exercise each eligibility reason in FR-019, self and third-party Shield
  and the single-input case in Story 4. Require zero misattributed deposits, duplicate
  credits, conflicting input reservations or premature spending of change.
- **SC-012** Verify exact review and debit totals with same-token and different-token
  fees, insufficient fee funds, changed broadcaster, changed sender visibility
  and expired terms. Require zero
  private proofs before spending authorization and zero unapproved submissions.
- **SC-013** After discarding all interface state, restore an uncertain request
  without its original key, a scanned receipt and a subsequent reversal. Require
  zero duplicate effects, fabricated local operations or stale spendable balances.

## Assumptions

- The supported RAILGUN scope is an EVM wallet for ERC-20 Shield, private transfer,
  receive and Unshield, one payment asset and one recipient per intent, plus fees.
  One network is active at a time. The demo may use one invented network. Production
  acceptance varies the network through service responses. NFTs, swaps, arbitrary
  contract calls and user-authored batches are separate product extensions.
- Each story can start from a prepared sample state. Demonstration data is temporary.
  Recovery after a full restart depends on the connected service retaining the operation.
- Live custody, signing, proof generation, network execution, real funds and real secret
  entry are outside this delivery. The service supplies permissions, limits, fee estimates
  and finality. No wallet label or example determines those policies.
- The [service function inventory](backend-functions.md) records the separate integration
  handoff. Security-sensitive choices require confirmation before live use. Demonstration
  results alone establish no claim about a future wallet service.
