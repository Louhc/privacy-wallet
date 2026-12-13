import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DemoApp as App } from '../../src/app/DemoApp'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_CHAIN_ID,
  SAMPLE_COMMON_PROOF_RESOURCES,
  SAMPLE_GAS_ASSET_ID,
} from '../../src/backend/mock/fixtures/holdings'

describe('Holdings dashboard and readiness components (T044)', () => {
  it('shows 10 tracked versus 6 spendable, reservation explanation, separate public/gas/allowance, and rejects overspend of 7', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const client = createMockClient(service)

    render(
      <App
        client={client}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull()
    })

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    const holdingsRegion = await screen.findByRole('region', { name: /holdings/i })
    const susdRow = within(holdingsRegion).getByTestId(`private-asset-${SAMPLE_ASSET_SUSD.assetId}`)

    // 6 spendable + 2 incoming + 1 pending deposit + 1 reserved = 10 tracked, 6 spendable
    expect(within(susdRow).getByTestId('tracked-balance')).toHaveTextContent('10')
    expect(within(susdRow).getByTestId('spendable-balance')).toHaveTextContent('6')
    expect(within(susdRow).getByTestId('incoming-balance')).toHaveTextContent('2')
    expect(within(susdRow).getByTestId('pending-deposit-balance')).toHaveTextContent('1')
    expect(within(susdRow).getByTestId('reserved-balance')).toHaveTextContent('1')

    // Public balance, gas, and spender allowance remain separate
    const publicRegion = within(holdingsRegion).getByTestId('public-holdings')
    expect(within(publicRegion).getByTestId('gas-balance')).toBeInTheDocument()
    expect(within(publicRegion).getByTestId(`public-allowance-${SAMPLE_ASSET_SUSD.assetId}`)).toHaveTextContent('10')

    // Entering 7 SUSD must be rejected as overspend even though public account has 25 SUSD
    const gateRegion = screen.getByRole('region', { name: /amount readiness check/i })
    const amountInput = within(gateRegion).getByLabelText(/amount/i)
    await user.clear(amountInput)
    await user.type(amountInput, '7')
    expect(within(gateRegion).getByTestId('readiness-gate-status')).toHaveAttribute(
      'data-blocked',
      'true',
    )
    expect(within(gateRegion).getByText(/exceeds spendable/i)).toBeInTheDocument()
  })

  it('distinguishes unavailable balances from zero balances and offers only supported recovery actions', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }

    // Make private balances unavailable (distinct from 0) and disable userPreparation
    service.setPrivateBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      revision: 2n,
      unavailable: true,
      assets: [],
      reservations: [],
    })
    service.setPublicBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      accountId: 'sample-acct-a',
      gas: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '0' },
      tokens: [
        {
          balance: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '0' },
          allowance: '0',
        },
      ],
      revision: 2n,
    })
    const caps = service.getCapabilitiesSnapshot()
    service.setCapabilities({ ...caps, userPreparation: false })
    service.failSync(scope, false)

    const client = createMockClient(service)

    render(
      <App
        client={client}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull()
    })

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    const holdingsRegion = await screen.findByRole('region', { name: /holdings/i })
    expect(within(holdingsRegion).getByTestId('private-balances-unavailable')).toBeInTheDocument()
    expect(within(holdingsRegion).getByTestId('public-holdings')).toHaveTextContent('0')

    // Readiness panel must omit/disable unsupported recovery actions (canRetry=false, userPreparation=false)
    const readinessRegion = screen.getByRole('region', { name: /readiness/i })
    expect(within(readinessRegion).queryByRole('button', { name: /prepare resources/i })).toBeNull()
    const retrySyncBtn = within(readinessRegion).queryByRole('button', { name: /sync/i })
    if (retrySyncBtn) {
      expect(retrySyncBtn).toBeDisabled()
    }
  })
})


