import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { evaluateCapabilityGates } from '../../src/app/bootstrap'
import { createWriteCoordinator } from '../../src/backend/client'
import type {
  Account,
  NetworkStatus,
  Operation,
  PrivateBalances,
  Quote,
  Scope,
  Sync,
} from '../../src/backend/client'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_NETWORK,
} from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import type { DiscoveredAsset } from '../../src/session/discovery'
import { createPaymentRecovery } from '../../src/session/recovery'
import { ExecutionControls } from '../../src/features/payments/ExecutionControls'
import { PaymentForm, type PaymentDraft } from '../../src/features/payments/PaymentForm'
import { PaymentFlow } from '../../src/features/payments/PaymentFlow'
import { PaymentReview } from '../../src/features/payments/PaymentReview'
import { ProofProgress } from '../../src/features/payments/ProofProgress'
import { SubmissionMethod } from '../../src/features/payments/SubmissionMethod'

const scope: Scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
const assets: readonly DiscoveredAsset[] = [
  { asset: { ...SAMPLE_ASSET_SUSD }, precisionValid: true, decimals: 6 },
  { asset: { ...SAMPLE_ASSET_SETH }, precisionValid: true, decimals: 18 },
]
const status: Extract<NetworkStatus, { available: true }> = {
  ...SAMPLE_AVAILABLE_NETWORK_STATUS,
  proofResources: SAMPLE_COMMON_PROOF_RESOURCES.map(item => ({ ...item })),
  methods: ['broadcaster', 'selfRelay'],
  feeAssets: [SAMPLE_ASSET_SUSD.assetId, SAMPLE_ASSET_SETH.assetId],
  senderVisibility: ['hidden', 'disclosed'],
}
const sync: Sync = {
  scope,
  origin: '0',
  current: '1000',
  target: '1000',
  stage: 'ready',
  eligibilityStage: 'ready',
  supportedActions: [],
  updatedAt: '2026-12-13T00:00:00Z',
  canRetry: false,
  revision: '1',
}
const privateBalances: PrivateBalances = {
  scope,
  eligibilityStatus: 'ready',
  assets: [
    {
      assetId: SAMPLE_ASSET_SUSD.assetId,
      spendable: '10000000',
      incoming: '0',
      pendingDeposit: '0',
      reserved: '0',
      ineligible: '0',
      eligibility: [],
    },
    {
      assetId: SAMPLE_ASSET_SETH.assetId,
      spendable: '1000000000000000',
      incoming: '0',
      pendingDeposit: '0',
      reserved: '0',
      ineligible: '0',
      eligibility: [],
    },
  ],
  revision: '1',
}
const linkedAccount: Account = {
  kind: 'linked',
  accountId: 'sample-acct-a',
  address: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-a' },
  signerAvailable: true,
  shieldPreparation: 'notRequired',
}
const permissions = new Set([
  'view', 'transfer', 'unshield', 'prove', 'authorize', 'submit', 'cancel', 'prepare',
] as const)

function gatesFor(service = createMockService()) {
  return evaluateCapabilityGates(service.getCapabilitiesSnapshot(), {
    allowSampleInteractions: true,
  })
}

