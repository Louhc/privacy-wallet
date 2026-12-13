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
  { chainId: '1001', assetId: 'asset-susd', symbol: 'SUSD', decimals: '6' },
  { chainId: '1001', assetId: 'asset-sgas', symbol: 'SGAS', decimals: '18' },
]

const quote: Quote = {
  quoteId: 'quote-review-1',
  intent: {
    kind: 'shield',
    scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    assetId: 'asset-susd',
    units: '1500000',
    accountId: 'sample-account-a',
    destination: { kind: 'private', chainId: '1001', value: 'sample-private-recipient' },
    spender: { kind: 'public', chainId: '1001', value: 'sample-spender' },
  },
  expiresAt: '2026-12-13T01:00:00Z',
  fees: [
    {
      category: 'gas',
      value: { chainId: '1001', assetId: 'asset-sgas', units: '1000000000000000000' },
    },
    {
      category: 'protocol',
      value: { chainId: '1001', assetId: 'asset-susd', units: '5000' },
    },
  ],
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
    authorization: 'granted',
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
  assets: [{
    assetId: 'asset-susd',
    spendable: '6000000',
    incoming: '0',
    pendingDeposit: '1000000',
    reserved: '0',
  }],
  revision: '8',
}

const transactions: readonly Transaction[] = [
  {
    transactionId: 'tx-approval',
    operationId: 'operation-review-1',
    scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    role: 'approval',
    state: 'confirmed',
    revision: '2',
  },
  {
    transactionId: 'tx-deposit',
    operationId: 'operation-review-1',
    scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    role: 'deposit',
    state: 'pending',
    revision: '1',
  },
]

const capabilities: Capabilities = {
  contractVersion: CONTRACT_VERSION,
  networks: ['1001'],
  actions: ['view', 'shield', 'transfer', 'unshield', 'authorize', 'submit'],
  methods: ['broadcaster', 'selfRelay'],
  signing: 'simulated',
  userPreparation: false,
  createSample: true,
  importSample: true,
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
          authorization: 'pending',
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
      operation: makeOperation({ state: 'ready', allowedNext: ['submit'], authorization: 'granted' }),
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