describe('RAILGUN holdings and eligibility presentation (T130)', () => {
  it('shows all eligibility reasons, exclusive ineligible totals, and supported recovery despite a ready scan', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const scope = { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID }
    service.setPrivateBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      eligibilityStatus: 'unavailable',
      assets: [{
        assetId: SAMPLE_ASSET_SUSD.assetId,
        spendable: '0',
        incoming: '2000000',
        pendingDeposit: '1000000',
        reserved: '0',
        ineligible: '3000000',
        eligibility: [
          { reason: 'shieldPending', units: '1000000', bucket: 'pendingDeposit' },
          { reason: 'shieldBlocked', units: '1000000', bucket: 'ineligible', unavailableReason: 'policyBlocked' },
          { reason: 'proofSubmitted', units: '1000000', bucket: 'incoming', unavailableReason: 'awaitingExternal' },
          { reason: 'missingInternalProof', units: '1000000', bucket: 'ineligible', recoveryAction: 'retryProofs' },
          { reason: 'missingExternalProof', units: '1000000', bucket: 'ineligible', recoveryAction: 'refreshEligibility', unavailableReason: 'awaitingExternal' },
          { reason: 'unknown', units: '1000000', bucket: 'incoming', recoveryAction: 'refreshEligibility', unavailableReason: 'serviceUnavailable' },
        ],
      }],
      reservations: [],
      revision: 3n,
    })
    service.setSyncState(scope, {
      current: '1000',
      target: '1000',
      stage: 'ready',
      eligibilityStage: 'unavailable',
      supportedActions: ['refreshEligibility', 'retryProofs'],
      canRetry: true,
      unavailableReason: 'serviceUnavailable',
    })
    service.verifyArtifact({
      scope,
      resourceId: SAMPLE_COMMON_PROOF_RESOURCES[0]!.resourceId,
      version: SAMPLE_COMMON_PROOF_RESOURCES[0]!.version,
    })

    render(
      <App
        client={createMockClient(service)}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )
    await waitFor(() => expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull())
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    const holdingsRegion = await screen.findByRole('region', { name: /holdings/i })
    const susdRow = within(holdingsRegion).getByTestId(`private-asset-${SAMPLE_ASSET_SUSD.assetId}`)
    expect(within(susdRow).getByTestId('tracked-balance')).toHaveTextContent('6')
    expect(within(susdRow).getByTestId('spendable-balance')).toHaveTextContent('0')
    expect(within(susdRow).getByTestId('ineligible-balance')).toHaveTextContent('3')
    for (const reason of ['shieldPending', 'shieldBlocked', 'proofSubmitted', 'missingInternalProof', 'missingExternalProof', 'unknown']) {
      expect(within(susdRow).getByTestId(`eligibility-${reason}`)).toBeInTheDocument()
    }

    const readinessRegion = screen.getByRole('region', { name: /readiness/i })
    expect(within(readinessRegion).getByTestId('sync-readiness-status')).toHaveTextContent('ready')
    expect(within(readinessRegion).getByTestId('eligibility-readiness-status')).toHaveTextContent('unavailable')
    expect(within(readinessRegion).getByText(/serviceUnavailable/)).toBeInTheDocument()
    expect(within(readinessRegion).getByRole('button', { name: /refresh eligibility/i })).toBeEnabled()
    expect(within(readinessRegion).getByRole('button', { name: /retry proofs/i })).toBeEnabled()

    const gateRegion = screen.getByRole('region', { name: /amount readiness check/i })
    await user.type(within(gateRegion).getByLabelText(/amount/i), '1')
    expect(within(gateRegion).getByTestId('readiness-gate-status')).toHaveAttribute('data-blocked', 'true')
    expect(within(gateRegion).getByText(/eligibility checks are unavailable/i)).toBeInTheDocument()
    expect(within(gateRegion).getByText(/exceeds spendable/i)).toBeInTheDocument()

    await user.click(within(readinessRegion).getByRole('button', { name: /refresh eligibility/i }))
    await waitFor(() => {
      expect(screen.getByTestId('eligibility-readiness-status')).toHaveTextContent('checking')
    })
  })

  it('shows gas and public tokens without requesting an allowance when no Shield spender is configured', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const status = structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS)
    delete status.shieldSpender
    service.setNetworkStatus(SAMPLE_CHAIN_ID, status)

    render(
      <App
        client={createMockClient(service)}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )
    await waitFor(() => expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull())
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    const publicRegion = await screen.findByTestId('public-holdings')
    expect(within(publicRegion).getByTestId('gas-balance')).toBeInTheDocument()
    expect(within(publicRegion).getByTestId(`public-balance-${SAMPLE_ASSET_SUSD.assetId}`)).toHaveTextContent('25')
    expect(within(publicRegion).getByTestId(`public-allowance-${SAMPLE_ASSET_SUSD.assetId}`)).toHaveTextContent('Not requested')
  })
})

