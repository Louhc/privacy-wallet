import type {
  Capabilities,
  Contact,
  Destination,
  Id,
  Page,
  RequestByCommand,
  SafeError,
} from '../client'
import type { MockWalletRecord } from './fixtures/wallets'
import { isValidMockDestinationValue } from './execution'

export interface ContactStoreContext {
  readonly contacts: Map<string, Map<Id, Contact>>
  readonly getCapabilities: () => Capabilities
  readonly nextContactId: () => Id
  readonly enforceAutoLocks: () => void
  readonly emitRefresh: (topic: 'contacts') => void
  readonly assertWalletAccess: (
    callerId: string,
    walletId: Id,
    options?: { requireUnlocked?: boolean; requireAction?: 'contacts' },
  ) => MockWalletRecord | SafeError
  readonly paginate: <T>(
    items: readonly T[],
    page: Page,
    binding: {
      callerId: string
      command: 'list_contacts'
      scopeKey: string
      filterKey: string
      orderKey: string
    },
  ) => { items: T[]; nextCursor?: string } | SafeError
}

function isSafeError(value: unknown): value is SafeError {
  return value !== null && typeof value === 'object' && 'code' in value
}

function destinationKey(destination: Destination): string {
  return JSON.stringify(destination)
}

function validateDestinations(
  capabilities: Capabilities,
  destinations: readonly Destination[],
): SafeError | null {
  const networks = new Set(capabilities.networks)
  const unique = new Set<string>()
  for (const destination of destinations) {
    if (!isValidMockDestinationValue(destination.kind, destination.value)) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
    if (destination.kind === 'public' || destination.applicability === 'restricted') {
      if (!networks.has(destination.chainId)) {
        return { code: 'unsupported', message: 'checkInput', retry: 'never' }
      }
    }
    const key = destinationKey(destination)
    if (unique.has(key)) {
      return { code: 'conflict', message: 'checkInput', retry: 'never' }
    }
    unique.add(key)
  }
  return null
}

function access(
  store: ContactStoreContext,
  callerId: string,
  walletId: Id,
): MockWalletRecord | SafeError {
  store.enforceAutoLocks()
  return store.assertWalletAccess(callerId, walletId, {
    requireUnlocked: true,
    requireAction: 'contacts',
  })
}

export function handleListContacts(
  store: ContactStoreContext,
  request: RequestByCommand<'list_contacts'>,
  callerId: string,
) {
  const { context, page } = request.args
  const wallet = access(store, callerId, context.walletId)
  if (isSafeError(wallet)) return wallet
  const contacts = [...(store.contacts.get(context.walletId)?.values() ?? [])]
    .sort((a, b) => a.contactId.localeCompare(b.contactId))
  return store.paginate(contacts, page, {
    callerId,
    command: 'list_contacts',
    scopeKey: context.walletId,
    filterKey: 'all',
    orderKey: 'contactId',
  })
}

export function handleCreateContact(
  store: ContactStoreContext,
  request: RequestByCommand<'create_contact'>,
  callerId: string,
): Contact | SafeError {
  const { context, contact } = request.args
  const wallet = access(store, callerId, context.walletId)
  if (isSafeError(wallet)) return wallet
  if (!contact.label.trim()) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  const invalid = validateDestinations(store.getCapabilities(), contact.destinations)
  if (invalid) return invalid
  const created: Contact = {
    contactId: store.nextContactId(),
    label: contact.label.trim(),
    destinations: structuredClone(contact.destinations),
    revision: '1',
  }
  const walletContacts = store.contacts.get(context.walletId) ?? new Map<Id, Contact>()
  walletContacts.set(created.contactId, created)
  store.contacts.set(context.walletId, walletContacts)
  store.emitRefresh('contacts')
  return structuredClone(created)
}

export function handleUpdateContact(
  store: ContactStoreContext,
  request: RequestByCommand<'update_contact'>,
  callerId: string,
): Contact | SafeError {
  const { context, contactId, changes } = request.args
  const wallet = access(store, callerId, context.walletId)
  if (isSafeError(wallet)) return wallet
  const current = store.contacts.get(context.walletId)?.get(contactId)
  if (!current) return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
  if (current.revision !== changes.revision) {
    return { code: 'conflict', message: 'refresh', retry: 'readAgain' }
  }
  if (!changes.label.trim()) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  const invalid = validateDestinations(store.getCapabilities(), changes.destinations)
  if (invalid) return invalid
  const updated: Contact = {
    contactId,
    label: changes.label.trim(),
    destinations: structuredClone(changes.destinations),
    revision: (BigInt(current.revision) + 1n).toString(),
  }
  store.contacts.get(context.walletId)!.set(contactId, updated)
  store.emitRefresh('contacts')
  return structuredClone(updated)
}

export function handleDeleteContact(
  store: ContactStoreContext,
  request: RequestByCommand<'delete_contact'>,
  callerId: string,
) {
  const { context, contactId } = request.args
  const { expectedRevision } = context
  const wallet = access(store, callerId, context.walletId)
  if (isSafeError(wallet)) return wallet
  const walletContacts = store.contacts.get(context.walletId)
  const current = walletContacts?.get(contactId)
  if (!current) return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
  if (current.revision !== expectedRevision) {
    return { code: 'conflict', message: 'refresh', retry: 'readAgain' }
  }
  walletContacts!.delete(contactId)
  store.emitRefresh('contacts')
  return { contactId, deleted: true as const }
}
