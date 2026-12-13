import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { evaluateCapabilityGates } from '../../src/app/bootstrap'
import {
  CONTRACT_VERSION,
  type Asset,
  type Capabilities,
  type Network,
  type Operation,
  type PrivateBalances,
  type Quote,
  type Transaction,
} from '../../src/backend/client'
import { PaymentReview } from '../../src/features/payments/PaymentReview'
import { OperationStatus } from '../../src/features/payments/OperationStatus'
import {
  ExecutionControls,
  type ExecutionControlsProps,
} from '../../src/features/payments/ExecutionControls'

const network: Network = { chainId: '1001', label: 'Sample Network' }
const assets: readonly Asset[] = [
  {
    chainId: '1001',
    assetId: 'asset-susd',
    contract: { kind: 'public', chainId: '1001', value: 'sample-contract-susd' },
    symbol: 'SUSD',
    decimals: '6',
  },
  {
    chainId: '1001',
    assetId: 'asset-sgas',
    contract: { kind: 'public', chainId: '1001', value: 'sample-contract-sgas' },
    symbol: 'SGAS',
    decimals: '18',
  },
]

const quote: Quote = {
  quoteId: 'quote-review-1',
  deploymentId: 'sample-deployment-1001',
  amountMode: 'fundingTotal',
  intent: {
    kind: 'shield',
    scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    assetId: 'asset-susd',
    units: '1500000',
    accountId: 'sample-account-a',
    destination: { kind: 'private', applicability: 'restricted', chainId: '1001', value: 'sample-private-recipient' },
    spender: { kind: 'public', chainId: '1001', value: 'sample-spender' },
  },
  expiresAt: '2026-12-13T01:00:00Z',
  fees: [
    {
      category: 'gas',
      value: { chainId: '1001', assetId: 'asset-sgas', units: '1000000000000000000' },
      payer: { kind: 'publicAccount', accountId: 'sample-account-a' },
      treatment: 'additional',
    },
    {
      category: 'protocol',
      value: { chainId: '1001', assetId: 'asset-susd', units: '5000' },
      payer: { kind: 'privateBalance' },
      treatment: 'included',
    },
  ],
  debits: [{
    source: { kind: 'publicAccount', accountId: 'sample-account-a' },
    value: { chainId: '1001', assetId: 'asset-susd', units: '1500000' },
  }],
  net: { chainId: '1001', assetId: 'asset-susd', units: '1400000' },
  approval: {
    accountId: 'sample-account-a',
    spender: { kind: 'public', chainId: '1001', value: 'sample-spender' },
    assetId: 'asset-susd',
    units: '1500000',
  },
  resources: [],
}

function makeOperation(overrides: Partial<Operation> = {}): Operation {
  return {
    operationId: 'operation-review-1',
    quote,
    state: 'pending',
    allowedNext: ['refresh'],
    authorization: { privateSpend: 'granted', publicSign: 'granted' },
    reserved: [],
    transactionIds: ['tx-approval', 'tx-deposit'],
    progress: { stage: 'waiting', sequence: '4', percent: 40 },
    updatedAt: '2026-12-13T00:30:00Z',
    revision: '3',
    ...overrides,
  }
}

const privateBalances: PrivateBalances = {
  scope: { walletId: 'sample-wallet-a', chainId: '1001' },
  eligibilityStatus: 'ready',
  assets: [{
    assetId: 'asset-susd',
    spendable: '6000000',
    incoming: '0',
    pendingDeposit: '1000000',
    reserved: '0',
    ineligible: '0',
    eligibility: [],
  }],
  revision: '8',
}

const transactions: readonly Transaction[] = [
  {
    transactionId: 'tx-approval',
    operationId: 'operation-review-1',
    scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    role: 'approval',
    source: 'local',
    value: { chainId: '1001', assetId: 'asset-susd', units: '1500000' },
    state: 'confirmed',
    revision: '2',
  },
  {
    transactionId: 'tx-deposit',
    operationId: 'operation-review-1',
    scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    role: 'deposit',
    source: 'local',
    value: { chainId: '1001', assetId: 'asset-susd', units: '1400000' },
    state: 'pending',
    revision: '1',
  },
]

