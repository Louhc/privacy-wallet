import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BackendClient, Contact, Destination, Id } from '../../backend/client'

export interface ContactPickerProps {
  readonly client: BackendClient
  readonly walletId: Id
  readonly chainId: string
  readonly kind: 'shield' | 'transfer' | 'unshield'
  readonly onSelect: (destination: Destination) => void
}

function applicable(
  destination: Destination,
  kind: 'shield' | 'transfer' | 'unshield',
  chainId: string,
): boolean {
  if (kind === 'unshield') return destination.kind === 'public' && destination.chainId === chainId
  return destination.kind === 'private' &&
    (destination.applicability === 'universal' || destination.chainId === chainId)
}

function optionLabel(destination: Destination): string {
  return destination.kind === 'public'
    ? `Public (chain ${destination.chainId}) — ${destination.value}`
    : destination.applicability === 'universal'
      ? `Private universal — ${destination.value}`
      : `Private restricted (chain ${destination.chainId}) — ${destination.value}`
}

export function ContactPicker({ client, walletId, chainId, kind, onSelect }: ContactPickerProps) {
  const [contacts, setContacts] = useState<readonly Contact[]>([])
  const [selectedContactId, setSelectedContactId] = useState('')
  const [selectedDestination, setSelectedDestination] = useState('')
  const [loading, setLoading] = useState(true)
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const request = ++requestRef.current
    setLoading(true)
    const collected: Contact[] = []
    let cursor: Id | undefined
    for (let index = 0; index < 20; index += 1) {
      const reply = await client.listContacts({
        context: { walletId },
        page: { limit: 50, ...(cursor ? { cursor } : {}) },
      })
      if (request !== requestRef.current) return
      if (!reply.ok) {
        setContacts([])
        setLoading(false)
        return
      }
      collected.push(...reply.result.items)
      if (!reply.result.nextCursor) break
      cursor = reply.result.nextCursor
    }
    if (request !== requestRef.current) return
    setContacts(collected)
    setLoading(false)
  }, [client, walletId])

  useEffect(() => {
    void load()
    return () => {
      requestRef.current += 1
    }
  }, [load, chainId])

  useEffect(() => client.onRefresh(notice => {
    if (notice.topic === 'contacts') void load()
  }), [client, load])

  const selectedContact = contacts.find(contact => contact.contactId === selectedContactId) ?? null
  const destinations = useMemo(
    () => selectedContact?.destinations.filter(destination => applicable(destination, kind, chainId)) ?? [],
    [selectedContact, kind, chainId],
  )

  return (
    <div className="pw-inline-fields">
      <div className="pw-field">
        <label className="pw-label" htmlFor={`contact-${walletId}-${kind}`}>Saved contact</label>
        <select
          id={`contact-${walletId}-${kind}`}
          className="pw-select"
          value={selectedContactId}
          disabled={loading || contacts.length === 0}
          onChange={event => {
            setSelectedContactId(event.target.value)
            setSelectedDestination('')
          }}
        >
          <option value="">{loading ? 'Loading contacts…' : contacts.length === 0 ? 'No saved contacts' : 'Select a contact'}</option>
          {contacts.map(contact => <option key={contact.contactId} value={contact.contactId}>{contact.label}</option>)}
        </select>
      </div>
      <div className="pw-field">
        <label className="pw-label" htmlFor={`destination-${walletId}-${kind}`}>Contact destination</label>
        <select
          id={`destination-${walletId}-${kind}`}
          className="pw-select"
          value={selectedDestination}
          disabled={!selectedContact || destinations.length === 0}
          onChange={event => {
            setSelectedDestination(event.target.value)
            const destination = destinations.find(item => JSON.stringify(item) === event.target.value)
            if (destination) onSelect(structuredClone(destination))
          }}
        >
          <option value="">Select a compatible destination</option>
          {destinations.map(destination => (
            <option key={JSON.stringify(destination)} value={JSON.stringify(destination)}>{optionLabel(destination)}</option>
          ))}
        </select>
        {selectedContact && destinations.length === 0 ? (
          <p className="pw-hint">No destination matches this payment kind and network.</p>
        ) : null}
      </div>
    </div>
  )
}
