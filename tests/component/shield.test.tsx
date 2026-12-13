import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { evaluateCapabilityGates } from '../../src/app/bootstrap'
import {
  createWriteCoordinator,
  type Account,
  type Approval,
  type PublicBalances,
  type Scope,
} from '../../src/backend/client'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_GAS_ASSET_ID,
  SAMPLE_NETWORK,
  SAMPLE_SHIELD_SPENDER,
  spenderAllowanceKey,
} from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import type { DiscoveredAsset } from '../../src/session/discovery'
import { ShieldForm } from '../../src/features/payments/ShieldForm'
import { ShieldFlow } from '../../src/features/payments/ShieldFlow'

const SCOPE: Scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
const ASSET_ID = SAMPLE_ASSET_SUSD.assetId
const ACCOUNT_ID = 'sample-acct-a'

const assets: readonly DiscoveredAsset[] = [
  { asset: { ...SAMPLE_ASSET_SUSD }, precisionValid: true, decimals: 6 },
  { asset: { ...SAMPLE_ASSET_SETH }, precisionValid: true, decimals: 18 },
]

const linkedAccount: Account = {
  kind: 'linked',
  accountId: ACCOUNT_ID,
  address: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-a' },
  signerAvailable: true,
  shieldPreparation: 'notRequired',
}

function publicBalances(overrides?: {
  gasUnits?: string
  balanceUnits?: string
  allowanceUnits?: string
}): PublicBalances {
  return {
    scope: SCOPE,
    accountId: ACCOUNT_ID,
    spender: { ...SAMPLE_SHIELD_SPENDER },
    gas: {
      chainId: SAMPLE_CHAIN_ID,
      assetId: SAMPLE_GAS_ASSET_ID,
      units: overrides?.gasUnits ?? '500000000000000000',
    },
    tokens: [
      {
        balance: {
          chainId: SAMPLE_CHAIN_ID,
          assetId: ASSET_ID,
          units: overrides?.balanceUnits ?? '25000000',
        },
        allowance: overrides?.allowanceUnits ?? '10000000',
      },
      {
        balance: {
          chainId: SAMPLE_CHAIN_ID,
          assetId: SAMPLE_ASSET_SETH.assetId,
          units: '9007199254740993',
        },
        allowance: '0',
      },
    ],
    revision: '1',
  }
}

function gatesFor(service: ReturnType<typeof createMockService>) {
  return evaluateCapabilityGates(service.getCapabilitiesSnapshot(), {
    allowSampleInteractions: true,
  })
}

