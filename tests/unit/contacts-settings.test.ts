import { describe, expect, it } from 'vitest'
import { createWriteCoordinator, type Destination } from '../../src/backend/client'
import { createPreferencesController } from '../../src/session/preferences'
import { createInitialSessionState, sessionReducer } from '../../src/session/reducer'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'

const context = { walletId: SAMPLE_FULL_WALLET_ID }
const publicDestination: Destination = {
  kind: 'public',
  chainId: '1001',
  value: 'sample-pub-addr-contact',
}
const universalDestination: Destination = {
  kind: 'private',
  applicability: 'universal',
  value: '0zk1sample-contact-universal',
}
const restrictedDestination: Destination = {
  kind: 'private',
  applicability: 'restricted',
  chainId: '1001',
  value: '0zk1sample-contact-restricted',
}

describe('Contacts and settings service (T096)', () => {
  it('validates labels, typed destinations, applicability and wallet ownership', async () => {
    const service = createMockService()
    const client = createMockClient(service)

    const blank = await client.createContact(
      { context, contact: { label: '   ', destinations: [publicDestination] } },
      { idempotencyKey: 'contact-blank' },
    )
    expect(blank.ok).toBe(false)

    const duplicate = await client.createContact(
      {
        context,
        contact: { label: 'Duplicate', destinations: [publicDestination, { ...publicDestination }] },
      },
      { idempotencyKey: 'contact-duplicate' },
    )
    expect(duplicate.ok).toBe(false)

    const malformed = await client.createContact(
      {
        context,
        contact: {
          label: 'Malformed',
          destinations: [{ kind: 'private', applicability: 'universal', value: 'not-an-address' }],
        },
      },
      { idempotencyKey: 'contact-malformed' },
    )
    expect(malformed.ok).toBe(false)

    const wrongNetwork = await client.createContact(
      {
        context,
        contact: {
          label: 'Wrong network',
          destinations: [{
            kind: 'private',
            applicability: 'restricted',
            chainId: '1002',
            value: '0zk1sample-contact-other-network',
          }],
        },
      },
      { idempotencyKey: 'contact-wrong-network' },
    )
    expect(wrongNetwork.ok).toBe(false)

    const created = await client.createContact(
      {
        context,
        contact: {
          label: 'Dual address',
          destinations: [publicDestination, universalDestination, restrictedDestination],
        },
      },
      { idempotencyKey: 'contact-create' },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error('Expected contact creation')
    expect(created.result.revision).toBe('1')
    expect(created.result.destinations).toEqual([
      publicDestination,
      universalDestination,
      restrictedDestination,
    ])

    const own = await client.listContacts({ context, page: { limit: 50 } })
    const otherWallet = await client.listContacts({
      context: { walletId: SAMPLE_VIEW_ONLY_WALLET_ID },
      page: { limit: 50 },
    })
    const otherCaller = createMockClient(service, { callerId: 'other-caller' })
    const denied = await otherCaller.listContacts({ context, page: { limit: 50 } })
    expect(own.ok && own.result.items.map(item => item.contactId)).toEqual([created.result.contactId])
    expect(otherWallet.ok && otherWallet.result.items).toEqual([])
    expect(denied.ok).toBe(false)
  })

  it('requires current revisions, replaces all editable values and preserves records on conflicts', async () => {
    const client = createMockClient(createMockService())
    const created = await client.createContact(
      { context, contact: { label: 'Before', destinations: [publicDestination, universalDestination] } },
      { idempotencyKey: 'contact-revisions-create' },
    )
    if (!created.ok) throw new Error('Expected contact creation')

    const updated = await client.updateContact(
      {
        context,
        contactId: created.result.contactId,
        changes: { label: 'After', destinations: [restrictedDestination], revision: '1' },
      },
      { idempotencyKey: 'contact-revisions-update' },
    )
    expect(updated.ok).toBe(true)
    if (!updated.ok) throw new Error('Expected contact update')
    expect(updated.result).toEqual({
      contactId: created.result.contactId,
      label: 'After',
      destinations: [restrictedDestination],
      revision: '2',
    })

    const stale = await client.updateContact(
      {
        context,
        contactId: created.result.contactId,
        changes: { label: 'Stale edit', destinations: [publicDestination], revision: '1' },
      },
      { idempotencyKey: 'contact-revisions-stale' },
    )
    expect(stale.ok).toBe(false)
    if (!stale.ok) expect(stale.error.code).toBe('conflict')

    const staleDelete = await client.deleteContact(
      { context: { ...context, expectedRevision: '1' }, contactId: created.result.contactId },
      { idempotencyKey: 'contact-revisions-stale-delete' },
    )
    expect(staleDelete.ok).toBe(false)

    const current = await client.listContacts({ context, page: { limit: 1 } })
    expect(current.ok && current.result.items[0]).toEqual(updated.result)

    const removed = await client.deleteContact(
      { context: { ...context, expectedRevision: '2' }, contactId: created.result.contactId },
      { idempotencyKey: 'contact-revisions-delete' },
    )
    expect(removed.ok).toBe(true)
    const empty = await client.listContacts({ context, page: { limit: 50 } })
    expect(empty.ok && empty.result.items).toEqual([])
  })

  it('replaces settings, clears an omitted method, rejects unsupported choices and preserves confirmed values', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    const initial = await client.getSettings({ context })
    expect(initial.ok).toBe(true)
    if (!initial.ok) throw new Error('Expected settings')
    expect(initial.result.network).toBe('1001')
    expect(BigInt(initial.result.autoLockSeconds)).toBeGreaterThan(0n)

    const saved = await client.updateSettings(
      {
        context,
        changes: {
          network: '1001',
          autoLockSeconds: '2',
          preferredMethod: 'selfRelay',
          revision: initial.result.revision,
        },
      },
      { idempotencyKey: 'settings-save' },
    )
    expect(saved.ok).toBe(true)
    if (!saved.ok) throw new Error('Expected settings update')
    expect(saved.result.preferredMethod).toBe('selfRelay')
    expect(saved.result.revision).not.toBe(initial.result.revision)

    const unsupportedNetwork = await client.updateSettings(
      {
        context,
        changes: { network: '1002', autoLockSeconds: '30', revision: saved.result.revision },
      },
      { idempotencyKey: 'settings-network-reject' },
    )
    expect(unsupportedNetwork.ok).toBe(false)

    service.setCapabilities({ ...service.getCapabilitiesSnapshot(), methods: ['broadcaster'] })
    const unsupportedMethod = await client.updateSettings(
      {
        context,
        changes: { network: '1001', autoLockSeconds: '30', preferredMethod: 'selfRelay', revision: saved.result.revision },
      },
      { idempotencyKey: 'settings-method-reject' },
    )
    expect(unsupportedMethod.ok).toBe(false)

    const afterRejection = await client.getSettings({ context })
    expect(afterRejection.ok && afterRejection.result).toEqual(saved.result)

    const cleared = await client.updateSettings(
      {
        context,
        changes: { network: '1001', autoLockSeconds: '60', revision: saved.result.revision },
      },
      { idempotencyKey: 'settings-clear-method' },
    )
    expect(cleared.ok).toBe(true)
    if (cleared.ok) expect(cleared.result).not.toHaveProperty('preferredMethod')

    runtime.advanceSeconds(61)
    const locked = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(locked.ok && locked.result.kind).toBe('locked')
  })
})


