import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../../src/app/App'
import { DemoApp } from '../../src/app/DemoApp'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createNativeClient } from '../../src/backend/native/client'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'
import { SAMPLE_CHAIN_ID } from '../../src/backend/mock/fixtures/holdings'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function enableProtectedInteractions(
  service: ReturnType<typeof createMockService>,
  networks: string[] = [],
): void {
  service.setCapabilities({
    ...service.getCapabilitiesSnapshot(),
    profile: 'railgun',
    networks,
    actions: ['view', 'receive', 'selectAccount'],
    methods: [],
    interactions: 'protected',
    publicSigning: 'protected',
    privateSpending: 'protected',
    createSample: false,
    importSample: false,
    createProtected: true,
    restoreProtected: true,
  })
}

function renderProtectedApp(client: ReturnType<typeof createMockClient>): void {
  render(
    <App
      client={client}
      environment={{
        label: 'Desktop',
        allowSampleInteractions: false,
      }}
    />,
  )
}

async function waitForProtectedApp(): Promise<void> {
  await waitFor(() => {
    expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull()
  })
}

describe('Wallet lifecycle components (T031)', () => {
  it('offers visibly labelled sample-only onboarding with full/view-only choices and zero secret inputs', async () => {
    const user = userEvent.setup()
    const service = createMockService({ seed: { wallets: [] } })
    const client = createMockClient(service)

    render(
      <DemoApp
        client={client}
        environment={{
          label: 'Demo Preview',
          allowSampleInteractions: true,
          demoBannerText:
            'Offline demo preview using fictitious sample data only. No real keys, signing, proofs, or funds.',
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull()
    })

    // Demo banner visible; zero password/secret inputs anywhere
    expect(document.querySelector('[data-demo-banner="true"]')).not.toBeNull()
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0)
    expect(screen.queryByLabelText(/recovery phrase|mnemonic|seed phrase|private key/i)).toBeNull()

    // Create full sample wallet
    const createSection = screen.getByRole('region', { name: /create sample wallet/i })
    await user.selectOptions(
      within(createSection).getByLabelText(/sample profile/i),
      'sampleA',
    )
    await user.selectOptions(
      within(createSection).getByLabelText(/wallet type/i),
      'full',
    )
    await user.click(within(createSection).getByRole('button', { name: /create sample wallet/i }))

    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-a')).toBeInTheDocument()
    })

    // Import view-only sample wallet
    const importSection = screen.getByRole('region', { name: /import sample wallet/i })
    await user.selectOptions(
      within(importSection).getByLabelText(/sample profile/i),
      'sampleB',
    )
    await user.selectOptions(
      within(importSection).getByLabelText(/wallet type/i),
      'viewOnly',
    )
    await user.click(within(importSection).getByRole('button', { name: /import sample wallet/i }))

    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-b')).toBeInTheDocument()
    })
    // Prior wallet's private address disappeared
    expect(screen.queryByText('sample-priv-addr-a')).not.toBeInTheDocument()
  })

  it('clears private content immediately when switching wallets and derives action visibility solely from backend permissions', async () => {
    const user = userEvent.setup()
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    // Grant shield to view-only wallet and revoke transfer from full wallet to prove walletType never grants authority
    service.setWalletPermissions(SAMPLE_FULL_WALLET_ID, ['view', 'sync'])
    service.setWalletPermissions(SAMPLE_VIEW_ONLY_WALLET_ID, ['view', 'shield', 'sync'])

    const client = createMockClient(service)

    render(
      <DemoApp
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

    // Select full wallet
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))
    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-a')).toBeInTheDocument()
    })

    // Full wallet has transfer revoked -> Payments nav / transfer action disabled
    const permissionsRegion = screen.getByRole('region', { name: /current wallet permissions/i })
    expect(within(permissionsRegion).getByTestId('action-perm-transfer')).toHaveAttribute(
      'data-permitted',
      'false',
    )
    expect(within(permissionsRegion).getByTestId('action-perm-shield')).toHaveAttribute(
      'data-permitted',
      'false',
    )
    expect(screen.getByRole('button', { name: 'Payments' })).toBeDisabled()

    // Delay get_wallet for wallet B to verify immediate masking before response arrives
    runtime.scheduleFault({ command: 'get_wallet', kind: 'delay', releaseOnManual: true })
    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_VIEW_ONLY_WALLET_ID) }))

    // Wallet A private address disappears IMMEDIATELY while wallet B read is still in flight
    expect(screen.queryByText('sample-priv-addr-a')).not.toBeInTheDocument()

    runtime.releaseNextDelayed()

    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-b')).toBeInTheDocument()
    })
    // View-only wallet was granted shield by backend -> shield permitted, transfer denied
    const updatedPermissions = screen.getByRole('region', { name: /current wallet permissions/i })
    expect(within(updatedPermissions).getByTestId('action-perm-shield')).toHaveAttribute(
      'data-permitted',
      'true',
    )
    expect(within(updatedPermissions).getByTestId('action-perm-transfer')).toHaveAttribute(
      'data-permitted',
      'false',
    )
    expect(screen.getByRole('button', { name: 'Payments' })).toBeEnabled()
  })

  it('masks immediately on manual lock, blocks continuation, does not restore drafts on unlock, and keeps errors sentinel-safe', async () => {
    const user = userEvent.setup()
    const sentinel = 'FICTITIOUS_SENTINEL_NOTE_8842'
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    render(
      <DemoApp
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
    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-a')).toBeInTheDocument()
    })

    // Confirm unspecified rehearsal draft input is removed (T124); use real holdings amount input
    expect(screen.queryByLabelText(/rehearsal draft note/i)).toBeNull()
    const amountInput = await screen.findByLabelText(/^amount$/i)
    await user.type(amountInput, sentinel)
    expect(amountInput).toHaveValue(sentinel)

    // Trigger a malformed/transport error on lock -> must stay masked, require fresh read, and never leak sentinel
    runtime.scheduleFault({
      command: 'lock_wallet',
      kind: 'malformed',
      payload: { bad: sentinel },
    })
    await user.click(screen.getByRole('button', { name: /^lock wallet$/i }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /check lock state/i })).toBeInTheDocument()
    })
    expect(screen.queryByText('sample-priv-addr-a')).not.toBeInTheDocument()
    expect(document.body.textContent ?? '').not.toContain(sentinel)
    // Dependent actions blocked while lock status is ambiguous
    expect(screen.getByRole('button', { name: 'Payments' })).toBeDisabled()

    // Reconcile lock state reads fresh state, then perform confirmed lock + unlock
    await user.click(screen.getByRole('button', { name: /check lock state/i }))
    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-a')).toBeInTheDocument()
    })
    // Real form input was cleared on lock and NOT restored!
    expect(await screen.findByLabelText(/^amount$/i)).toHaveValue('')

    // Confirmed manual lock and sample unlock also clear real form input
    await user.type(screen.getByLabelText(/^amount$/i), sentinel)
    await user.click(screen.getByRole('button', { name: /^lock wallet$/i }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /unlock sample wallet/i })).toBeInTheDocument()
    })
    expect(screen.queryByText('sample-priv-addr-a')).not.toBeInTheDocument()
    expect(document.body.textContent ?? '').not.toContain(sentinel)

    await user.click(screen.getByRole('button', { name: /unlock sample wallet/i }))
    await waitFor(() => {
      expect(screen.getByText('sample-priv-addr-a')).toBeInTheDocument()
    })
    // Fresh unlock state never restores prior form input
    expect(await screen.findByLabelText(/^amount$/i)).toHaveValue('')
    expect(document.body.textContent ?? '').not.toContain(sentinel)
  })

  it('renders NativeUnavailable with recovery guidance and zero demo wallet controls when native service is missing or incompatible', async () => {
    const missingClient = createNativeClient({
      transport: {
        isAvailable: () => false,
        invoke: async () => ({}),
        createProgressChannel: () => ({ handle: null, dispose: () => {} }),
        listenRefresh: async () => () => {},
      },
    })

    const { unmount } = render(
      <App
        client={missingClient}
        environment={{
          label: 'Desktop',
          allowSampleInteractions: false,
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="unavailable"]')).not.toBeNull()
    })

    expect(screen.getByTestId('native-unavailable')).toBeInTheDocument()
    expect(screen.getByText(/no demo fallback/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry connection/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Overview' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Payments' })).toBeDisabled()
    unmount()

    // Incompatible version
    const incompatibleClient = createNativeClient({
      transport: {
        isAvailable: () => true,
        invoke: async (_cmd, payload) => ({
          kind: 'success',
          version: '0.1.0',
          command: payload.request.command,
          requestId: payload.request.requestId,
          result: { status: 'ready' },
        }),
        createProgressChannel: () => ({ handle: null, dispose: () => {} }),
        listenRefresh: async () => () => {},
      },
    })

    render(
      <App
        client={incompatibleClient}
        environment={{
          label: 'Desktop',
          allowSampleInteractions: false,
        }}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="incompatible"]')).not.toBeNull()
    })
    expect(screen.getByTestId('native-unavailable')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /incompatible wallet service/i }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
  })

  it('rejects simulated or sample authority in desktop mode as incompatible with zero working actions (T138)', async () => {
    const sampleService = createMockService()
    renderProtectedApp(createMockClient(sampleService))

    await waitFor(() => {
      expect(document.querySelector('[data-bootstrap-phase="incompatible"]')).not.toBeNull()
    })
    expect(screen.getByTestId('native-unavailable')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /desktop service requires protected authority/i }),
    ).toBeInTheDocument()
    expect(screen.getByText(/simulated or sample authority/i)).toBeInTheDocument()
    expect(screen.queryByText(/does not match required IPC contract version/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Overview' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Payments' })).toBeDisabled()
  })
})