describe('Shield amount and private destination entry (T076)', () => {
  it('validates exact public funds, gas, account association, permissions and the current spender', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const service = createMockService()
    const gates = gatesFor(service)
    const permissions = new Set(['view', 'shield', 'approve', 'authorize', 'submit'] as const)

    const view = (props: Partial<Parameters<typeof ShieldForm>[0]> = {}) => (
      <ShieldForm
        assets={assets}
        gasAsset={{ ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset }}
        network={{ ...SAMPLE_NETWORK }}
        account={linkedAccount}
        publicBalances={publicBalances()}
        publicBalancesError={null}
        spender={{ ...SAMPLE_SHIELD_SPENDER }}
        walletAddresses={[{ kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' }]}
        permissions={new Set(permissions)}
        gates={gates}
        onSubmit={onSubmit}
        {...props}
      />
    )

    const { rerender } = render(view())
    const form = screen.getByRole('region', { name: /shield amount and destination/i })
    const amount = within(form).getByLabelText('Amount')
    const status = within(form).getByTestId('shield-form-status')

    // Exact base-unit normalization survives entry.
    await user.clear(amount)
    await user.type(amount, '0.000001')
    expect(within(form).getByTestId('shield-normalized-units')).toHaveTextContent('1')

    // Excess fractional digits are rejected before scaling.
    await user.clear(amount)
    await user.type(amount, '0.0000001')
    expect(status).toHaveAttribute('data-blocked', 'true')

    // Only exact available public funds may be shielded.
    await user.clear(amount)
    await user.type(amount, '25.000001')
    expect(status).toHaveAttribute('data-blocked', 'true')
    expect(within(status).getByText(/exceeds the available public funds/i)).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: /continue to review/i })).toBeDisabled()

    // A valid exact amount passes and carries the reviewed account, spender and destination.
    await user.clear(amount)
    await user.type(amount, '5')
    expect(status).toHaveAttribute('data-blocked', 'false')
    await user.click(within(form).getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      assetId: ASSET_ID,
      units: '5000000',
      accountId: ACCOUNT_ID,
      spender: SAMPLE_SHIELD_SPENDER,
      destination: { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' },
    })

    rerender(view({
      gasAsset: { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, decimals: '19' },
    }))
    expect(status).toHaveAttribute('data-blocked', 'true')
    expect(within(status).getByText(/gas asset precision/i)).toBeInTheDocument()
    rerender(view({
      gasAsset: { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, chainId: '2002' },
    }))
    expect(within(status).getByText(/gas asset precision or network identity/i)).toBeInTheDocument()

    // Zero network gas blocks review instead of being treated as sufficient.
    rerender(view({ publicBalances: publicBalances({ gasUnits: '0' }) }))
    expect(status).toHaveAttribute('data-blocked', 'true')
    expect(within(status).getByText(/Network gas is unavailable/i)).toBeInTheDocument()

    // Unavailable public balances are never treated as zero.
    rerender(view({
      publicBalances: null,
      publicBalancesError: { code: 'unavailable', message: 'unavailable', retry: 'readAgain' },
    }))
    expect(status).toHaveAttribute('data-blocked', 'true')
    expect(within(status).getByText(/Public balances are unavailable/i)).toBeInTheDocument()

    // An absent or unusable linked account blocks review.
    rerender(view({ account: { kind: 'absent' } }))
    expect(within(status).getByText(/linked public account is required/i)).toBeInTheDocument()

    // A missing current spender blocks review.
    rerender(view({ spender: null }))
    expect(
      within(status).getByText(/No current service-provided Shield spender/i),
    ).toBeInTheDocument()

    // Current permissions govern the action.
    rerender(view({ permissions: new Set(['view']) }))
    expect(
      within(status).getByText(/Current wallet permissions do not allow shielding/i),
    ).toBeInTheDocument()
  })

  it('offers only private destinations for the selected chain and rejects a blank manual entry', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const service = createMockService()
    const gates = gatesFor(service)

    render(
      <ShieldForm
        assets={assets}
        gasAsset={{ ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset }}
        network={{ ...SAMPLE_NETWORK }}
        account={linkedAccount}
        publicBalances={publicBalances()}
        publicBalancesError={null}
        spender={{ ...SAMPLE_SHIELD_SPENDER }}
        walletAddresses={[
          { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' },
          { kind: 'private', applicability: 'restricted', chainId: '2002', value: 'sample-priv-addr-other-chain' },
        ]}
        permissions={new Set(['view', 'shield'])}
        gates={gates}
        onSubmit={onSubmit}
      />,
    )

    const form = screen.getByRole('region', { name: /shield amount and destination/i })
    const destination = within(form).getByLabelText('Private destination')
    const options = within(destination as HTMLSelectElement).getAllByRole('option')
    // Only compatible private destinations for this chain are offered, plus manual entry.
    expect(options.map(option => (option as HTMLOptionElement).value)).toEqual([
      'sample-priv-addr-a',
      '__manual__',
    ])

    const amountInput = within(form).getByLabelText('Amount')
    await user.clear(amountInput)
    await user.type(amountInput, '5')
    await user.click(within(form).getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenCalledTimes(1)

    // A blank manual destination is rejected instead of producing an empty private address.
    await user.selectOptions(destination, '__manual__')
    const manualInput = within(form).getByLabelText(/private destination address/i)
    expect(manualInput).toHaveValue('')
    expect(within(form).getByTestId('shield-form-status')).toHaveAttribute('data-blocked', 'true')
    expect(within(form).getByRole('button', { name: /continue to review/i })).toBeDisabled()
    expect(onSubmit).toHaveBeenCalledTimes(1)

    await user.type(manualInput, 'sample-priv-addr-manual')
    expect(within(form).getByTestId('shield-form-status')).toHaveAttribute('data-blocked', 'false')
    await user.click(within(form).getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        destination: { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-manual' },
      }),
    )
  })
})