const broadcasterQuote: Quote = {
  quoteId: 'quote-t082-transfer',
  deploymentId: status.deploymentId,
  amountMode: 'recipientNet',
  beneficiary: 'external',
  senderVisibility: 'hidden',
  broadcaster: {
    broadcasterId: 'sample-broadcaster-1',
    feeRecipient: {
      kind: 'private',
      applicability: 'universal',
      value: '0zk1sample-fee-recipient',
    },
    feeAssetId: SAMPLE_ASSET_SETH.assetId,
  },
  intent: {
    kind: 'transfer',
    scope,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units: '3000000',
    amountMode: 'recipientNet',
    destination: {
      kind: 'private',
      applicability: 'universal',
      value: '0zk1sample-universal-recipient',
    },
    method: 'broadcaster',
    feeAssetId: SAMPLE_ASSET_SETH.assetId,
    senderVisibility: 'hidden',
  },
  expiresAt: '2026-12-13T01:00:00Z',
  fees: [{
    category: 'submission',
    value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: '500000000000000' },
    payer: { kind: 'privateBalance' },
    treatment: 'additional',
    recipient: {
      kind: 'private',
      applicability: 'universal',
      value: '0zk1sample-fee-recipient',
    },
  }],
  debits: [
    {
      source: { kind: 'privateBalance' },
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '3000000' },
    },
    {
      source: { kind: 'privateBalance' },
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: '500000000000000' },
    },
  ],
  estimatedHolds: [
    { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '10000000' },
    { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SETH.assetId, units: '1000000000000000' },
  ],
  expectedChange: [
    { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
  ],
  net: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '3000000' },
  resources: [],
}

const selfRelayBaseQuote: Quote = { ...broadcasterQuote }
delete selfRelayBaseQuote.broadcaster
const selfRelayQuote: Quote = {
  ...selfRelayBaseQuote,
  quoteId: 'quote-t082-self-relay',
  intent: {
    kind: 'unshield',
    scope,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units: '3000000',
    amountMode: 'recipientNet',
    destination: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-recipient' },
    method: 'selfRelay',
    accountId: 'sample-acct-a',
  },
  gasTerms: {
    accountId: 'sample-acct-a',
    estimatedGas: { chainId: SAMPLE_CHAIN_ID, assetId: 'asset-sgas', units: '1' },
    maxGasCeiling: { chainId: SAMPLE_CHAIN_ID, assetId: 'asset-sgas', units: '2' },
  },
}

function renderPrivateFlow() {
  const service = createMockService({ seed: { operations: [], transactions: [] } })
  service.setPrivateBalances({
    walletId: scope.walletId,
    chainId: scope.chainId,
    eligibilityStatus: 'ready',
    assets: [
      {
        assetId: SAMPLE_ASSET_SUSD.assetId,
        spendable: '10000000',
        incoming: '0',
        pendingDeposit: '0',
        reserved: '0',
        ineligible: '0',
        inputs: [{ inputId: 'fictitious-component-susd', units: '10000000' }],
        eligibility: [],
      },
      {
        assetId: SAMPLE_ASSET_SETH.assetId,
        spendable: '1000000000000000',
        incoming: '0',
        pendingDeposit: '0',
        reserved: '0',
        ineligible: '0',
        inputs: [{ inputId: 'fictitious-component-seth', units: '1000000000000000' }],
        eligibility: [],
      },
    ],
    reservations: [],
    revision: 1n,
  })
  service.preparePrivateSpend(scope)
  const client = createMockClient(service)
  const coordinator = createWriteCoordinator(client)
  render(
    <PaymentFlow
      kind="transfer"
      client={client}
      coordinator={coordinator}
      recovery={createPaymentRecovery(client, coordinator, scope, () => true)}
      scope={scope}
      generation={1}
      network={{ ...SAMPLE_NETWORK }}
      networkStatus={status}
      assets={assets}
      permissions={permissions}
      gates={gatesFor(service)}
      locked={false}
      nowMs={() => service.runtime.nowMs()}
    />,
  )
  return { service, client }
}