describe('Preference session convergence (T152)', () => {
  it('clears the previous wallet chain on wallet switch', () => {
    const initial = createInitialSessionState({ selectedWallet: SAMPLE_FULL_WALLET_ID, chainId: '1001' })
    const switched = sessionReducer(initial, { type: 'SELECT_WALLET', walletId: SAMPLE_VIEW_ONLY_WALLET_ID })
    expect(switched.chainId).toBeNull()
    expect(switched.selectedWallet).toBe(SAMPLE_VIEW_ONLY_WALLET_ID)
  })

  it('reloads confirmed settings after an update conflict', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const controller = createPreferencesController(client, createWriteCoordinator(client))
    await controller.load(SAMPLE_FULL_WALLET_ID)
    const original = controller.getState().settings
    expect(original).not.toBeNull()
    if (!original) return

    const external = await client.updateSettings({
      context,
      changes: { ...original, autoLockSeconds: '901' },
    }, { idempotencyKey: 'settings-external-conflict' })
    expect(external.ok).toBe(true)
    if (!external.ok) return

    const saved = await controller.save(SAMPLE_FULL_WALLET_ID, {
      ...original,
      autoLockSeconds: '902',
    }, async () => {})
    expect(saved).toBe(false)
    expect(controller.getState().conflictReloaded).toBe(true)
    expect(controller.getState().error?.code).toBe('conflict')
    expect(controller.getState().settings).toEqual(external.result)
  })
})
