import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BackendClient,
  Contact,
  Id,
  SafeError,
  WriteCoordinator,
} from '../../backend/client'
import { formatSafeErrorForDisplay } from '../../session/privacy'
import { compareRevisions } from '../../session/records'
import { ReviewDialog } from '../../ui/ReviewDialog'
import { StatusView } from '../../ui/StatusView'
import { ContactForm, type ContactEditableValues } from './ContactForm'

export interface ContactsPanelProps {
  readonly client: BackendClient
  readonly coordinator: WriteCoordinator
  readonly walletId: Id
  readonly chainId: string
  readonly refreshVersion?: number
}

type EditorState = { readonly mode: 'create' } | { readonly mode: 'edit'; readonly contact: Contact }

function mergeContactsByRevision(
  existing: readonly Contact[],
  incoming: readonly Contact[],
): Contact[] {
  const result = [...existing]
  const indexById = new Map<Id, number>()
  for (let i = 0; i < result.length; i++) {
    indexById.set(result[i]!.contactId, i)
  }
  for (const contact of incoming) {
    const existingIndex = indexById.get(contact.contactId)
    if (existingIndex === undefined) {
      indexById.set(contact.contactId, result.length)
      result.push(contact)
    } else if (compareRevisions(contact.revision, result[existingIndex]!.revision) >= 0) {
      result[existingIndex] = contact
    }
  }
  return result
}