describe('private payment submission controls and review (T082)', () => {
  it('hides saved contacts unless both wallet permission and service capability allow them (T146)', async () => {
    const { service } = renderPrivateFlow()
    expect(screen.queryByLabelText('Saved contact')).toBeNull()

    service.setCapabilities({
      ...service.getCapabilitiesSnapshot(),
      actions: service.getCapabilitiesSnapshot().actions.filter(action => action !== 'contacts'),
    })
    const restrictedGates = gatesFor(service)
    expect(restrictedGates.canPerformAction('contacts')).toBe(false)
  })
  it('allows Broadcaster without a public signer, selects a fee token, and never silently falls back to Self-Relay', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const gates = gatesFor()
    const view = (nextStatus = status, account: Account | null = { kind: 'absent' }) => (
      <SubmissionMethod
        kind="transfer"
        networkStatus={nextStatus}
        assets={assets}
        account={account}
        gates={gates}
        method="broadcaster"
        feeAssetId={SAMPLE_ASSET_SETH.assetId}
        onChange={onChange}
      />
    )
    const { rerender } = render(view())

    const method = within(screen.getByRole('region', { name: /submission method and privacy/i }))
    expect(method.getByTestId('submission-method-status')).toHaveAttribute('data-blocked', 'false')
    expect(method.getByTestId('submission-method-risk')).toHaveTextContent(/metadata/i)
    expect(method.getByTestId('submission-method-risk')).toHaveTextContent(/no .*anonymity|does not guarantee anonymity/i)
    expect(method.queryByText(/linked public account is required/i)).toBeNull()

    await user.selectOptions(method.getByLabelText(/broadcaster fee token/i), SAMPLE_ASSET_SUSD.assetId)
    expect(onChange).toHaveBeenCalledWith({
      method: 'broadcaster',
      feeAssetId: SAMPLE_ASSET_SUSD.assetId,
    })

    rerender(view({ ...status, methods: ['selfRelay'] }))
    expect(method.getByTestId('submission-method-status')).toHaveAttribute('data-blocked', 'true')
    expect(method.getByTestId('submission-method-status')).toHaveTextContent(/no silent fallback|not currently available/i)
    expect(onChange).toHaveBeenCalledTimes(1)

    await user.selectOptions(method.getByLabelText('Submission method'), 'selfRelay')
    expect(onChange).toHaveBeenLastCalledWith({ method: 'selfRelay' })
    rerender(
      <SubmissionMethod
        kind="transfer"
        networkStatus={status}
        assets={assets}
        account={{ kind: 'absent' }}
        gates={gates}
        method="selfRelay"
        onChange={onChange}
      />,
    )
    expect(screen.getByTestId('submission-method-status')).toHaveAttribute('data-blocked', 'true')
    expect(screen.getByTestId('submission-method-status')).toHaveTextContent(/linked public account/i)
    expect(screen.getByTestId('submission-method-risk')).toHaveTextContent(/link/i)

    rerender(
      <SubmissionMethod
        kind="transfer"
        networkStatus={{
          ...status,
          gasAsset: { ...status.gasAsset, decimals: '19' },
        }}
        assets={assets}
        account={linkedAccount}
        gates={gates}
        method="selfRelay"
        accountId={linkedAccount.accountId}
        onChange={onChange}
      />,
    )
    expect(screen.getByTestId('submission-method-status')).toHaveTextContent(/gas asset precision/i)
    expect(screen.getByTestId('submission-method-status')).toHaveAttribute('data-blocked', 'true')
  })

  it('builds exact universal and restricted private-transfer drafts while leaving address decoding to the service', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<(draft: PaymentDraft) => void>()
    render(
      <PaymentForm
        kind="transfer"
        assets={assets}
        network={{ ...SAMPLE_NETWORK }}
        networkStatus={status}
        privateBalances={privateBalances}
        privateBalancesError={null}
        sync={sync}
        syncError={null}
        artifacts={SAMPLE_COMMON_PROOF_RESOURCES.map(resourceIdVersion => ({
          resourceRef: { scope, ...resourceIdVersion },
          stage: 'verified' as const,
          canRetry: false,
          revision: '1',
        }))}
        artifactsError={null}
        account={{ kind: 'absent' }}
        permissions={permissions}
        gates={gatesFor()}
        onSubmit={onSubmit}
      />,
    )

    const form = within(screen.getByRole('region', { name: /private transfer details/i }))
    await user.type(form.getByLabelText('Amount', { exact: true }), '3')
    await user.type(form.getByLabelText(/private destination address/i), '0zk1sample-universal-recipient')
    await user.selectOptions(form.getByLabelText(/broadcaster fee token/i), SAMPLE_ASSET_SETH.assetId)
    await user.selectOptions(form.getByLabelText(/sender address visibility/i), 'disclosed')
    expect(form.getByTestId('payment-form-status')).toHaveAttribute('data-blocked', 'false')
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'transfer',
      assetId: SAMPLE_ASSET_SUSD.assetId,
      units: '3000000',
      amountMode: 'recipientNet',
      destination: {
        kind: 'private',
        applicability: 'universal',
        value: '0zk1sample-universal-recipient',
      },
      method: 'broadcaster',
      feeAssetId: SAMPLE_ASSET_SETH.assetId,
      senderVisibility: 'disclosed',
    })

    await user.selectOptions(form.getByLabelText(/address network scope/i), 'restricted')
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({
      destination: {
        kind: 'private',
        applicability: 'restricted',
        chainId: SAMPLE_CHAIN_ID,
        value: '0zk1sample-universal-recipient',
      },
    }))
    expect(form.getByText(/service validates the address encoding and applicability/i)).toBeInTheDocument()
  })

  it('blocks overspending, an empty fee balance, unavailable readiness, and missing permission', async () => {
    const user = userEvent.setup()
    const base = (
      <PaymentForm
        kind="transfer"
        assets={assets}
        network={{ ...SAMPLE_NETWORK }}
        networkStatus={status}
        privateBalances={privateBalances}
        privateBalancesError={null}
        sync={sync}
        syncError={null}
        artifacts={[]}
        artifactsError={null}
        account={linkedAccount}
        permissions={permissions}
        gates={gatesFor()}
        onSubmit={vi.fn()}
      />
    )
    const { rerender } = render(base)
    const form = within(screen.getByRole('region', { name: /private transfer details/i }))
    await user.type(form.getByLabelText('Amount', { exact: true }), '11')
    await user.type(form.getByLabelText(/private destination address/i), '0zk1sample-recipient')
    expect(form.getByTestId('payment-form-status')).toHaveTextContent(/exceeds spendable private funds/i)
    expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()

    rerender(
      <PaymentForm
        {...base.props}
        privateBalances={{
          ...privateBalances,
          assets: privateBalances.assets.map(row => row.assetId === SAMPLE_ASSET_SETH.assetId
            ? { ...row, spendable: '0' }
            : row),
        }}
      />,
    )
    await user.clear(form.getByLabelText('Amount', { exact: true }))
    await user.type(form.getByLabelText('Amount', { exact: true }), '3')
    await user.selectOptions(form.getByLabelText(/broadcaster fee token/i), SAMPLE_ASSET_SETH.assetId)
    expect(form.getByTestId('payment-form-status')).toHaveTextContent(/fee token/i)

    rerender(<PaymentForm {...base.props} sync={{ ...sync, eligibilityStage: 'checking' }} />)
    expect(form.getByTestId('payment-form-status')).toHaveTextContent(/eligibility/i)
    rerender(<PaymentForm {...base.props} permissions={new Set(['view'])} />)
    expect(form.getByTestId('payment-form-status')).toHaveTextContent(/permissions do not allow private transfer/i)
  })

  it('reviews destination scope, debits, recipient net, fee recipient, actor and privacy risk without an anonymity claim', () => {
    const { rerender } = render(
      <PaymentReview
        quote={broadcasterQuote}
        network={{ ...SAMPLE_NETWORK }}
        assets={assets.map(item => item.asset)}
        consentAccepted={false}
        onConsentChange={vi.fn()}
      />,
    )
    const review = within(screen.getByRole('region', { name: /payment review/i }))
    expect(review.getByTestId('payment-destination')).toHaveTextContent(/all networks/i)
    expect(review.getByTestId('payment-net')).toHaveTextContent('3 SUSD')
    expect(review.getByTestId('payment-debit-0')).toHaveTextContent('3 SUSD')
    expect(review.getByTestId('payment-debit-1')).toHaveTextContent('0.0005 SETH')
    expect(review.getByTestId('payment-broadcaster')).toHaveTextContent('0zk1sample-fee-recipient')
    expect(review.getByTestId('payment-submission-actor')).toHaveTextContent(/sample-broadcaster-1/i)
    expect(review.getByTestId('payment-privacy-risk')).toHaveTextContent(/metadata/i)
    expect(review.getByTestId('payment-privacy-risk')).toHaveTextContent(/does not guarantee anonymity/i)

    rerender(
      <PaymentReview
        quote={selfRelayQuote}
        network={{ ...SAMPLE_NETWORK }}
        assets={assets.map(item => item.asset)}
        consentAccepted={false}
        onConsentChange={vi.fn()}
      />,
    )
    expect(review.getByTestId('payment-destination')).toHaveTextContent(`chain ${SAMPLE_CHAIN_ID}`)
    expect(review.getByTestId('payment-submission-actor')).toHaveTextContent(/self-relay/i)
    expect(review.getByTestId('payment-privacy-risk')).toHaveTextContent(/sample-acct-a/i)
    expect(review.getByTestId('payment-privacy-risk')).toHaveTextContent(/link/i)
  })

  it('keeps private spending and public signing as separate authorization purposes', () => {
    const operation: Operation = {
      operationId: 'op-t082',
      quote: selfRelayQuote,
      state: 'created',
      allowedNext: ['authorize', 'cancel', 'refresh'],
      authorization: { privateSpend: 'none', publicSign: 'none', nextPurpose: 'privateSpend' },
      reserved: [],
      transactionIds: [],
      updatedAt: '2026-12-13T00:00:00Z',
      revision: '1',
    }
    const { rerender } = render(
      <ExecutionControls
        operation={operation}
        quote={operation.quote}
        permissions={permissions}
        gates={gatesFor()}
        locked={false}
        ready
        nowMs={() => Date.parse('2026-12-13T00:30:00Z')}
        onAuthorize={vi.fn()}
        onSubmit={vi.fn()}
      />,
    )
    expect(screen.getByTestId('execution-next-purpose')).toHaveTextContent(/private spending/i)
    expect(screen.getByTestId('execution-next-purpose')).toHaveTextContent(/before proof/i)
    rerender(
      <ExecutionControls
        operation={{
          ...operation,
          state: 'awaitingAuthorization',
          authorization: { privateSpend: 'granted', publicSign: 'pending', nextPurpose: 'publicSign' },
        }}
        quote={operation.quote}
        permissions={permissions}
        gates={gatesFor()}
        locked={false}
        ready
        nowMs={() => Date.parse('2026-12-13T00:30:00Z')}
        onAuthorize={vi.fn()}
        onSubmit={vi.fn()}
      />,
    )
    expect(screen.getByTestId('execution-next-purpose')).toHaveTextContent(/public signing/i)
    expect(screen.getByTestId('execution-next-purpose')).toHaveTextContent(/separate from.*private spending/i)
  })

  it('shows safe malformed-address errors and invalidates consent when sender visibility changes', async () => {
    const user = userEvent.setup()
    const { service } = renderPrivateFlow()
    const flow = await screen.findByRole('region', { name: /send private transfer/i })
    const form = within(within(flow).getByRole('region', { name: /private transfer details/i }))
    await user.selectOptions(form.getByLabelText('Asset'), SAMPLE_ASSET_SUSD.assetId)
    await user.type(form.getByLabelText('Amount'), '3')
    await user.type(form.getByLabelText(/private destination address/i), 'sample-pub-addr-wrong-kind')
    await waitFor(() => expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled())
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    await user.click(within(flow).getByRole('button', { name: /request estimate/i }))

    expect(await within(flow).findByTestId('payment-flow-error')).toHaveTextContent(/invalid request|check the entered values/i)
    expect(within(flow).queryByRole('region', { name: /payment review/i })).toBeNull()
    expect(service.listOperationRecords()).toHaveLength(0)

    const destination = form.getByLabelText(/private destination address/i)
    await user.clear(destination)
    await user.type(destination, '0zk1sample-valid-recipient')
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    await user.click(within(flow).getByRole('button', { name: /request estimate/i }))
    expect(await within(flow).findByRole('region', { name: /payment review/i })).toBeInTheDocument()

    await user.selectOptions(form.getByLabelText(/sender address visibility/i), 'disclosed')
    await waitFor(() => {
      expect(within(flow).queryByRole('region', { name: /payment review/i })).toBeNull()
    })
    expect(service.listOperationRecords()).toHaveLength(0)
  })

  it('shows actual proof stage and sequence, optional measured progress, and keyboard-safe dismissal', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    const { rerender } = render(
      <ProofProgress
        progress={{ stage: 'proving', sequence: '7' }}
        proofCount="2"
        onDismiss={onDismiss}
      />,
    )
    const progress = screen.getByRole('region', { name: /proof progress/i })
    expect(progress).toHaveTextContent('proving')
    expect(progress).toHaveTextContent('7')
    expect(progress).toHaveTextContent('2')
    expect(progress).toHaveTextContent(/percentage unavailable/i)
    expect(progress).toHaveTextContent(/dismissing.*does not cancel/i)
    progress.focus()
    await user.keyboard('{Escape}')
    expect(onDismiss).toHaveBeenCalledTimes(1)

    rerender(
      <ProofProgress
        progress={{ stage: 'verifying', sequence: '8', percent: 80 }}
        proofCount="2"
        onDismiss={onDismiss}
      />,
    )
    expect(screen.getByRole('progressbar', { name: /measured proof progress/i })).toHaveValue(80)
    await user.click(screen.getByRole('button', { name: /dismiss proof progress/i }))
    expect(onDismiss).toHaveBeenCalledTimes(2)
  })

  it('offers a disabled unsupported sender-visibility value so a narrowed single-choice service can be selected (T160)', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<(draft: PaymentDraft) => void>()
    const verifiedArtifacts = SAMPLE_COMMON_PROOF_RESOURCES.map(resourceIdVersion => ({
      resourceRef: { scope, ...resourceIdVersion },
      stage: 'verified' as const,
      canRetry: false,
      revision: '1',
    }))
    const view = (networkStatus: typeof status) => (
      <PaymentForm
        kind="transfer"
        assets={assets}
        network={{ ...SAMPLE_NETWORK }}
        networkStatus={networkStatus}
        privateBalances={privateBalances}
        privateBalancesError={null}
        sync={sync}
        syncError={null}
        artifacts={verifiedArtifacts}
        artifactsError={null}
        account={{ kind: 'absent' }}
        permissions={permissions}
        gates={gatesFor()}
        onSubmit={onSubmit}
      />
    )
    const { rerender } = render(view(status))
    const form = within(screen.getByRole('region', { name: /private transfer details/i }))
    await user.type(form.getByLabelText('Amount', { exact: true }), '3')
    await user.type(form.getByLabelText(/private destination address/i), '0zk1sample-universal-recipient')
    expect(form.getByTestId('payment-form-status')).toHaveAttribute('data-blocked', 'false')

    rerender(view({ ...status, senderVisibility: ['disclosed'] }))
    const visibility = form.getByLabelText(/sender address visibility/i)
    const unsupported = within(visibility).getByRole('option', { name: /unsupported previous choice/i })
    expect(unsupported).toBeDisabled()
    expect(unsupported).toHaveValue('hidden')
    expect(form.getByTestId('payment-form-status')).toHaveTextContent(/no longer supported/i)
    expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()

    await user.selectOptions(visibility, 'disclosed')
    expect(form.getByTestId('payment-form-status')).toHaveAttribute('data-blocked', 'false')
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ senderVisibility: 'disclosed' }))
  })
})

