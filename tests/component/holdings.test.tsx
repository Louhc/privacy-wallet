import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../../src/app/App'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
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