describe('Native gas formatting and equal-symbol token identity display (T143)', () => {
  it('formats native gas using discovery.status.gasAsset and distinguishes equal-symbol ERC-20 tokens by assetId and contract address', async () => {
    const user = userEvent.setup()
    const service = createMockService()

    const usdcA = {
      chainId: SAMPLE_CHAIN_ID,
      assetId: 'asset-usdc-canonical',
      contract: { kind: 'public' as const, chainId: SAMPLE_CHAIN_ID, value: '0xSampleUsdcContractA' },
      symbol: 'USDC',
      decimals: '6',
    }
    const usdcB = {
      chainId: SAMPLE_CHAIN_ID,
      assetId: 'asset-usdc-bridged',
      contract: { kind: 'public' as const, chainId: SAMPLE_CHAIN_ID, value: '0xSampleUsdcContractB' },
      symbol: 'USDC',
      decimals: '6',
    }
    service.setNetworkAssets(SAMPLE_CHAIN_ID, [usdcA, usdcB])
    service.setPublicBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      accountId: 'sample-acct-a',
      gas: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_GAS_ASSET_ID, units: '500000000000000000' },
      tokens: [
        { balance: { chainId: SAMPLE_CHAIN_ID, assetId: usdcA.assetId, units: '12000000' }, allowance: '5000000' },
        { balance: { chainId: SAMPLE_CHAIN_ID, assetId: usdcB.assetId, units: '34000000' }, allowance: '0' },
      ],
      revision: 3n,
    })
    service.setPrivateBalances({
      walletId: SAMPLE_FULL_WALLET_ID,
      chainId: SAMPLE_CHAIN_ID,
      eligibilityStatus: 'ready',
      assets: [
        {
          assetId: usdcA.assetId,
          spendable: '4000000',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
          ineligible: '0',
          eligibility: [],
        },
        {
          assetId: usdcB.assetId,
          spendable: '9000000',
          incoming: '0',
          pendingDeposit: '0',
          reserved: '0',
          ineligible: '0',
          eligibility: [],
        },
      ],
      reservations: [],
      revision: 3n,
    })

    render(
      <App
        client={createMockClient(service)}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )
    await waitFor(() => expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull())
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    const holdingsRegion = await screen.findByRole('region', { name: /holdings/i })
    const publicRegion = within(holdingsRegion).getByTestId('public-holdings')

    // Native gas formatted via discovery.status.gasAsset (0.5 SGAS instead of raw base units).
    expect(within(publicRegion).getByTestId('gas-balance')).toHaveTextContent('0.5 SGAS')
    expect(within(publicRegion).getByTestId('gas-balance')).not.toHaveTextContent('500000000000000000 base units')

    // Equal-symbol tokens display assetId and contract address alongside symbol in public holdings table.
    const publicRowA = within(publicRegion).getByTestId(`public-balance-${usdcA.assetId}`).closest('tr')!
    const publicRowB = within(publicRegion).getByTestId(`public-balance-${usdcB.assetId}`).closest('tr')!
    expect(publicRowA).toHaveTextContent('USDC')
    expect(publicRowA).toHaveTextContent(usdcA.assetId)
    expect(publicRowA).toHaveTextContent(usdcA.contract.value)
    expect(publicRowB).toHaveTextContent('USDC')
    expect(publicRowB).toHaveTextContent(usdcB.assetId)
    expect(publicRowB).toHaveTextContent(usdcB.contract.value)

    // Equal-symbol tokens display assetId and contract address alongside symbol in private holdings table.
    const privateRowA = within(holdingsRegion).getByTestId(`private-asset-${usdcA.assetId}`)
    const privateRowB = within(holdingsRegion).getByTestId(`private-asset-${usdcB.assetId}`)
    expect(privateRowA).toHaveTextContent('USDC')
    expect(privateRowA).toHaveTextContent(usdcA.assetId)
    expect(privateRowA).toHaveTextContent(usdcA.contract.value)
    expect(privateRowB).toHaveTextContent('USDC')
    expect(privateRowB).toHaveTextContent(usdcB.assetId)
    expect(privateRowB).toHaveTextContent(usdcB.contract.value)
  })

  it('rejects unsupported gasAsset decimals (>18) before scaling and renders base units safely', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const status = structuredClone(SAMPLE_AVAILABLE_NETWORK_STATUS)
    status.gasAsset = {
      chainId: SAMPLE_CHAIN_ID,
      assetId: SAMPLE_GAS_ASSET_ID,
      symbol: 'SGAS',
      decimals: '19',
    }
    service.setNetworkStatus(SAMPLE_CHAIN_ID, status)

    render(
      <App
        client={createMockClient(service)}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText: 'Offline demo preview using fictitious sample data only.',
        }}
      />,
    )
    await waitFor(() => expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull())
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))

    const publicRegion = await screen.findByTestId('public-holdings')
    const gasEl = within(publicRegion).getByTestId('gas-balance')
    expect(gasEl).toHaveTextContent('500000000000000000 base units')
    expect(gasEl).toHaveTextContent('SGAS')
    expect(gasEl).toHaveTextContent(/display precision unsupported/i)
  })
})


describe('Artifact unavailable reasons (T154)', () => {
  it('renders and preserves the service-provided unavailable reason', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const requirement = SAMPLE_COMMON_PROOF_RESOURCES[0]!
    const resourceRef = {
      scope: { walletId: SAMPLE_FULL_WALLET_ID, chainId: SAMPLE_CHAIN_ID },
      ...requirement,
    }
    service.setArtifactState(resourceRef, {
      stage: 'failed',
      canRetry: false,
      unavailableReason: 'serviceUnavailable',
    })
    const client = createMockClient(service)
    render(
      <App
        client={client}
        environment={{ label: 'Demo', allowSampleInteractions: true }}
      />,
    )
    await waitFor(() => expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull())
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))
    const readiness = await screen.findByRole('region', { name: /readiness/i })
    expect(within(readiness).getByText(/Resource unavailable reason: serviceUnavailable/i)).toBeInTheDocument()
  })
})
