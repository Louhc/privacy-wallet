# Feature Specification: Minimal Wallet Engine

**Feature Branch**: Current checkout `master` (no feature branch created)

**Created**: 2026-12-13

**Status**: Draft

**Input**: User description: "I want to build a minimal wallet engine so that I can try the function of the app. No cryptography. Just simple financial management."

**Terminology**: The wallet engine manages all sample wallets in a desktop session. Each sample wallet has its own addresses, balances, and activity.

## Clarifications

### Session 2026-12-14

- Q: Where should the minimal wallet engine run: in the desktop app, in the offline browser demo, or both? → A: Desktop app only. The engine is owned by the desktop app's backend and reached through the existing typed backend client; the offline browser demo is unchanged.
- Q: Should the desktop sample engine run the app's existing wallet screens and backend commands, or get its own separate, simpler screens and commands? → A: Use the existing screens and commands. The desktop backend declares an explicit sample/evaluation capability profile; quotes show zero fees (shield/unshield fees later revised by the fee clarification below), operations complete on creation, and proving, sync, signing, and approval are declared not required. The engine is the incremental foundation for the future complete engine.
- Q: When transferring to another sample wallet, how should the sender choose the recipient? → A: By a fictitious, visibly sample receive address per wallet, shown on Receive and entered on Send; addresses that match no sample wallet are rejected as unknown recipients.
- Q: Which fictitious assets should every sample wallet get, and at what precision? → A: Align with RAILGUN (the engine is a RAILGUN-like wallet engine built incrementally): one fictitious EVM-style sample network with a distinct native gas asset (18 decimals, public only, never shieldable) and fictitious ERC-20-style tokens, one wrapped-native-like (18 decimals) and one stablecoin-like (6 decimals), each with a distinct fictitious token contract identity and fixed, disclosed opening balances.
- Q: Should the sample engine simulate RAILGUN's shield/unshield protocol fee, or keep every operation fee-free for now? → A: Simulate RAILGUN's protocol fee on shield and unshield only, using an integer basis-point fee rate declared by the backend (default 25 basis points), fee = floor(amount × feeBps / 10000), deducted from the requested amount, shown as an itemized fee in the quote, and credited to a fictitious treasury; private transfers remain fee-free.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create a wallet and inspect its funds (Priority: P1)

As a user evaluating the app, I want to create a sample wallet with fictitious funds and see exactly what I own so that I can explore the app without real money or credentials.

**Why this priority**: A visible, trustworthy balance is the foundation for every other wallet journey.

**Independent Test**: Create a sample wallet, inspect its funding and wallet balances for each supported asset, switch away and back, and verify that the same balances and empty activity history remain available.

**Acceptance Scenarios**:

1. **Given** no sample wallet exists, **When** I create a named sample wallet, **Then** the wallet receives disclosed fictitious opening balances and is clearly identified as containing no real funds.
2. **Given** a sample wallet with funding and wallet balances, **When** I inspect an asset, **Then** I see separate funding and wallet totals whose values have not been combined or counted twice.
3. **Given** a newly created wallet, **When** I open its activity, **Then** I see an empty history rather than a failure or fabricated transactions.
4. **Given** two sample wallets with different balances, **When** I switch between them, **Then** each wallet shows only its own balances and activity.

---

### User Story 2 - Move funds between funding and wallet balances (Priority: P1)

As a sample wallet holder, I want to shield and unshield fictitious funds so that I can try the app's core funding journeys as simple transfers between balances.

**Why this priority**: These operations exercise the app's primary financial workflows while keeping every value fictitious and immediately understandable.

**Independent Test**: Start with known funding and wallet balances, shield part of an asset, unshield part of the resulting wallet balance, and verify both balances, the itemized protocol fee, and the activity record after each operation.

**Acceptance Scenarios**:

1. **Given** sufficient funding balance for an asset, **When** I shield a valid amount, **Then** the funding balance decreases by exactly that amount, the wallet balance increases by that amount minus the protocol fee, and one completed operation appears in activity.
2. **Given** sufficient wallet balance for an asset, **When** I unshield a valid amount, **Then** the wallet balance decreases by exactly that amount, the funding balance increases by that amount minus the protocol fee, and one completed operation appears in activity.
3. **Given** insufficient source funds, **When** I attempt either operation, **Then** I see a specific insufficient-funds message and neither balance nor successful activity changes.
4. **Given** a valid operation, **When** I review and then complete it, **Then** the review shows the requested amount, the itemized protocol fee, and the net amount to be credited, and the completed operation shows the source debit, fee, and destination credit together with debit = fee + credit.

---

### User Story 3 - Transfer funds to another sample wallet (Priority: P2)

As a sample wallet holder, I want to send an asset to another sample wallet so that I can try the complete sender and recipient experience without real addresses, signing, or a blockchain.

**Why this priority**: A balanced transfer demonstrates the wallet engine's ability to coordinate two accounts and provide useful history to both parties.

**Independent Test**: Create two sample wallets, copy the recipient's sample receive address, fund the sender, transfer an asset to that address, and verify the sender debit, recipient credit, and corresponding activity in both wallets.

**Acceptance Scenarios**:

1. **Given** a sender with sufficient wallet balance and another sample wallet's receive address, **When** I transfer a valid amount of the same asset to that address, **Then** the sender is debited and recipient is credited by exactly that amount, once, with no fee.
2. **Given** a completed transfer, **When** either party views activity, **Then** that party sees the operation direction, asset, amount, other party, completion state, and recorded time.
3. **Given** a malformed address, an address that matches no sample wallet, an asset mismatch, or insufficient sender funds, **When** I attempt a transfer, **Then** the operation is rejected with a specific reason and neither wallet changes.
4. **Given** the same submission is repeated, **When** the original operation has already completed, **Then** the original result is returned without another debit, credit, or activity record.

### Edge Cases

