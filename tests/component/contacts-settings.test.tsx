import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../../src/app/App'
import { createWriteCoordinator, type Contact } from '../../src/backend/client'
import { ContactsPanel } from '../../src/features/contacts/ContactsPanel'
import { ContactForm } from '../../src/features/contacts/ContactForm'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_AVAILABLE_NETWORK_STATUS,
  SAMPLE_NETWORK,
} from '../../src/backend/mock/fixtures/holdings'

async function renderWallet(service = createMockService()) {
  const client = createMockClient(service)
  const user = userEvent.setup()
  render(
    <App
      client={client}
      environment={{ label: 'Demo', allowSampleInteractions: true }}
      nowMs={() => service.runtime.nowMs()}
    />,
  )
  await waitFor(() => expect(document.querySelector('[data-bootstrap-phase="ready"]')).not.toBeNull())
  await user.click(screen.getByRole('button', { name: new RegExp(SAMPLE_FULL_WALLET_ID) }))
  await waitFor(() => expect(screen.getByText('sample-priv-addr-a')).toBeInTheDocument())
  return { client, service, user }
}

async function createDualAddressContact(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Contacts' }))
  await user.click(screen.getByRole('button', { name: /create contact/i }))
  const dialog = screen.getByRole('dialog', { name: /create contact/i })
  await user.type(within(dialog).getByLabelText(/contact label/i), 'Dual address')
  await user.type(within(dialog).getByLabelText(/^public address/i), 'sample-pub-addr-contact')
  await user.type(within(dialog).getByLabelText(/private universal address/i), '0zk1sample-contact-universal')
  await user.type(within(dialog).getByLabelText(/private restricted address/i), '0zk1sample-contact-restricted')
  await user.click(within(dialog).getByRole('button', { name: /save contact/i }))
  await waitFor(() => expect(screen.getByText('Dual address')).toBeInTheDocument())
}