describe('Protected desktop lifecycle (T128)', () => {
  it('creates and restores protected full/view-only wallets without sample controls or secret fields', async () => {
    const user = userEvent.setup()
    const service = createMockService({ seed: { wallets: [], networks: [] } })
    enableProtectedInteractions(service)
    renderProtectedApp(createMockClient(service))
    await waitForProtectedApp()

    await user.click(screen.getByRole('button', { name: 'Create wallet with service' }))
    await screen.findByRole('heading', { name: 'Active wallet: protected-wallet-1' })

    await user.selectOptions(screen.getByLabelText('Restore wallet type'), 'full')
    await user.click(screen.getByRole('button', { name: 'Restore wallet with service' }))
    await screen.findByRole('heading', { name: 'Active wallet: protected-wallet-2' })

    await user.selectOptions(screen.getByLabelText('Restore wallet type'), 'viewOnly')
    await user.click(screen.getByRole('button', { name: 'Restore wallet with service' }))
    await screen.findByRole('heading', { name: 'Active wallet: protected-wallet-3' })

    expect(service.getWalletRecord('protected-wallet-1')?.walletType).toBe('full')
    expect(service.getWalletRecord('protected-wallet-2')?.walletType).toBe('full')
    expect(service.getWalletRecord('protected-wallet-3')?.walletType).toBe('viewOnly')
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0)
    expect(screen.queryByLabelText(/recovery phrase|mnemonic|seed phrase|private key/i)).toBeNull()
  })

  it('selects and removes accounts with fresh reads, copies receive addresses, and keeps signer authority separate', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    enableProtectedInteractions(service, [SAMPLE_CHAIN_ID])
    service.setWalletPermissions(SAMPLE_VIEW_ONLY_WALLET_ID, ['view', 'receive', 'selectAccount'])
    const wallet = service.getWalletRecord(SAMPLE_VIEW_ONLY_WALLET_ID)
    if (!wallet) throw new Error('Missing view-only fixture.')
    wallet.accountId = 'sample-acct-b'
    service.setWalletRecord(wallet)
    service.setPublicAccount(SAMPLE_VIEW_ONLY_WALLET_ID, SAMPLE_CHAIN_ID, {
      kind: 'linked',
      accountId: 'sample-acct-b',
      address: { kind: 'public', chainId: SAMPLE_CHAIN_ID, value: 'sample-public-b' },
      signerAvailable: true,
      shieldPreparation: 'notRequired',
    })
    const client = createMockClient(service)
    const accountRead = vi.spyOn(client, 'getPublicAccount')
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderProtectedApp(client)
    await waitForProtectedApp()

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_VIEW_ONLY_WALLET_ID) }))
    const accountRegion = await screen.findByRole('region', { name: 'Public funding account' })
    expect(within(accountRegion).getByText('sample-acct-b')).toBeInTheDocument()
    expect(within(accountRegion).getByText(/signer available/i)).toBeInTheDocument()
    expect(screen.getByTestId('action-perm-transfer')).toHaveAttribute('data-permitted', 'false')
    expect(screen.getByRole('button', { name: 'Payments' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Copy universal private address' }))
    expect(writeText).toHaveBeenCalledWith('sample-priv-addr-b')

    const readsBeforeSelection = accountRead.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Change public account' }))
    await waitFor(() => {
      expect(within(accountRegion).getByText('sample-acct-b-selected')).toBeInTheDocument()
    })
    expect(accountRead.mock.calls.length).toBeGreaterThan(readsBeforeSelection)

    await user.click(screen.getByRole('button', { name: 'Disconnect public account' }))
    await waitFor(() => {
      expect(
        within(screen.getByRole('region', { name: 'Public funding account' })).getByText(
          /no public account linked/i,
        ),
      ).toBeInTheDocument()
    })
    expect(screen.getByText('sample-priv-addr-b')).toBeInTheDocument()

    service.setWalletPermissions(SAMPLE_VIEW_ONLY_WALLET_ID, ['view'], { emitRefresh: true })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /copy .* private address/i })).toBeNull()
      expect(screen.queryByRole('button', { name: /public account/i })).toBeNull()
    })
    expect(screen.getByRole('region', { name: 'Receive private funds' })).toBeInTheDocument()

    service.setWalletPermissions(SAMPLE_VIEW_ONLY_WALLET_ID, [], { emitRefresh: true })
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Receive private funds' })).toBeNull()
    })
  })

  it('handles declined and interrupted protected unlock without exposing private state', async () => {
    const user = userEvent.setup()
    const service = createMockService({ seed: { networks: [] } })
    enableProtectedInteractions(service)
    const locked = service.getWalletRecord(SAMPLE_VIEW_ONLY_WALLET_ID)
    if (!locked) throw new Error('Missing view-only fixture.')
    locked.locked = true
    locked.revision += 1n
    service.setWalletRecord(locked)
    let unlockAttempts = 0
    service.registerHandler('unlock_wallet', () => {
      unlockAttempts += 1
      if (unlockAttempts === 1) {
        return { code: 'declined', message: 'unlock', retry: 'never' }
      }
      if (unlockAttempts === 2) {
        return { code: 'interrupted', message: 'refresh', retry: 'readAgain' }
      }
      const current = service.getWalletRecord(SAMPLE_VIEW_ONLY_WALLET_ID)
      if (!current) throw new Error('Missing view-only fixture.')
      current.locked = false
      current.revision += 1n
      service.setWalletRecord(current)
      return {
        kind: 'unlocked',
        walletId: current.walletId,
        walletType: current.walletType,
        allowed: current.allowed,
        addresses: current.addresses,
        revision: current.revision.toString(),
      }
    })
    renderProtectedApp(createMockClient(service))
    await waitForProtectedApp()

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_VIEW_ONLY_WALLET_ID) }))
    await user.click(screen.getByRole('button', { name: 'Unlock wallet with service' }))
    await waitFor(() => expect(unlockAttempts).toBe(1))
    await screen.findByText(/protected unlock was declined/i)
    expect(screen.queryByText('sample-priv-addr-b')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Unlock wallet with service' }))
    await waitFor(() => expect(unlockAttempts).toBe(2))
    await screen.findByText(/protected unlock was interrupted/i)
    expect(screen.queryByText('sample-priv-addr-b')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Unlock wallet with service' }))
    await screen.findByText('sample-priv-addr-b')
  })

  it('rejects a stale protected create callback after a wallet switch', async () => {
    const user = userEvent.setup()
    const runtime = createMockRuntime()
    const service = createMockService({ runtime, seed: { networks: [] } })
    enableProtectedInteractions(service)
    renderProtectedApp(createMockClient(service))
    await waitForProtectedApp()

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))
    await screen.findByRole('heading', { name: new RegExp(`Active wallet: ${SAMPLE_FULL_WALLET_ID}`) })
    runtime.scheduleFault({ command: 'create_wallet', kind: 'delay', releaseOnManual: true })
    await user.click(screen.getByRole('button', { name: 'Create wallet with service' }))
    await waitFor(() => expect(runtime.pendingDelayedCount()).toBe(1))

    await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_VIEW_ONLY_WALLET_ID) }))
    await screen.findByRole('heading', { name: new RegExp(`Active wallet: ${SAMPLE_VIEW_ONLY_WALLET_ID}`) })
    await act(async () => {
      runtime.releaseNextDelayed()
      await Promise.resolve()
    })
    await waitFor(() => expect(service.getWalletRecord('protected-wallet-1')).toBeDefined())
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })

    expect(
      screen.getByRole('heading', { name: new RegExp(`Active wallet: ${SAMPLE_VIEW_ONLY_WALLET_ID}`) }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Active wallet: protected-wallet-1/ })).toBeNull()
  })
})