function renderFlow(service = createMockService()) {
  const client = createMockClient(service)
  const coordinator = createWriteCoordinator(client)
  const permissions = new Set([
    'view', 'shield', 'approve', 'authorize', 'submit', 'cancel',
  ] as const)
  const view = (deploymentId = SAMPLE_AVAILABLE_NETWORK_STATUS.deploymentId) => (
    <ShieldFlow
      client={client}
      coordinator={coordinator}
      scope={SCOPE}
      generation={1}
      network={{ ...SAMPLE_NETWORK }}
      gasAsset={{ ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset }}
      deploymentId={deploymentId}
      assets={assets}
      spender={{ ...SAMPLE_SHIELD_SPENDER }}
      walletAddresses={[{ kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' }]}
      permissions={permissions}
      gates={gatesFor(service)}
      locked={false}
      nowMs={() => service.runtime.nowMs()}
    />
  )
  const utils = render(view())
  return { ...utils, view, service, client, coordinator }
}

async function startFlow(
  user: ReturnType<typeof userEvent.setup>,
  amount: string,
): Promise<HTMLElement> {
  const flow = await screen.findByRole('region', { name: /shield public tokens/i })
  const form = within(flow).getByRole('region', { name: /shield amount and destination/i })
  // Wait until the current account and spender-keyed public balances have been read.
  await waitFor(() => {
    expect(within(form).getByTestId('shield-account')).toHaveTextContent(ACCOUNT_ID)
  })
  const amountInput = within(form).getByLabelText('Amount')
  await user.clear(amountInput)
  await user.type(amountInput, amount)
  await waitFor(() => {
    expect(within(form).getByTestId('shield-form-status')).toHaveAttribute('data-blocked', 'false')
  })
  await user.click(within(form).getByRole('button', { name: /continue to review/i }))
  await user.click(within(flow).getByRole('button', { name: /request estimate/i }))
  return flow
}

describe('Shield review, separate approval and deposit states, and unresolved writes (T076)', () => {
  it('reviews exact shield terms and requests no approval when the allowance already suffices', async () => {
    const user = userEvent.setup()
    const { service } = renderFlow()
    const initialOperationIds = new Set(service.listOperationRecords().map(op => op.operationId))
    const flow = await startFlow(user, '5')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    expect(within(review).getByTestId('payment-network')).toHaveTextContent('Sample Privacy Network')
    expect(within(review).getByTestId('payment-amount')).toHaveTextContent('5 SUSD')
    expect(within(review).getByTestId('payment-amount')).toHaveTextContent('5000000 base units')
    expect(within(review).getByTestId('payment-destination')).toHaveTextContent('sample-priv-addr-a')
    expect(within(review).getByTestId('payment-net')).toHaveTextContent('5 SUSD')
    expect(within(review).getByTestId('payment-fee-0')).toHaveTextContent('Network gas')
    expect(within(review).getByTestId('payment-approval')).toHaveTextContent(
      'No separate token approval is requested by this quote.',
    )

    // Creation requires explicit consent to the exact displayed quote.
    const confirm = within(flow).getByRole('button', { name: /confirm and create operation/i })
    expect(confirm).toBeDisabled()
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    expect(confirm).toBeEnabled()
    await user.click(confirm)

    const status = await within(flow).findByRole('region', { name: /operation status/i })
    expect(within(status).getByTestId('operation-state')).toHaveTextContent('created')
    expect(within(flow).queryByRole('region', { name: /token approval consent/i })).toBeNull()

    const execution = within(flow).getByRole('region', { name: /operation execution/i })
    await user.click(within(execution).getByRole('button', { name: /authorize with sample interaction/i }))
    await waitFor(() => {
      expect(within(status).getByTestId('operation-state')).toHaveTextContent('ready')
    })
    await user.click(within(execution).getByRole('button', { name: /submit operation/i }))
    await waitFor(() => {
      expect(within(status).getByTestId('operation-state')).toHaveTextContent('pending')
    })

    expect(within(status).getByTestId('approval-transaction-count')).toHaveTextContent('0')
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('1')
    expect(within(status).getByTestId('pending-deposit-availability')).toHaveTextContent('6 SUSD')
    expect(service.listOperationRecords().filter(op =>
      op.quote.intent.kind === 'shield' && !initialOperationIds.has(op.operationId),
    )).toHaveLength(1)
  })

  it('keeps approval and deposit as separate states and never deposits before a confirmed approval', async () => {
    const user = userEvent.setup()
    const { service } = renderFlow()
    const flow = await startFlow(user, '15')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    expect(within(review).getByTestId('payment-approval')).toHaveTextContent('15 SUSD')
    expect(within(review).getByTestId('payment-approval')).toHaveTextContent('sample-spender-1001')

    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))

    const status = await within(flow).findByRole('region', { name: /operation status/i })
    expect(within(status).getByTestId('operation-state')).toHaveTextContent('approvalRequired')
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('0')

    // Separate explicit consent is required for the exact approval terms.
    const approval = within(flow).getByRole('region', { name: /token approval consent/i })
    const approve = within(approval).getByRole('button', { name: /approve exact amount/i })
    expect(approve).toBeDisabled()
    await user.click(within(approval).getByLabelText(/i consent to this exact token approval/i))
    expect(approve).toBeEnabled()
    await user.click(approve)

    await waitFor(() => {
      expect(within(status).getByTestId('operation-state')).toHaveTextContent('approving')
    })
    expect(within(status).getByTestId('approval-transaction-count')).toHaveTextContent('1')
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('0')

    const execution = within(flow).getByRole('region', { name: /operation execution/i })
    expect(within(execution).getByRole('button', { name: /authorize with sample interaction/i })).toBeDisabled()
    expect(within(execution).getByRole('button', { name: /submit operation/i })).toBeDisabled()

    // Only a confirmed approval with a refreshed sufficient allowance enables the deposit.
    const operationId = service.listOperationRecords().find(op =>
      op.quote.intent.kind === 'shield' && op.state === 'approving',
    )!.operationId
    service.settleApprovalTransaction(operationId, 'confirmed', { allowanceUnits: '15000000' })
    await user.click(within(flow).getByRole('button', { name: /reconcile operation/i }))

    await waitFor(() => {
      expect(within(flow).getByTestId('operation-state')).toHaveTextContent('awaitingAuthorization')
    })
    await user.click(within(execution).getByRole('button', { name: /authorize with sample interaction/i }))
    await waitFor(() => {
      expect(within(status).getByTestId('operation-state')).toHaveTextContent('ready')
    })
    await user.click(within(execution).getByRole('button', { name: /submit operation/i }))
    await waitFor(() => {
      expect(within(status).getByTestId('operation-state')).toHaveTextContent('pending')
    })

    expect(within(status).getByTestId('approval-transaction-count')).toHaveTextContent('1')
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('1')
  })

  it('shows unavailable pending funds instead of inferring a deposit balance', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    service.setPrivateBalances({
      walletId: SCOPE.walletId,
      chainId: SCOPE.chainId,
      revision: 5n,
      unavailable: true,
      assets: [],
      reservations: [],
    })
    const { client } = renderFlow(service)
    const flow = await startFlow(user, '5')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))

    const status = await within(flow).findByRole('region', { name: /operation status/i })
    expect(within(status).getByTestId('pending-deposit-availability')).toHaveTextContent(
      'Current scoped deposit and spendable balances are unavailable.',
    )
    expect(client).toBeDefined()
  })

  it('disables every conflicting control while an approval write is unresolved', async () => {
    const user = userEvent.setup()
    const { service, client } = renderFlow()
    const flow = await startFlow(user, '15')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))

    const approval = await within(flow).findByRole('region', { name: /token approval consent/i })
    await user.click(within(approval).getByLabelText(/i consent to this exact token approval/i))

    service.runtime.scheduleFault({
      command: 'approve_operation_token',
      kind: 'delay',
      releaseOnManual: true,
    })
    const write = vi.spyOn(client, 'write')
    await user.click(within(approval).getByRole('button', { name: /approve exact amount/i }))

    await waitFor(() => {
      expect(within(approval).getByRole('button', { name: /approve exact amount/i })).toBeDisabled()
    })
    const execution = within(flow).getByRole('region', { name: /operation execution/i })
    expect(within(execution).getByRole('button', { name: /authorize with sample interaction/i })).toBeDisabled()
    expect(within(execution).getByRole('button', { name: /submit operation/i })).toBeDisabled()
    expect(within(flow).getByRole('button', { name: /cancel operation/i })).toBeDisabled()
    expect(within(flow).getByRole('button', { name: /request estimate/i })).toBeDisabled()
    expect(write).toHaveBeenCalledTimes(1)

    service.runtime.releaseNextDelayed()
    await waitFor(() => {
      expect(within(flow).getByTestId('operation-state')).toHaveTextContent('approving')
    })
    expect(within(approval).getByRole('button', { name: /approve exact amount/i })).toBeDisabled()
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('reports a declined approval as its actual state without enabling a deposit', async () => {
    const user = userEvent.setup()
    const { service } = renderFlow()
    const flow = await startFlow(user, '15')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))

    const approval = await within(flow).findByRole('region', { name: /token approval consent/i })
    await user.click(within(approval).getByLabelText(/i consent to this exact token approval/i))
    service.setNextApprovalOutcome('declined')
    await user.click(within(approval).getByRole('button', { name: /approve exact amount/i }))

    const status = await within(flow).findByRole('region', { name: /operation status/i })
    await waitFor(() => {
      expect(within(approval).getByRole('button', { name: /approve exact amount/i })).toBeDisabled()
    })
    expect(within(status).getByTestId('operation-state')).toHaveTextContent('approvalRequired')
    expect(within(status).getByTestId('approval-transaction-count')).toHaveTextContent('0')
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('0')
    expect(within(flow).getByTestId('shield-flow-status')).toHaveTextContent(/declined/i)
  })
})