const capabilities: Capabilities = {
  contractVersion: CONTRACT_VERSION,
  profile: 'railgun',
  networks: ['1001'],
  actions: ['view', 'shield', 'transfer', 'unshield', 'authorize', 'submit'],
  methods: ['broadcaster', 'selfRelay'],
  interactions: 'simulated',
  publicSigning: 'simulated',
  privateSpending: 'simulated',
  userPreparation: false,
  shieldPreparation: false,
  createSample: true,
  importSample: true,
  createProtected: false,
  restoreProtected: false,
}

const gates = evaluateCapabilityGates(capabilities, { allowSampleInteractions: true })
const nowMs = () => Date.parse('2026-12-13T00:45:00Z')

describe('shared payment review, status, and execution controls (T069/T070/T074)', () => {
  it('reviews exact values, separate fee assets, approval terms, risk slot, and material-change consent', async () => {
    const user = userEvent.setup()
    const onConsentChange = vi.fn()
    render(
      <PaymentReview
        quote={quote}
        network={network}
        assets={assets}
        consentAccepted={false}
        onConsentChange={onConsentChange}
        materialChange="The quoted fee changed."
      >
        <p>Broadcaster can observe fictitious request metadata.</p>
      </PaymentReview>,
    )

    const review = screen.getByRole('region', { name: 'Payment review' })
    expect(within(review).getByTestId('payment-network')).toHaveTextContent('Sample Network')
    expect(within(review).getByTestId('payment-network')).toHaveTextContent('1001')
    expect(within(review).getByTestId('payment-amount')).toHaveTextContent('1.5 SUSD')
    expect(within(review).getByTestId('payment-amount')).toHaveTextContent('1500000 base units')
    expect(within(review).getByTestId('payment-destination')).toHaveTextContent('Private destination')
    expect(within(review).getByTestId('payment-destination')).toHaveTextContent('sample-private-recipient')
    expect(within(review).getByTestId('payment-fee-0')).toHaveTextContent('1 SGAS')
    expect(within(review).getByTestId('payment-fee-1')).toHaveTextContent('0.005 SUSD')
    expect(within(review).getByTestId('payment-net')).toHaveTextContent('1.4 SUSD')
    expect(within(review).getByTestId('payment-expiry')).toHaveTextContent('2026-12-13T01:00:00Z')
    expect(within(review).getByTestId('payment-approval')).toHaveTextContent('1.5 SUSD')
    expect(within(review).getByTestId('payment-approval')).toHaveTextContent('sample-spender')
    expect(within(review).getByText('Broadcaster can observe fictitious request metadata.')).toBeInTheDocument()
    expect(within(review).getByRole('alert')).toHaveTextContent('Previous consent is invalid')

    await user.click(within(review).getByLabelText('I consent to this exact quote'))
    expect(onConsentChange).toHaveBeenCalledWith(true)
  })

  it('shows service stages, optional measured percent, deposit availability, and independent transaction counts', () => {
    const { rerender } = render(
      <OperationStatus
        operation={makeOperation()}
        privateBalances={privateBalances}
        assets={assets}
        transactions={transactions}
      />,
    )

    const status = screen.getByRole('region', { name: 'Operation status' })
    expect(within(status).getByTestId('operation-state')).toHaveTextContent('pending')
    expect(within(status).getByTestId('operation-progress')).toHaveTextContent('waiting')
    expect(within(status).getByTestId('operation-progress')).toHaveTextContent('40%')
    expect(within(status).getByTestId('pending-deposit-availability')).toHaveTextContent('1 SUSD')
    expect(within(status).getByTestId('pending-deposit-availability')).toHaveTextContent('6 SUSD')
    expect(within(status).getByTestId('approval-transaction-count')).toHaveTextContent('1')
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('1')
    expect(within(status).getByText(/Transaction counts never establish operation state/)).toBeInTheDocument()

    rerender(
      <OperationStatus
        operation={makeOperation({
          state: 'proving',
          transactionIds: [],
          progress: { stage: 'proving', sequence: '5' },
        })}
        privateBalances={privateBalances}
        assets={assets}
        transactions={[]}
      />,
    )
    expect(within(status).getByTestId('operation-state')).toHaveTextContent('proving')
    expect(within(status).getByTestId('operation-progress')).toHaveTextContent('proving')
    expect(within(status).getByTestId('operation-progress')).not.toHaveTextContent('%')
    expect(within(status).getByTestId('transaction-total-count')).toHaveTextContent('0')
  })

  it('requires explicit sample authorization and disables both controls while an action is pending', async () => {
    const user = userEvent.setup()
    let finishAuthorization: (() => void) | undefined
    const onAuthorize = vi.fn(() => new Promise<void>(resolve => {
      finishAuthorization = resolve
    }))
    const onSubmit = vi.fn()
    render(
      <ExecutionControls
        operation={makeOperation({
          state: 'awaitingAuthorization',
          allowedNext: ['authorize', 'cancel'],
          authorization: { privateSpend: 'pending', publicSign: 'pending' },
        })}
        quote={quote}
        permissions={new Set(['view', 'shield', 'authorize', 'submit'])}
        gates={gates}
        locked={false}
        ready
        nowMs={nowMs}
        onAuthorize={onAuthorize}
        onSubmit={onSubmit}
      />,
    )

    const authorize = screen.getByRole('button', { name: 'Authorize with sample interaction' })
    const submit = screen.getByRole('button', { name: 'Submit operation' })
    expect(authorize).toBeEnabled()
    expect(submit).toBeDisabled()

    await user.click(authorize)
    expect(onAuthorize).toHaveBeenCalledTimes(1)
    expect(authorize).toBeDisabled()
    expect(submit).toBeDisabled()
    finishAuthorization?.()
    expect(await screen.findByRole('button', { name: 'Authorize with sample interaction' })).toBeEnabled()
  })

  it('honors lock, permissions, capabilities, readiness, conflicting writes, allowedNext, and exact current quote state', () => {
    const baseProps: ExecutionControlsProps = {
      operation: makeOperation({
        state: 'ready',
        allowedNext: ['submit'],
        authorization: { privateSpend: 'granted', publicSign: 'granted' },
      }),
      quote,
      permissions: new Set(['view', 'shield', 'authorize', 'submit']),
      gates,
      locked: false,
      ready: true,
      blocked: false,
      nowMs,
      onAuthorize: vi.fn(),
      onSubmit: vi.fn(),
    }
    const view = (overrides: Partial<ExecutionControlsProps> = {}) => (
      <ExecutionControls {...baseProps} {...overrides} />
    )
    const { rerender } = render(view())
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeEnabled()

    rerender(view({ locked: true }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Wallet is locked')

    rerender(view({ permissions: new Set(['view', 'authorize', 'submit']) }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('shield')

    rerender(view({
      gates: evaluateCapabilityGates({ ...capabilities, actions: ['view', 'shield', 'authorize'] }, {
        allowSampleInteractions: true,
      }),
    }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()

    rerender(view({ ready: false, readinessReason: 'Required proof resources are not verified.' }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Required proof resources are not verified.')

    rerender(view({ blocked: true }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('conflicting action')

    rerender(view({ operation: makeOperation({ state: 'ready', allowedNext: ['refresh'] }) }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()

    rerender(view({ quote: null }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('current quote')

    rerender(view({ quote: { ...quote, quoteId: 'quote-changed' } }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()

    rerender(view({ nowMs: () => Date.parse('2026-12-13T01:00:00Z') }))
    expect(screen.getByRole('button', { name: 'Submit operation' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('expired')
  })
})

describe('RAILGUN shared payment review, debits by payer, mixed fee assets, and purpose-specific consent (T132)', () => {
  const extendedAssets: readonly Asset[] = [
    ...assets,
    {
      chainId: '1001',
      assetId: 'asset-seth',
      contract: { kind: 'public', chainId: '1001', value: 'sample-contract-seth' },
      symbol: 'SETH',
      decimals: '18',
    },
  ]

  const mixedBroadcasterQuote: Quote = {
    quoteId: 'quote-t132-broadcaster-mixed',
    deploymentId: 'railgun-deploy-1001-v1',
    amountMode: 'recipientNet',
    beneficiary: 'external',
    senderVisibility: 'hidden',
    broadcaster: {
      broadcasterId: 'broadcaster-alpha-1',
      feeRecipient: {
        kind: 'private',
        applicability: 'universal',
        value: '0zkBroadcasterFeeRecipient1',
      },
      feeAssetId: 'asset-seth',
    },
    gasTerms: {
      accountId: 'sample-account-a',
      estimatedGas: { chainId: '1001', assetId: 'asset-sgas', units: '210000000000000' },
      maxGasCeiling: { chainId: '1001', assetId: 'asset-sgas', units: '350000000000000' },
    },
    intent: {
      kind: 'transfer',
      scope: { walletId: 'sample-wallet-a', chainId: '1001' },
      assetId: 'asset-susd',
      units: '3000000',
      amountMode: 'recipientNet',
      destination: { kind: 'private', applicability: 'universal', value: '0zkRecipientUniversal1' },
      method: 'broadcaster',
      feeAssetId: 'asset-seth',
      senderVisibility: 'hidden',
    },
    expiresAt: '2026-12-13T01:00:00Z',
    fees: [
      {
        category: 'submission',
        value: { chainId: '1001', assetId: 'asset-seth', units: '500000000000000' },
        maxValue: { chainId: '1001', assetId: 'asset-seth', units: '600000000000000' },
        payer: { kind: 'privateBalance' },
        treatment: 'additional',
        recipient: {
          kind: 'private',
          applicability: 'universal',
          value: '0zkBroadcasterFeeRecipient1',
        },
      },
    ],
    debits: [
      {
        source: { kind: 'privateBalance' },
        value: { chainId: '1001', assetId: 'asset-susd', units: '3000000' },
      },
      {
        source: { kind: 'privateBalance' },
        value: { chainId: '1001', assetId: 'asset-seth', units: '500000000000000' },
        maxValue: { chainId: '1001', assetId: 'asset-seth', units: '600000000000000' },
      },
    ],
    estimatedHolds: [
      { chainId: '1001', assetId: 'asset-susd', units: '10000000' },
      { chainId: '1001', assetId: 'asset-seth', units: '1000000000000000' },
    ],
    expectedChange: [
      { chainId: '1001', assetId: 'asset-susd', units: '7000000' },
      { chainId: '1001', assetId: 'asset-seth', units: '500000000000000' },
    ],
    net: { chainId: '1001', assetId: 'asset-susd', units: '3000000' },
    resources: [],
  }

  it('displays deployment, debits by payer, mixed fee assets, broadcaster fee recipient, gas ceiling, holds vs change, and changed-recipient alerts', () => {
    render(
      <PaymentReview
        quote={mixedBroadcasterQuote}
        network={network}
        assets={extendedAssets}
        consentAccepted={false}
        onConsentChange={vi.fn()}
        materialChange="The broadcaster fee recipient changed."
      />,
    )

    const review = screen.getByRole('region', { name: 'Payment review' })
    expect(within(review).getByTestId('payment-deployment')).toHaveTextContent('railgun-deploy-1001-v1')
    expect(within(review).getByTestId('payment-broadcaster')).toHaveTextContent('broadcaster-alpha-1')
    expect(within(review).getByTestId('payment-broadcaster')).toHaveTextContent('0zkBroadcasterFeeRecipient1')
    expect(within(review).getByTestId('payment-broadcaster')).toHaveTextContent('SETH')
    expect(within(review).getByTestId('payment-sender-visibility')).toHaveTextContent(/hidden/i)
    expect(within(review).getByTestId('payment-gas-terms')).toHaveTextContent('0.00021 SGAS')
    expect(within(review).getByTestId('payment-gas-terms')).toHaveTextContent('0.00035 SGAS')

    const debits = within(review).getByTestId('payment-debits')
    expect(within(debits).getByTestId('payment-debit-0')).toHaveTextContent(/private balance/i)
    expect(within(debits).getByTestId('payment-debit-0')).toHaveTextContent('3 SUSD')
    expect(within(debits).getByTestId('payment-debit-1')).toHaveTextContent('0.0005 SETH')
    expect(within(debits).getByTestId('payment-debit-1')).toHaveTextContent('0.0006 SETH')

    expect(within(review).getByTestId('payment-fee-0')).toHaveTextContent('0zkBroadcasterFeeRecipient1')
    expect(within(review).getByTestId('payment-fee-0')).toHaveTextContent(/additional/i)
    expect(within(review).getByTestId('payment-fee-0')).toHaveTextContent(/private balance/i)

    const holds = within(review).getByTestId('payment-holds')
    expect(holds).toHaveTextContent('10 SUSD')
    expect(holds).toHaveTextContent('7 SUSD')
    expect(within(review).getByRole('alert')).toHaveTextContent('The broadcaster fee recipient changed.')
  })

  it('distinguishes protected purpose-specific authorization (privateSpend vs publicSign) without sample controls', async () => {
    const user = userEvent.setup()
    const protectedCaps: Capabilities = {
      ...capabilities,
      interactions: 'protected',
      publicSigning: 'protected',
      privateSpending: 'protected',
      createSample: false,
      importSample: false,
      createProtected: true,
      restoreProtected: true,
    }
    const protectedGates = evaluateCapabilityGates(protectedCaps, { allowSampleInteractions: false })
    const onAuthorize = vi.fn()

    const { rerender } = render(
      <ExecutionControls
        operation={makeOperation({
          quote: mixedBroadcasterQuote,
          state: 'awaitingAuthorization',
          allowedNext: ['authorize', 'cancel'],
          authorization: {
            privateSpend: 'pending',
            publicSign: 'notRequired',
            nextPurpose: 'privateSpend',
          },
        })}
        quote={mixedBroadcasterQuote}
        permissions={new Set(['view', 'transfer', 'authorize', 'submit'])}
        gates={protectedGates}
        locked={false}
        ready
        nowMs={nowMs}
        onAuthorize={onAuthorize}
        onSubmit={vi.fn()}
      />,
    )

    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
    expect(screen.getByTestId('execution-next-purpose')).toHaveTextContent(/private spending/i)
    const privateSpendBtn = screen.getByRole('button', { name: /authorize private spending with service/i })
    expect(privateSpendBtn).toBeEnabled()
    await user.click(privateSpendBtn)
    expect(onAuthorize).toHaveBeenCalledTimes(1)

    // Public-signing-only capabilities must NOT enable privateSpend authorization.
    const publicOnlyGates = evaluateCapabilityGates(
      { ...protectedCaps, privateSpending: 'unavailable' },
      { allowSampleInteractions: false },
    )
    rerender(
      <ExecutionControls
        operation={makeOperation({
          quote: mixedBroadcasterQuote,
          state: 'awaitingAuthorization',
          allowedNext: ['authorize', 'cancel'],
          authorization: {
            privateSpend: 'pending',
            publicSign: 'notRequired',
            nextPurpose: 'privateSpend',
          },
        })}
        quote={mixedBroadcasterQuote}
        permissions={new Set(['view', 'transfer', 'authorize', 'submit'])}
        gates={publicOnlyGates}
        locked={false}
        ready
        nowMs={nowMs}
        onAuthorize={onAuthorize}
        onSubmit={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: /authorize private spending with service/i })).toBeDisabled()

    // Public signing purpose renders distinct protected public signing label and is enabled under publicOnlyGates.
    rerender(
      <ExecutionControls
        operation={makeOperation({
          state: 'awaitingAuthorization',
          allowedNext: ['authorize', 'cancel'],
          authorization: {
            privateSpend: 'notRequired',
            publicSign: 'pending',
            nextPurpose: 'publicSign',
          },
        })}
        quote={quote}
        permissions={new Set(['view', 'shield', 'authorize', 'submit'])}
        gates={publicOnlyGates}
        locked={false}
        ready
        nowMs={nowMs}
        onAuthorize={onAuthorize}
        onSubmit={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
    expect(screen.getByTestId('execution-next-purpose')).toHaveTextContent(/public signing/i)
    expect(screen.getByRole('button', { name: /authorize public signing with service/i })).toBeEnabled()
  })

  it('suppresses payer deposit availability on external third-party Shield and displays whole-input holds vs expected change', () => {
    const externalShieldQuote: Quote = { ...quote, beneficiary: 'external' }
    const { rerender } = render(
      <OperationStatus
        operation={makeOperation({
          quote: externalShieldQuote,
          state: 'pending',
          transactionIds: ['tx-deposit'],
        })}
        privateBalances={privateBalances}
        assets={extendedAssets}
        transactions={[transactions[1]!]}
      />,
    )

    const status = screen.getByRole('region', { name: 'Operation status' })
    expect(within(status).queryByTestId('pending-deposit-availability')).toBeNull()
    expect(within(status).getByTestId('external-shield-status')).toHaveTextContent(/external private recipient/i)
    expect(within(status).getByTestId('external-shield-status')).not.toHaveTextContent('6 SUSD')

    rerender(
      <OperationStatus
        operation={makeOperation({
          quote: mixedBroadcasterQuote,
          state: 'proving',
          reserved: [{ chainId: '1001', assetId: 'asset-susd', units: '10000000' }],
          expectedChange: [{ chainId: '1001', assetId: 'asset-susd', units: '7000000' }],
          transactionIds: [],
        })}
        privateBalances={privateBalances}
        assets={extendedAssets}
        transactions={[]}
      />,
    )
    expect(within(status).getByTestId('operation-reserved')).toHaveTextContent('10 SUSD')
    expect(within(status).getByTestId('operation-expected-change')).toHaveTextContent('7 SUSD')
  })
})