- Zero, negative, blank, malformed, or more precise than the asset permits amounts are rejected before any balance changes.
- Transferring the entire available balance leaves exactly zero; an amount exceeding it by the smallest supported unit is rejected.
- An operation whose source and destination are the same balance is rejected as having no valid financial effect.
- Attempting to shield, unshield, or privately transfer the native gas asset is rejected as an unsupported asset for that operation, with no balance change.
- Two spending operations competing for the same funds cannot both succeed unless their combined amount is available, and no balance can become negative.
- Resetting or restarting the sample session removes prior wallets, balances, submissions, and activity rather than presenting them as real losses.
- Very large valid amounts and the smallest supported unit retain their exact value throughout review, completion, balance display, and history.
- Shield or unshield amounts small enough that floor(amount × feeBps / 10000) is zero for the backend-declared rate (or when the declared rate is 0 basis points) complete with a zero fee and credit the full amount; for any accepted operation, the credited net amount is always at least one smallest unit.
- Shield and unshield require the source balance to cover the full requested amount (the fee is taken from it, not added on top).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide a clearly labelled sample environment containing fictitious funds only, and MUST NOT request real credentials, recovery material, signatures, or payment authorization.
- **FR-002**: Users MUST be able to create and select multiple named sample wallets, each with its own funding account, wallet balances, and activity.
- **FR-003**: Each balance MUST be scoped to one owning account and one asset, preserve the asset's exact supported precision, and never become negative.
- **FR-004**: New sample wallets MUST receive disclosed fictitious opening balances sufficient to exercise shielding and transfers; opening balances MUST NOT create fabricated activity entries.
- **FR-004a**: The sample environment MUST present exactly one fictitious EVM-style sample network, aligned with RAILGUN's asset model, containing: a distinct native gas asset with 18 decimals that is held only in the funding (public) balance and cannot be shielded, transferred privately, or used as a token; and two fictitious ERC-20-style tokens, one wrapped-native-like with 18 decimals and one stablecoin-like with 6 decimals, each with a distinct fictitious token contract identity. Only the two tokens may be shielded, unshielded, or transferred. Names, symbols, and contract identities MUST be visibly fictitious and MUST NOT match real deployed tokens.
- **FR-005**: Users MUST be able to shield a valid amount by moving it from the selected wallet's funding balance to its wallet balance for the same asset.
- **FR-006**: Users MUST be able to unshield a valid amount by moving it from the selected wallet's wallet balance to its funding balance for the same asset.
- **FR-007**: Users MUST be able to transfer a valid amount from one sample wallet's wallet balance to another sample wallet's wallet balance for the same asset, identifying the recipient by that wallet's sample receive address.
- **FR-007a**: Each sample wallet MUST have one unique, stable, fictitious receive address in a visibly sample format that cannot be mistaken for a real address; it MUST be shown on the existing Receive journey and accepted on the existing Send journey. Addresses that are malformed or match no sample wallet MUST be rejected as unknown recipients.
- **FR-008**: Every successful operation MUST update its source and destination atomically so that an observer can never see only one side applied.
- **FR-009**: The system MUST reject unknown wallets, unknown assets, invalid amounts, same-balance operations, asset mismatches, and insufficient funds with a specific user-readable reason.
- **FR-010**: A rejected operation MUST leave all balances and successful activity unchanged.
- **FR-011**: Each successful operation MUST have a unique reference and record its kind, asset, exact requested amount, fee, net credited amount, source, destination, completion state, and recorded time.
- **FR-012**: Users MUST be able to inspect activity for the selected wallet, including shield, unshield, incoming transfer, and outgoing transfer operations, with direction and the other party where applicable.
- **FR-013**: Repeating the same completed submission MUST return its original result with at most one financial effect; reusing that submission for different details MUST be rejected.
- **FR-014**: All valid operations MUST complete immediately when created, without pending, reserved, proving, broadcasting, confirmation, or reversal states. Any review step offered before creation MUST show the requested amount, each itemized fee, and the net amount to be credited, and the completed operation MUST match that review exactly.
- **FR-014a**: Shield and unshield MUST apply a simulated RAILGUN-style protocol fee using an integer basis-point rate (`feeBps`) declared by the backend (default 25 basis points), computed with exact integer arithmetic in the asset's smallest units as fee = floor(amount × feeBps / 10000). The interface MUST NOT hardcode the fee rate and MUST display the itemized fee reported by the backend. The fee MUST be deducted from the requested amount (source debited by the amount; destination credited by amount − fee) and credited to a single fictitious protocol treasury that is not a user wallet. Private transfers between sample wallets MUST charge no fee. No gas, broadcaster, or other fees apply. For every operation, debit = credit + fee, so total fictitious value across all balances and the treasury is conserved.
- **FR-015**: Sample state MUST remain consistent across navigation and wallet switching for the lifetime of the session, and users MUST be able to reset the session to remove all sample state.
- **FR-016**: The system MUST NOT perform or claim cryptography, privacy protection, custody, signing, proving, blockchain access, real settlement, or movement of real funds.
- **FR-017**: The sample wallet engine MUST run in the desktop app's backend, which MUST be the sole authority for sample wallets, balances, validation, and activity; the desktop interface MUST reach it only through the existing typed backend client and MUST NOT compute or hold authoritative balances itself. The offline browser demo is unchanged by this feature, and the desktop app MUST NOT fall back to the browser demo if the engine is unavailable.
- **FR-018**: The sample engine MUST serve the app's existing wallet journeys (wallet creation and selection, balances, shield, unshield, transfer, and activity) through the existing versioned backend contract rather than separate sample-only screens. In these journeys the funding balance is presented as the wallet's public account balance and the wallet balance as its private spendable balance.
- **FR-019**: The desktop backend MUST explicitly declare a sample/evaluation capability profile that identifies all funds as fictitious, marks proving, synchronization, signing, token approval, and recovery-phrase steps as not required or unavailable, and leaves every undeclared capability unavailable. The interface MUST gate actions on these declared capabilities, never on the wallet type alone.
- **FR-020**: The engine MUST be structured as the foundation of the future complete wallet engine, so that later features can add real custody, cryptography, proving, and chain access step by step behind the same contract without replacing the user journeys delivered here.