describe('Shield approval consent terms (T076)', () => {
  it('binds the approval consent to the confirmed account, asset, spender and exact amount', async () => {
    const user = userEvent.setup()
    const { service } = renderFlow()
    const flow = await startFlow(user, '15')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))

    const approval = await within(flow).findByRole('region', { name: /token approval consent/i })
    expect(within(approval).getByTestId('approval-consent-terms')).toHaveTextContent(ACCOUNT_ID)
    expect(within(approval).getByTestId('approval-consent-terms')).toHaveTextContent('sample-spender-1001')
    expect(within(approval).getByTestId('approval-consent-terms')).toHaveTextContent('15000000 base units')

    await user.click(within(approval).getByLabelText(/i consent to this exact token approval/i))
    const write = vi.spyOn(service, 'handleRawRequest')
    await user.click(within(approval).getByRole('button', { name: /approve exact amount/i }))

    await waitFor(() => expect(write).toHaveBeenCalled())
    const request = write.mock.calls[0]![0] as {
      command: string
      args: { operationId: string; approvalConsent: Approval }
    }
    expect(request.command).toBe('approve_operation_token')
    expect(request.args.approvalConsent).toEqual({
      accountId: ACCOUNT_ID,
      spender: SAMPLE_SHIELD_SPENDER,
      assetId: ASSET_ID,
      units: '15000000',
    })
  })
})