describe('Contact and preference components (T097)', () => {
  it('supports keyboard contact CRUD, destination filtering and stale-edit review', async () => {
    const { service, user } = await renderWallet()
    await createDualAddressContact(user)
    service.preparePrivateSpend({ walletId: SAMPLE_FULL_WALLET_ID, chainId: '1001' })

    await user.click(screen.getByRole('button', { name: 'Payments' }))
    await user.click(screen.getByRole('button', { name: 'Private transfer' }))
    await user.selectOptions(screen.getByLabelText(/saved contact/i), 'Dual address')
    await user.selectOptions(
      screen.getByLabelText(/contact destination/i),
      'Private restricted (chain 1001) — 0zk1sample-contact-restricted',
    )
    expect(screen.getByLabelText(/private destination address/i)).toHaveValue('0zk1sample-contact-restricted')
    expect(screen.getByLabelText(/address network scope/i)).toHaveValue('restricted')
    const options = within(screen.getByLabelText(/contact destination/i)).getAllByRole('option')
    expect(options).toHaveLength(3)
    expect(options.slice(1).every(option => option.textContent?.includes('0zk'))).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Public withdrawal' }))
    await user.selectOptions(screen.getByLabelText(/saved contact/i), 'Dual address')
    const publicOptions = within(screen.getByLabelText(/contact destination/i)).getAllByRole('option')
    expect(publicOptions).toHaveLength(2)
    await user.selectOptions(
      screen.getByLabelText(/contact destination/i),
      'Public (chain 1001) — sample-pub-addr-contact',
    )
    expect(screen.getByLabelText(/public destination address/i)).toHaveValue('sample-pub-addr-contact')

    await user.click(screen.getByRole('button', { name: 'Contacts' }))
    await user.click(screen.getByRole('button', { name: /edit dual address/i }))
    const edit = screen.getByRole('dialog', { name: /edit contact/i })
    await user.clear(within(edit).getByLabelText(/contact label/i))
    await user.type(within(edit).getByLabelText(/contact label/i), 'Edited locally')
    const list = await createMockClient(service).listContacts({
      context: { walletId: SAMPLE_FULL_WALLET_ID }, page: { limit: 1 },
    })
    if (!list.ok) throw new Error('Expected contact')
    await createMockClient(service).updateContact(
      {
        context: { walletId: SAMPLE_FULL_WALLET_ID },
        contactId: list.result.items[0]!.contactId,
        changes: {
          label: 'Changed elsewhere',
          destinations: list.result.items[0]!.destinations,
          revision: list.result.items[0]!.revision,
        },
      },
      { idempotencyKey: 'component-external-edit' },
    )
    await user.click(within(edit).getByRole('button', { name: /save contact/i }))
    expect(await screen.findByText(/contact changed or has a revision conflict/i)).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: /edit contact/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /reload contact/i }))
    await waitFor(() => expect(screen.getByDisplayValue('Changed elsewhere')).toBeInTheDocument())
  })

  it('preserves a copied reviewed destination after contact edit and deletion', async () => {
    const { service, user } = await renderWallet()
    await createDualAddressContact(user)
    service.preparePrivateSpend({ walletId: SAMPLE_FULL_WALLET_ID, chainId: '1001' })
    await user.click(screen.getByRole('button', { name: 'Payments' }))
    await user.click(screen.getByRole('button', { name: 'Private transfer' }))
    await user.selectOptions(screen.getByLabelText(/saved contact/i), 'Dual address')
    await user.selectOptions(
      screen.getByLabelText(/contact destination/i),
      'Private restricted (chain 1001) — 0zk1sample-contact-restricted',
    )
    await user.selectOptions(screen.getByLabelText('Submission method', { exact: true }), 'selfRelay')
    await user.selectOptions(screen.getByLabelText('Asset', { exact: true }), 'asset-susd')
    await user.type(screen.getByLabelText('Amount', { exact: true }), '1')
    expect(screen.getByRole('button', { name: /continue to review/i })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /continue to review/i }))
    expect(screen.getByRole('button', { name: /request estimate/i })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /request estimate/i }))
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /payment review/i })).toBeInTheDocument()
    })
    const review = screen.getByRole('region', { name: /payment review/i })
    expect(review).toHaveTextContent('0zk1sample-contact-restricted')

    const list = await createMockClient(service).listContacts({
      context: { walletId: SAMPLE_FULL_WALLET_ID }, page: { limit: 1 },
    })
    if (!list.ok) throw new Error('Expected contact')
    await createMockClient(service).deleteContact(
      {
        context: {
          walletId: SAMPLE_FULL_WALLET_ID,
          expectedRevision: list.result.items[0]!.revision,
        },
        contactId: list.result.items[0]!.contactId,
      },
      { idempotencyKey: 'component-delete-reviewed-contact' },
    )
    expect(review).toHaveTextContent('0zk1sample-contact-restricted')
    expect(within(review).getByLabelText(/i consent to this exact quote/i)).toBeEnabled()
  })

  it('shows confirmed preferences, preserves values after rejection and applies service-clock auto-lock', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const { user } = await renderWallet(service)
    await user.click(screen.getByRole('button', { name: 'Preferences' }))
    const preferences = screen.getByRole('region', { name: /wallet preferences/i })
    await user.clear(within(preferences).getByLabelText(/automatic lock/i))
    await user.type(within(preferences).getByLabelText(/automatic lock/i), '2')
    await user.selectOptions(within(preferences).getByLabelText(/preferred submission/i), 'selfRelay')
    await user.click(within(preferences).getByRole('button', { name: /save preferences/i }))
    await within(preferences).findByText(/preferences saved/i)

    await user.click(screen.getByRole('button', { name: 'Payments' }))
    await user.click(screen.getByRole('button', { name: 'Private transfer' }))
    expect(screen.getByLabelText('Submission method', { exact: true })).toHaveValue('selfRelay')
    await user.click(screen.getByRole('button', { name: 'Preferences' }))
    const confirmedPreferences = screen.getByRole('region', { name: /wallet preferences/i })

    service.setCapabilities({ ...service.getCapabilitiesSnapshot(), methods: ['broadcaster'] })
    await user.selectOptions(within(confirmedPreferences).getByLabelText(/preferred submission/i), 'selfRelay')
    await user.click(within(confirmedPreferences).getByRole('button', { name: /save preferences/i }))
    expect(await within(confirmedPreferences).findByText(/preference update rejected or unavailable/i)).toBeInTheDocument()
    expect(within(confirmedPreferences).getByLabelText(/preferred submission/i)).toHaveValue('selfRelay')

    runtime.advanceSeconds(3)
    await waitFor(() => expect(screen.queryByRole('region', { name: /wallet preferences/i })).not.toBeInTheDocument())
  })
})