### Key Entities

- **Sample Wallet**: A named, user-selectable container for fictitious financial state, with one funding account, wallet balances, activity, and one unique fictitious sample receive address.
- **Asset**: A supported unit of fictitious value with a display identity and a defined smallest supported unit: either the sample network's native gas asset (public only) or a fictitious ERC-20-style token with a distinct contract identity.
- **Balance**: An exact non-negative quantity of one asset owned by either a sample wallet or its funding account.
- **Operation**: A completed shield, unshield, or transfer with a unique reference, exact requested amount, fee (zero for transfers), net credited amount, source, destination, and recorded time.
- **Protocol Treasury**: A single fictitious, non-user account that receives simulated shield and unshield fees.
- **Submission**: A user's request to perform an operation; repeating the same submission refers to the same operation rather than creating another financial effect.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time evaluator can create a sample wallet and complete shield, unshield, and two-wallet transfer journeys within 5 minutes without a credential, network connection, or real funds.
- **SC-002**: In 100% of valid acceptance operations, the source decreases by the exact requested amount, the destination increases by the requested amount minus the expected fee (floor(amount × feeBps / 10000) using the backend-declared rate, default 25 basis points, for shield and unshield; zero for transfers), the treasury increases by that fee, and exactly one operation reference is created.
- **SC-003**: In 100% of invalid acceptance operations, all balances and successful activity remain unchanged and the user receives a reason specific to the failure.
- **SC-004**: Every precision test, including the smallest supported unit, a largest-valid balance, an overdraft by one smallest unit, and fee boundaries (amounts where the floored fee changes from 0 to 1 smallest unit), produces the exact expected acceptance, rejection, fee, and net amount using integer arithmetic only.
- **SC-005**: Repeating one completed submission 10 times produces one operation and one set of balance changes, with the same result returned on every repetition.
- **SC-006**: After wallet switching and navigation, 100% of balances and activity match the selected wallet; after reset, 100% of prior sample state is absent.

## Assumptions

- This is a single-user evaluation feature for trying the existing desktop app journeys with invented data; it is not a financial product connected to real money. The offline browser demo keeps its existing simulated behavior and is not part of this feature's acceptance.
- The existing contract currently accepts sample wallets only in demo mode and requires the desktop app to reject simulated authority. This feature depends on a versioned contract change that permits sample wallets in the desktop app only under the explicitly declared sample/evaluation profile; that change must be recorded in the active contract and service inventory before implementation.
- "Funding," "wallet," "shield," and "unshield" are familiar financial labels for sample balances and movements. They carry no privacy or blockchain meaning in this feature.
- Each sample wallet has one funding account. Transfers are supported only between existing sample wallets, addressed by their sample receive addresses, and only within one asset; real or external recipients and currency conversion are excluded.
- The supported network, assets, and opening balances are fixed fictitious values disclosed when a wallet is created, modelled on RAILGUN (ERC-20 tokens are shieldable; the native gas asset is not). Users do not need to supply real account details.
- The engine is RAILGUN-like and will be extended step by step toward a complete RAILGUN wallet engine; this feature deliberately simulates only the financial bookkeeping layer.
- Apart from the simulated shield/unshield protocol fee, operations have no fees, exchange rates, interest, taxes, budgets, scheduled payments, pending states, or recovery workflows. The backend declares the shield/unshield fee rate (defaulting to 25 basis points, mirroring RAILGUN's documented default), so the rate can be changed without altering the specification or frontend.
- State lasts for the current app session and survives navigation and wallet switching. A full restart starts a clean sample session, and an explicit reset provides the same clean starting point on demand.
- Authentication, authorization for real funds, encrypted persistence, secret handling, and production financial controls are outside this feature.