describe('Shield spender and allowance binding (T076)', () => {
  it('blocks the approval after a spender change and requires a new review', async () => {
    const user = userEvent.setup()
    const { service } = renderFlow()
    const flow = await startFlow(user, '15')

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))

    const approval = await within(flow).findByRole('region', { name: /token approval consent/i })
    await user.click(within(approval).getByLabelText(/i consent to this exact token approval/i))

    service.setNetworkStatus(SCOPE.chainId, {
      ...SAMPLE_AVAILABLE_NETWORK_STATUS,
      available: true,
      height: '1005',
      shieldSpender: { kind: 'public', chainId: SCOPE.chainId, value: 'sample-spender-rotated' },
      proofResources: [],
    }, { emitRefresh: true })

    await user.click(within(approval).getByRole('button', { name: /approve exact amount/i }))
    const status = await within(flow).findByRole('region', { name: /operation status/i })
    await waitFor(() => {
      expect(within(status).getByTestId('operation-state')).toHaveTextContent('reviewRequired')
    })
    expect(within(approval).getByRole('button', { name: /approve exact amount/i })).toBeDisabled()
    expect(within(status).getByTestId('deposit-transaction-count')).toHaveTextContent('0')
  })
})

describe('Shield approval quote guards (T161)', () => {
  async function prepareApproval(user: ReturnType<typeof userEvent.setup>) {
    const rendered = renderFlow()
    const flow = await startFlow(user, '15')
    const review = await within(flow).findByRole('region', { name: /payment review/i })
    await user.click(within(review).getByLabelText(/i consent to this exact quote/i))
    await user.click(within(flow).getByRole('button', { name: /confirm and create operation/i }))
    const approval = await within(flow).findByRole('region', { name: /token approval consent/i })
    await user.click(within(approval).getByLabelText(/i consent to this exact token approval/i))
    return { ...rendered, flow, approval }
  }

  it('blocks approval locally when the matching quote expires', async () => {
    const user = userEvent.setup()
    const { service, client, approval } = await prepareApproval(user)
    const write = vi.spyOn(client, 'write')

    service.runtime.advanceSeconds(24 * 60 * 60)
    await user.click(within(approval).getByRole('button', { name: /approve exact amount/i }))
    expect(write).not.toHaveBeenCalledWith(
      'approve_operation_token',
      expect.anything(),
      expect.anything(),
    )
  })

  it('blocks approval locally when the current deployment no longer matches the operation quote', async () => {
    const user = userEvent.setup()
    const { client, view, rerender, approval } = await prepareApproval(user)
    const write = vi.spyOn(client, 'write')

    rerender(view('deployment-t161-changed'))
    await waitFor(() => {
      expect(within(approval).getByRole('button', { name: /approve exact amount/i })).toBeDisabled()
    })
    await user.click(within(approval).getByRole('button', { name: /approve exact amount/i }))
    expect(write).not.toHaveBeenCalledWith(
      'approve_operation_token',
      expect.anything(),
      expect.anything(),
    )
  })
})