describe('Chain-scoped ContactForm editing (T145)', () => {
  it('scopes public and restricted private inputs to the active chainId and preserves destinations on other networks', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const multiChainContact: Contact = {
      contactId: 'contact-multi-1',
      label: 'Cross-Network Partner',
      destinations: [
        { kind: 'public', chainId: '2002', value: '0xOtherChainPublic' },
        { kind: 'private', applicability: 'restricted', chainId: '2002', value: '0zk1OtherChainRestricted' },
        { kind: 'private', applicability: 'universal', value: '0zk1SharedUniversal' },
      ],
      revision: '4',
    }

    const { rerender } = render(
      <ContactForm
        contact={multiChainContact}
        chainId="1001"
        pending={false}
        error={null}
        conflict={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
        onReload={vi.fn()}
      />,
    )

    // Chain 1001 fields must NOT load chain 2002 destinations.
    expect(screen.getByLabelText(/^public address/i)).toHaveValue('')
    expect(screen.getByLabelText(/private restricted address/i)).toHaveValue('')
    expect(screen.getByLabelText(/private universal address/i)).toHaveValue('0zk1SharedUniversal')

    // Editing the label and adding a chain 1001 public address preserves all chain 2002 destinations untouched.
    const labelInput = screen.getByLabelText(/contact label/i)
    await user.clear(labelInput)
    await user.type(labelInput, 'Cross-Network Updated')
    await user.type(screen.getByLabelText(/^public address/i), '0xChain1001Public')
    await user.click(screen.getByRole('button', { name: /save contact/i }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenLastCalledWith({
      label: 'Cross-Network Updated',
      revision: '4',
      destinations: expect.arrayContaining([
        { kind: 'public', chainId: '1001', value: '0xChain1001Public' },
        { kind: 'private', applicability: 'universal', value: '0zk1SharedUniversal' },
        { kind: 'public', chainId: '2002', value: '0xOtherChainPublic' },
        { kind: 'private', applicability: 'restricted', chainId: '2002', value: '0zk1OtherChainRestricted' },
      ]),
    })
    expect(onSubmit.mock.calls[0]![0].destinations).toHaveLength(4)

    // Clearing all chain 1001 and universal inputs still succeeds when other-network destinations remain preserved.
    await user.clear(screen.getByLabelText(/^public address/i))
    await user.clear(screen.getByLabelText(/private universal address/i))
    await user.click(screen.getByRole('button', { name: /save contact/i }))
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(onSubmit).toHaveBeenLastCalledWith({
      label: 'Cross-Network Updated',
      revision: '4',
      destinations: [
        { kind: 'public', chainId: '2002', value: '0xOtherChainPublic' },
        { kind: 'private', applicability: 'restricted', chainId: '2002', value: '0zk1OtherChainRestricted' },
      ],
    })

    // Switching active chainId to 2002 loads chain 2002 destinations into the editable fields.
    rerender(
      <ContactForm
        contact={multiChainContact}
        chainId="2002"
        pending={false}
        error={null}
        conflict={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
        onReload={vi.fn()}
      />,
    )
    expect(screen.getByLabelText(/^public address/i)).toHaveValue('0xOtherChainPublic')
    expect(screen.getByLabelText(/private restricted address/i)).toHaveValue('0zk1OtherChainRestricted')
    expect(screen.getByLabelText(/private universal address/i)).toHaveValue('0zk1SharedUniversal')
  })
})


describe('Confirmed network preferences and settings refresh (T152)', () => {
  it('applies the confirmed network on wallet selection and reloads settings notices', async () => {
    const service = createMockService()
    service.setNetworkRecord({
      network: { ...SAMPLE_NETWORK, chainId: '2002', label: 'Second sample network' },
      status: {
        ...SAMPLE_AVAILABLE_NETWORK_STATUS,
        chainId: '2002',
        deploymentId: 'sample-railgun-deployment-2002',
        gasAsset: { ...SAMPLE_AVAILABLE_NETWORK_STATUS.gasAsset, chainId: '2002' },
        shieldSpender: { kind: 'public', chainId: '2002', value: 'sample-spender-2002' },
      },
      assets: [{
        ...SAMPLE_ASSET_SUSD,
        chainId: '2002',
        contract: { kind: 'public', chainId: '2002', value: 'sample-contract-2002' },
      }],
    })
    service.setCapabilities({
      ...service.getCapabilitiesSnapshot(),
      networks: ['1001', '2002'],
    })
    const client = createMockClient(service)
    const current = await client.getSettings({ context: { walletId: SAMPLE_FULL_WALLET_ID } })
    expect(current.ok).toBe(true)
    if (!current.ok) return
    const updated = await client.updateSettings({
      context: { walletId: SAMPLE_FULL_WALLET_ID },
      changes: { ...current.result, network: '2002' },
    }, { idempotencyKey: 'settings-confirmed-network-2002' })
    expect(updated.ok).toBe(true)

    const rendered = await renderWallet(service)
    await rendered.user.click(screen.getByRole('button', { name: 'Preferences' }))
    await waitFor(() => expect(screen.getByLabelText('Network')).toHaveValue('2002'))

    const latest = await client.getSettings({ context: { walletId: SAMPLE_FULL_WALLET_ID } })
    expect(latest.ok).toBe(true)
    if (!latest.ok) return
    await client.updateSettings({
      context: { walletId: SAMPLE_FULL_WALLET_ID },
      changes: { ...latest.result, autoLockSeconds: '902' },
    }, { idempotencyKey: 'settings-refresh-notice-902' })
    await waitFor(() => expect(screen.getByLabelText(/automatic lock/i)).toHaveValue('902'))
  })
})


describe('Contacts pagination and availability convergence (T153)', () => {
  it('disables creation while contacts are unavailable', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    runtime.scheduleFault({ command: 'list_contacts', kind: 'drop' })
    render(
      <ContactsPanel
        client={client}
        coordinator={createWriteCoordinator(client)}
        walletId={SAMPLE_FULL_WALLET_ID}
        chainId="1001"
      />,
    )
    await screen.findByText('Contacts unavailable')
    expect(screen.getByRole('button', { name: 'Create contact' })).toBeDisabled()
  })

  it('reloads an edited contact beyond page one without corrupting the remaining cursor', async () => {
    const user = userEvent.setup()
    const service = createMockService()
    const client = createMockClient(service)
    let target: Contact | null = null
    for (let index = 0; index < 51; index += 1) {
      const reply = await client.createContact({
        context: { walletId: SAMPLE_FULL_WALLET_ID },
        contact: {
          label: `Contact ${String(index).padStart(2, '0')}`,
          destinations: [{ kind: 'public', chainId: '1001', value: `sample-pub-addr-contact-${index}` }],
        },
      }, { idempotencyKey: `contact-page-${index}` })
      expect(reply.ok).toBe(true)
      if (reply.ok && index === 20) target = reply.result
    }
    expect(target).not.toBeNull()
    if (!target) return
    const stale: Contact = target

    render(
      <ContactsPanel
        client={client}
        coordinator={createWriteCoordinator(client)}
        walletId={SAMPLE_FULL_WALLET_ID}
        chainId="1001"
      />,
    )
    await screen.findByText('Contact 00')
    await user.click(screen.getByRole('button', { name: 'Load more contacts' }))
    await screen.findByText('Contact 20')

    const external = await client.updateContact({
      context: { walletId: SAMPLE_FULL_WALLET_ID },
      contactId: stale.contactId,
      changes: {
        label: 'Contact 20 externally updated',
        destinations: stale.destinations,
        revision: stale.revision,
      },
    }, { idempotencyKey: 'contact-page-external-update' })
    expect(external.ok).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Edit Contact 20' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit contact' })
    await user.clear(within(dialog).getByLabelText(/contact label/i))
    await user.type(within(dialog).getByLabelText(/contact label/i), 'Stale local edit')
    await user.click(within(dialog).getByRole('button', { name: 'Save contact' }))
    await user.click(await within(dialog).findByRole('button', { name: 'Reload contact' }))
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/contact label/i)).toHaveValue('Contact 20 externally updated')
    })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'Load more contacts' }))
    await screen.findByText('Contact 50')
    expect(screen.queryByRole('button', { name: 'Load more contacts' })).toBeNull()
  })
})