describe('Self-Relay accountId synchronization in PaymentForm (T144)', () => {
  it('syncs submission.accountId when linked account resolves asynchronously or changes and invalidates active consent on payer change', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<(draft: PaymentDraft) => void>()
    const onEdit = vi.fn()
    const verifiedArtifacts = SAMPLE_COMMON_PROOF_RESOURCES.map(resourceIdVersion => ({
      resourceRef: { scope, ...resourceIdVersion },
      stage: 'verified' as const,
      canRetry: false,
      revision: '1',
    }))
    const publicBalancesFor = (accountId: string) => ({
      scope,
      accountId,
      gas: { chainId: SAMPLE_CHAIN_ID, assetId: 'asset-sgas', units: '500000000000000000' },
      tokens: [],
      revision: '1',
    })
    const accountB: Account = {
      kind: 'linked',
      accountId: 'sample-acct-b',
      address: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-b' },
      signerAvailable: true,
      shieldPreparation: 'notRequired',
    }

    const renderForm = (account: Account | null, accountIdForBalances?: string) => (
      <PaymentForm
        kind="transfer"
        preferredMethod="selfRelay"
        assets={assets}
        network={{ ...SAMPLE_NETWORK }}
        networkStatus={status}
        privateBalances={privateBalances}
        privateBalancesError={null}
        publicBalances={accountIdForBalances ? publicBalancesFor(accountIdForBalances) : null}
        publicBalancesError={null}
        sync={sync}
        syncError={null}
        artifacts={verifiedArtifacts}
        artifactsError={null}
        account={account}
        permissions={permissions}
        gates={gatesFor()}
        onSubmit={onSubmit}
        onEdit={onEdit}
      />
    )

    // Initially mounted with account=null while preferredMethod is selfRelay.
    const { rerender } = render(renderForm(null))
    const form = within(screen.getByRole('region', { name: /private transfer details/i }))
    await user.type(form.getByLabelText('Amount', { exact: true }), '3')
    await user.type(form.getByLabelText(/private destination address/i), '0zk1sample-universal-recipient')
    expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()

    // Account resolves asynchronously -> submission.accountId must bind explicitly.
    rerender(renderForm(linkedAccount, linkedAccount.accountId))
    await waitFor(() => {
      expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled()
    })
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: 'selfRelay',
        accountId: linkedAccount.accountId,
      }),
    )

    // Payer account changes -> active quote/consent invalidated via onEdit and new accountId bound.
    const editCallsBeforeSwitch = onEdit.mock.calls.length
    rerender(renderForm(accountB, accountB.accountId))
    await waitFor(() => {
      expect(onEdit.mock.calls.length).toBeGreaterThan(editCallsBeforeSwitch)
    })
    await waitFor(() => {
      expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled()
    })
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: 'selfRelay',
        accountId: accountB.accountId,
      }),
    )

    // Disconnecting the public account invalidates consent and blocks Self-Relay review.
    const editCallsBeforeDisconnect = onEdit.mock.calls.length
    rerender(renderForm({ kind: 'absent' }))
    await waitFor(() => {
      expect(onEdit.mock.calls.length).toBeGreaterThan(editCallsBeforeDisconnect)
    })
    expect(form.getByRole('button', { name: /continue to review/i })).toBeDisabled()
  })

  it('binds explicit accountId on default selfRelay PaymentFlow estimate and invalidates active review on payer change', async () => {
    const user = userEvent.setup()
    const service = createMockService({ seed: { operations: [], transactions: [] } })
    service.setPrivateBalances({
      walletId: scope.walletId,
      chainId: scope.chainId,
      eligibilityStatus: 'ready',
      assets: [
        {
          assetId: SAMPLE_ASSET_SUSD.assetId,
          spendable: '10000000',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
          ineligible: '0',
          inputs: [{ inputId: 'fictitious-component-susd', units: '10000000' }],
          eligibility: [],
        },
      ],
      reservations: [],
      revision: 1n,
    })
    service.preparePrivateSpend(scope)
    const client = createMockClient(service)
    const estimateSpy = vi.spyOn(client, 'estimateOperation')
    const coordinator = createWriteCoordinator(client)

    render(
      <PaymentFlow
        kind="transfer"
        preferredMethod="selfRelay"
        client={client}
        coordinator={coordinator}
        recovery={createPaymentRecovery(client, coordinator, scope, () => true)}
        scope={scope}
        generation={1}
        network={{ ...SAMPLE_NETWORK }}
        networkStatus={status}
        assets={assets}
        permissions={permissions}
        gates={gatesFor(service)}
        locked={false}
        nowMs={() => service.runtime.nowMs()}
      />,
    )

    const flow = await screen.findByRole('region', { name: /send private transfer/i })
    const form = within(within(flow).getByRole('region', { name: /private transfer details/i }))
    await user.type(form.getByLabelText('Amount', { exact: true }), '3')
    await user.type(form.getByLabelText(/private destination address/i), '0zk1sample-valid-recipient')
    await waitFor(() => {
      expect(form.getByRole('button', { name: /continue to review/i })).toBeEnabled()
    })
    await user.click(form.getByRole('button', { name: /continue to review/i }))
    await user.click(within(flow).getByRole('button', { name: /request estimate/i }))

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    expect(within(review).getByTestId('payment-privacy-risk')).toHaveTextContent('sample-acct-a')
    expect(estimateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: expect.objectContaining({
          method: 'selfRelay',
          accountId: 'sample-acct-a',
        }),
      }),
    )
  })
})