describe('Shield public balance keying (T076)', () => {
  it('reads the allowance for the current spender only', () => {
    const balances = publicBalances()
    if (!('spender' in balances)) throw new Error('expected spender allowances')
    const spenderKey = spenderAllowanceKey(SAMPLE_SHIELD_SPENDER)
    expect(spenderKey).toBe('1001:sample-spender-1001')
    expect(balances.tokens[0]!.allowance).toBe('10000000')
  })
})

describe('ShieldFlow protected preparation and third-party attribution (T134)', () => {
  it('blocks quoting until protected prepare_shield completes and allows refusal without payment approval', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    service.setCapabilities({
      ...service.getCapabilitiesSnapshot(),
      profile: 'railgun',
      interactions: 'protected',
      publicSigning: 'protected',
      privateSpending: 'protected',
      shieldPreparation: true,
      createSample: false,
      importSample: false,
      createProtected: true,
      restoreProtected: true,
    })
    service.setPublicAccount(SCOPE.walletId, SCOPE.chainId, {
      ...linkedAccount,
      shieldPreparation: 'required',
    })
    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)
    const gates = evaluateCapabilityGates(service.getCapabilitiesSnapshot(), {
      allowSampleInteractions: false,
    })

    render(
      <ShieldFlow
        client={client}
        coordinator={coordinator}
        scope={SCOPE}
        generation={1}
        network={{ ...SAMPLE_NETWORK }}
        gasAsset={{ ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset }}
        assets={assets}
        spender={{ ...SAMPLE_SHIELD_SPENDER }}
        walletAddresses={[{ kind: 'private', applicability: 'universal', value: 'sample-priv-addr-a' }]}
        permissions={new Set(['view', 'shield', 'approve', 'authorize', 'submit', 'cancel', 'prepareShield'])}
        gates={gates}
        locked={false}
        nowMs={() => service.runtime.nowMs()}
      />,
    )

    const prepPanel = await screen.findByTestId('shield-preparation-panel')
    expect(prepPanel).toHaveTextContent('shieldPreparation')
    expect(screen.getByRole('button', { name: /request estimate/i })).toBeDisabled()

    // Refusal approves no payment and creates zero operations.
    const initialOps = service.listOperationRecords().length
    await user.click(within(prepPanel).getByRole('button', { name: /refuse preparation/i }))
    expect(prepPanel).toHaveTextContent(/no payment or approval was authorized/i)
    expect(service.listOperationRecords()).toHaveLength(initialOps)

    // Declined service response keeps preparation required.
    service.setNextShieldPreparationOutcome('declined')
    await user.click(within(prepPanel).getByRole('button', { name: /prepare account for shield/i }))
    await waitFor(() => {
      expect(prepPanel).toHaveTextContent(/declined/i)
    })

    // Successful protected preparation clears the gate and enables protected public signing.
    await user.click(within(prepPanel).getByRole('button', { name: /prepare account for shield/i }))
    await waitFor(() => {
      expect(screen.queryByTestId('shield-preparation-panel')).toBeNull()
    })
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
  })
})