export function ContactsPanel({
  client,
  coordinator,
  walletId,
  chainId,
  refreshVersion = 0,
}: ContactsPanelProps) {
  const [contacts, setContacts] = useState<readonly Contact[]>([])
  const [nextCursor, setNextCursor] = useState<Id | undefined>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [error, setError] = useState<SafeError | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [deleting, setDeleting] = useState<Contact | null>(null)
  const [pending, setPending] = useState(false)
  const [conflict, setConflict] = useState(false)
  const listRequestRef = useRef(0)

  const load = useCallback(async () => {
    const request = ++listRequestRef.current
    setStatus('loading')
    setError(null)
    const reply = await client.listContacts({
      context: { walletId },
      page: { limit: 20 },
    })
    if (request !== listRequestRef.current) return
    if (!reply.ok) {
      setStatus('unavailable')
      setError(reply.error)
      return
    }
    setContacts(reply.result.items)
    setNextCursor(reply.result.nextCursor)
    setStatus('ready')
  }, [client, walletId])

  useEffect(() => {
    void load()
    return () => {
      listRequestRef.current += 1
    }
  }, [load, refreshVersion])

  async function save(values: ContactEditableValues): Promise<void> {
    if (!editor || pending) return
    setPending(true)
    setError(null)
    setConflict(false)
    const outcome = editor.mode === 'create'
      ? await coordinator.execute(
          'create_contact',
          { context: { walletId }, contact: { label: values.label, destinations: [...values.destinations] } },
          { actionKey: `contacts:${walletId}`, conflictKeys: [`contacts:${walletId}`] },
        )
      : await coordinator.execute(
          'update_contact',
          {
            context: { walletId },
            contactId: editor.contact.contactId,
            changes: {
              label: values.label,
              destinations: [...values.destinations],
              revision: values.revision ?? editor.contact.revision,
            },
          },
          { actionKey: `contacts:${walletId}`, conflictKeys: [`contacts:${walletId}`] },
        )
    setPending(false)
    if (outcome.status === 'completed') {
      setEditor(null)
      await load()
      return
    }
    if (outcome.status === 'rejected' || outcome.status === 'unresolved') {
      setError(outcome.error)
      setConflict(outcome.status === 'rejected' && outcome.error.code === 'conflict')
    }
  }

  async function reloadEditor(): Promise<void> {
    if (!editor || editor.mode !== 'edit') return
    const contactId = editor.contact.contactId
    const request = ++listRequestRef.current
    setPending(true)
    let cursor: Id | undefined
    let current: Contact | undefined
    let failed: SafeError | null = null
    for (let index = 0; index < 20; index += 1) {
      const reply = await client.listContacts({
        context: { walletId },
        page: { limit: 50, ...(cursor !== undefined ? { cursor } : {}) },
      })
      if (request !== listRequestRef.current) return
      if (!reply.ok) {
        failed = reply.error
        break
      }
      current = reply.result.items.find(item => item.contactId === contactId)
      if (current || !reply.result.nextCursor) break
      cursor = reply.result.nextCursor
    }
    if (request !== listRequestRef.current) return
    setPending(false)
    if (failed) {
      setError(failed)
      return
    }
    if (!current) {
      setEditor(null)
      setConflict(false)
      await load()
      return
    }
    setEditor({ mode: 'edit', contact: current })
    setConflict(false)
    setError(null)
    setContacts(existing => mergeContactsByRevision(existing, [current!]))
  }

  async function confirmDelete(): Promise<void> {
    if (!deleting || pending) return
    setPending(true)
    setError(null)
    const outcome = await coordinator.execute(
      'delete_contact',
      {
        context: { walletId, expectedRevision: deleting.revision },
        contactId: deleting.contactId,
      },
      { actionKey: `contacts:${walletId}`, conflictKeys: [`contacts:${walletId}`] },
    )
    setPending(false)
    if (outcome.status === 'completed') {
      setDeleting(null)
      await load()
    } else if (outcome.status === 'rejected' || outcome.status === 'unresolved') {
      setError(outcome.error)
      if (outcome.status === 'rejected' && outcome.error.code === 'conflict') {
        setDeleting(null)
        await load()
      }
    }
  }

  const formattedError = error ? formatSafeErrorForDisplay(error) : null

  return (
    <section className="pw-panel" aria-label="Wallet contacts">
      <div className="pw-panel-header">
        <div>
          <h2 className="pw-panel-title">Wallet contacts</h2>
          <p className="pw-hint">Contacts belong only to this wallet. Selecting one copies a compatible address into a payment draft.</p>
        </div>
        <div className="pw-actions pw-actions-inline">
          <button
            type="button"
            className="pw-button"
            disabled={status === 'loading'}
            onClick={() => void load()}
          >
            Refresh contacts
          </button>
          <button type="button" className="pw-button pw-button-primary" disabled={status === 'unavailable'} onClick={() => {
            setError(null)
            setConflict(false)
            setEditor({ mode: 'create' })
          }}>Create contact</button>
        </div>
      </div>
      {status === 'loading' && contacts.length === 0 ? (
        <StatusView kind="loading" title="Loading contacts" description="Reading this wallet’s contacts from the service." />
      ) : null}
      {status === 'unavailable' && contacts.length === 0 ? (
        <StatusView kind="unavailable" title="Contacts unavailable" description="Contact actions are disabled until the service can be read." />
      ) : null}
      {status === 'ready' && contacts.length === 0 ? (
        <StatusView kind="empty" title="No contacts" description="Create a contact with a public, universal private or restricted private destination." />
      ) : null}
      {formattedError && !editor && !deleting ? (
        <div className="pw-review-change" role="alert">
          <strong>{formattedError.title}</strong>
          <p>{formattedError.guidance} {formattedError.retryGuidance}</p>
        </div>
      ) : null}
      <ul className="pw-list" aria-label="Saved contacts">
        {contacts.map(contact => (
          <li className="pw-list-item" key={contact.contactId}>
            <div>
              <strong>{contact.label}</strong>
              <ul>
                {contact.destinations.map(destination => (
                  <li key={JSON.stringify(destination)}>
                    <code>{destination.value}</code>
                    <span className="pw-hint"> — {destination.kind === 'public' ? `Public, chain ${destination.chainId}` : destination.applicability === 'universal' ? 'Private, universal' : `Private, chain ${destination.chainId}`}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="pw-actions pw-actions-inline">
              <button type="button" className="pw-button" aria-label={`Edit ${contact.label}`} onClick={() => {
                setError(null)
                setConflict(false)
                setEditor({ mode: 'edit', contact })
              }}>Edit</button>
              <button type="button" className="pw-button" aria-label={`Delete ${contact.label}`} onClick={() => {
                setError(null)
                setDeleting(contact)
              }}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {nextCursor ? (
        <button type="button" className="pw-button" onClick={async () => {
          const request = ++listRequestRef.current
          const reply = await client.listContacts({ context: { walletId }, page: { limit: 20, cursor: nextCursor } })
          if (request !== listRequestRef.current) return
          if (!reply.ok) {
            setError(reply.error)
            setNextCursor(undefined)
            return
          }
          setContacts(current => mergeContactsByRevision(current, reply.result.items))
          setNextCursor(reply.result.nextCursor)
        }}>Load more contacts</button>
      ) : null}

      <ReviewDialog
        open={editor !== null}
        title={editor?.mode === 'edit' ? 'Edit contact' : 'Create contact'}
        description="Enter labelled typed destinations. All editable values are replaced on save."
        onClose={() => {
          if (!pending) setEditor(null)
        }}
        dismissDisabled={pending}
      >
        <ContactForm
          contact={editor?.mode === 'edit' ? editor.contact : null}
          chainId={chainId}
          pending={pending}
          error={error}
          conflict={conflict}
          onSubmit={values => void save(values)}
          onCancel={() => setEditor(null)}
          onReload={() => void reloadEditor()}
        />
      </ReviewDialog>

      <ReviewDialog
        open={deleting !== null}
        title="Delete contact"
        {...(deleting ? { description: `Delete ${deleting.label}? Reviewed payments retain their copied destination.` } : {})}
        onClose={() => {
          if (!pending) setDeleting(null)
        }}
        dismissDisabled={pending}
        footer={(
          <>
            <button type="button" className="pw-button pw-button-primary" onClick={() => void confirmDelete()} disabled={pending}>
              {pending ? 'Deleting contact…' : 'Confirm delete'}
            </button>
            <button type="button" className="pw-button" onClick={() => setDeleting(null)} disabled={pending}>Cancel</button>
          </>
        )}
      >
        {formattedError ? <p role="alert">{formattedError.title}. {formattedError.guidance}</p> : null}
      </ReviewDialog>
    </section>
  )
}