describe('Sender visibility review guards (T151)', () => {
  it('always shows sender visibility and never implies hidden when the choice is omitted', () => {
    const quote = structuredClone(broadcasterQuote)
    delete quote.senderVisibility
    if (quote.intent.kind === 'transfer') delete quote.intent.senderVisibility
    render(
      <PaymentReview
        quote={quote}
        network={{ ...SAMPLE_NETWORK }}
        assets={assets.map(item => item.asset)}
        consentAccepted={false}
        onConsentChange={vi.fn()}
      />,
    )
    expect(screen.getByTestId('payment-sender-visibility')).toHaveTextContent(/not reported/i)
    expect(screen.getByTestId('payment-sender-visibility')).toHaveTextContent(/do not assume/i)
  })

  it('blocks a sender visibility selection removed by the current service configuration', async () => {
    const user = userEvent.setup()
    const view = (nextStatus: typeof status) => (
      <PaymentForm
        kind="transfer"
        assets={assets}
        network={{ ...SAMPLE_NETWORK }}
        networkStatus={nextStatus}
        privateBalances={privateBalances}
        privateBalancesError={null}
        sync={sync}
        syncError={null}
        artifacts={[]}
        artifactsError={null}
        account={{ kind: 'absent' }}
        permissions={permissions}
        gates={gatesFor()}
        onSubmit={vi.fn()}
      />
    )
    const { rerender } = render(view(status))
    const form = screen.getByRole('region', { name: /private transfer details/i })
    await user.selectOptions(within(form).getByLabelText(/sender address visibility/i), 'disclosed')
    rerender(view({ ...status, senderVisibility: ['hidden'] }))
    expect(within(form).getByTestId('payment-form-status')).toHaveTextContent(/no longer supported/i)
    expect(within(form).getByRole('button', { name: /continue to review/i })).toBeDisabled()
  })
})