describe('Shield manual private destination scope and contact selection (T142)', () => {
  it('lets manual private destinations select universal versus chain-restricted applicability', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const service = createMockService()
    const gates = gatesFor(service)

    render(
      <ShieldForm
        assets={assets}
        gasAsset={{ ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset }}
        network={{ ...SAMPLE_NETWORK }}
        account={linkedAccount}
        publicBalances={publicBalances()}
        publicBalancesError={null}
        spender={{ ...SAMPLE_SHIELD_SPENDER }}
        walletAddresses={[{ kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' }]}
        permissions={new Set(['view', 'shield'])}
        gates={gates}
        onSubmit={onSubmit}
      />,
    )

    const form = screen.getByRole('region', { name: /shield amount and destination/i })
    await user.type(within(form).getByLabelText('Amount'), '5')
    await user.selectOptions(within(form).getByLabelText('Private destination'), '__manual__')
    await user.type(within(form).getByLabelText(/private destination address/i), '0zk1sample-universal-shield')

    // Select universal applicability explicitly.
    const scopeSelect = within(form).getByLabelText(/address network scope/i)
    await user.selectOptions(scopeSelect, 'universal')
    await user.click(within(form).getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        destination: {
          kind: 'private',
          applicability: 'universal',
          value: '0zk1sample-universal-shield',
        },
      }),
    )

    // Switch back to chain-restricted applicability.
    await user.selectOptions(scopeSelect, 'restricted')
    await user.click(within(form).getByRole('button', { name: /continue to review/i }))
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        destination: {
          kind: 'private',
          applicability: 'restricted',
          chainId: SAMPLE_CHAIN_ID,
          value: '0zk1sample-universal-shield',
        },
      }),
    )
  })

  it('selects only compatible private contact destinations in ShieldFlow and keeps reviewed destinations immutable on contact edit/delete', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)

    // Create a contact with a public address, a universal private address, and a chain-1001 restricted private address.
    const created = await client.createContact(
      {
        context: { walletId: SCOPE.walletId },
        contact: {
          label: 'Shield Recipient',
          destinations: [
            { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-pub-addr-recipient' },
            { kind: 'private', applicability: 'universal', value: '0zk1sample-contact-universal' },
            { kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: '0zk1sample-contact-restricted' },
          ],
        },
      },
      { idempotencyKey: 't142-create-contact' },
    )
    if (!created.ok) throw new Error('Expected contact creation to succeed')

    render(
      <ShieldFlow
        client={client}
        coordinator={coordinator}
        scope={SCOPE}
        generation={1}
        network={{ ...SAMPLE_NETWORK }}
        gasAsset={{ ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset }}
        assets={assets}
        spender={{ ...SAMPLE_SHIELD_SPENDER }}
        walletAddresses={[{ kind: 'private', applicability: 'restricted', chainId: SAMPLE_CHAIN_ID, value: 'sample-priv-addr-a' }]}
        permissions={new Set(['view', 'shield', 'approve', 'authorize', 'submit', 'cancel', 'contacts'])}
        gates={gatesFor(service)}
        locked={false}
        nowMs={() => service.runtime.nowMs()}
      />,
    )

    const flow = await screen.findByRole('region', { name: /shield public tokens/i })
    await waitFor(() => {
      expect(within(flow).getByTestId('shield-account')).toHaveTextContent(ACCOUNT_ID)
    })

    const contactSelect = await within(flow).findByLabelText(/saved contact/i)
    await waitFor(() => expect(contactSelect).toBeEnabled())
    await user.selectOptions(contactSelect, created.result.contactId)

    // Only private destinations (universal + current-chain restricted) are offered; public destination is excluded.
    const destinationSelect = within(flow).getByLabelText(/contact destination/i)
    const optionTexts = within(destinationSelect)
      .getAllByRole('option')
      .map(option => option.textContent ?? '')
    expect(optionTexts).toHaveLength(3)
    expect(optionTexts.some(text => text.includes('sample-pub-addr-recipient'))).toBe(false)
    expect(optionTexts.some(text => text.includes('0zk1sample-contact-universal'))).toBe(true)
    expect(optionTexts.some(text => text.includes('0zk1sample-contact-restricted'))).toBe(true)

    await user.selectOptions(
      destinationSelect,
      'Private universal — 0zk1sample-contact-universal',
    )

    expect(within(flow).getByLabelText(/private destination address/i)).toHaveValue('0zk1sample-contact-universal')
    expect(within(flow).getByLabelText(/address network scope/i)).toHaveValue('universal')

    await user.type(within(flow).getByLabelText('Amount'), '5')
    await user.click(within(flow).getByRole('button', { name: /continue to review/i }))
    await user.click(within(flow).getByRole('button', { name: /request estimate/i }))

    const review = await within(flow).findByRole('region', { name: /payment review/i })
    expect(within(review).getByTestId('payment-destination')).toHaveTextContent('0zk1sample-contact-universal')
    expect(within(review).getByTestId('payment-destination')).toHaveTextContent(/all networks/i)

    // Editing and then deleting the source contact must preserve the copied reviewed destination and consent.
    const updated = await client.updateContact(
      {
        context: { walletId: SCOPE.walletId },
        contactId: created.result.contactId,
        changes: {
          label: 'Shield Recipient Renamed',
          destinations: [
            { kind: 'private', applicability: 'universal', value: '0zk1sample-contact-changed' },
          ],
          revision: created.result.revision,
        },
      },
      { idempotencyKey: 't142-edit-contact' },
    )
    if (!updated.ok) throw new Error('Expected contact update to succeed')

    expect(within(review).getByTestId('payment-destination')).toHaveTextContent('0zk1sample-contact-universal')

    await client.deleteContact(
      {
        context: { walletId: SCOPE.walletId, expectedRevision: updated.result.revision },
        contactId: created.result.contactId,
      },
      { idempotencyKey: 't142-delete-contact' },
    )

    expect(within(review).getByTestId('payment-destination')).toHaveTextContent('0zk1sample-contact-universal')
    expect(within(review).getByLabelText(/i consent to this exact quote/i)).toBeEnabled()
  })
})
