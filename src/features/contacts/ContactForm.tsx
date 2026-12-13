import { useEffect, useId, useMemo, useState } from 'react'
import type { Contact, Destination, SafeError } from '../../backend/client'
import { formatSafeErrorForDisplay } from '../../session/privacy'

export interface ContactEditableValues {
  readonly label: string
  readonly destinations: Destination[]
  readonly revision?: string
}

export interface ContactFormProps {
  readonly contact: Contact | null
  readonly chainId: string
  readonly pending: boolean
  readonly error: SafeError | null
  readonly conflict: boolean
  readonly onSubmit: (values: ContactEditableValues) => void
  readonly onCancel: () => void
  readonly onReload: () => void
}

function partitionDestinations(contact: Contact | null, chainId: string): {
  readonly publicValue: string
  readonly universalValue: string
  readonly restrictedValue: string
  readonly preserved: readonly Destination[]
} {
  if (!contact) {
    return { publicValue: '', universalValue: '', restrictedValue: '', preserved: [] }
  }
  const publicIndex = contact.destinations.findIndex(
    item => item.kind === 'public' && item.chainId === chainId,
  )
  const universalIndex = contact.destinations.findIndex(
    item => item.kind === 'private' && item.applicability === 'universal',
  )
  const restrictedIndex = contact.destinations.findIndex(
    item => item.kind === 'private' && item.applicability === 'restricted' && item.chainId === chainId,
  )
  const editableIndices = new Set(
    [publicIndex, universalIndex, restrictedIndex].filter(index => index >= 0),
  )
  const preserved = contact.destinations
    .filter((_item, index) => !editableIndices.has(index))
    .map(item => structuredClone(item))
  return {
    publicValue: publicIndex >= 0 ? contact.destinations[publicIndex]!.value : '',
    universalValue: universalIndex >= 0 ? contact.destinations[universalIndex]!.value : '',
    restrictedValue: restrictedIndex >= 0 ? contact.destinations[restrictedIndex]!.value : '',
    preserved,
  }
}

export function ContactForm({
  contact,
  chainId,
  pending,
  error,
  conflict,
  onSubmit,
  onCancel,
  onReload,
}: ContactFormProps) {
  const prefix = useId()
  const partitioned = useMemo(() => partitionDestinations(contact, chainId), [contact, chainId])
  const [label, setLabel] = useState('')
  const [publicValue, setPublicValue] = useState('')
  const [universalValue, setUniversalValue] = useState('')
  const [restrictedValue, setRestrictedValue] = useState('')
  const [validation, setValidation] = useState('')

  useEffect(() => {
    setLabel(contact?.label ?? '')
    setPublicValue(partitioned.publicValue)
    setUniversalValue(partitioned.universalValue)
    setRestrictedValue(partitioned.restrictedValue)
    setValidation('')
  }, [contact, partitioned])

  const formattedError = error ? formatSafeErrorForDisplay(error) : null

  function submit(): void {
    const destinations: Destination[] = []
    if (publicValue.trim()) {
      destinations.push({ kind: 'public', chainId, value: publicValue.trim() })
    }
    if (universalValue.trim()) {
      destinations.push({ kind: 'private', applicability: 'universal', value: universalValue.trim() })
    }
    if (restrictedValue.trim()) {
      destinations.push({ kind: 'private', applicability: 'restricted', chainId, value: restrictedValue.trim() })
    }
    destinations.push(...partitioned.preserved.map(item => structuredClone(item)))
    if (!label.trim()) {
      setValidation('Enter a nonblank contact label.')
      return
    }
    if (destinations.length === 0) {
      setValidation('Enter at least one public or private destination.')
      return
    }
    setValidation('')
    onSubmit({
      label: label.trim(),
      destinations,
      ...(contact ? { revision: contact.revision } : {}),
    })
  }

  return (
    <>
      <div className="pw-field">
        <label className="pw-label" htmlFor={`${prefix}-label`}>Contact label</label>
        <input id={`${prefix}-label`} className="pw-input" value={label} onChange={event => setLabel(event.target.value)} autoComplete="off" />
      </div>
      <div className="pw-field">
        <label className="pw-label" htmlFor={`${prefix}-public`}>Public address (chain {chainId}, optional)</label>
        <input id={`${prefix}-public`} className="pw-input" value={publicValue} onChange={event => setPublicValue(event.target.value)} autoComplete="off" />
      </div>
      <div className="pw-field">
        <label className="pw-label" htmlFor={`${prefix}-universal`}>Private universal address (optional)</label>
        <input id={`${prefix}-universal`} className="pw-input" value={universalValue} onChange={event => setUniversalValue(event.target.value)} autoComplete="off" />
      </div>
      <div className="pw-field">
        <label className="pw-label" htmlFor={`${prefix}-restricted`}>Private restricted address (chain {chainId}, optional)</label>
        <input id={`${prefix}-restricted`} className="pw-input" value={restrictedValue} onChange={event => setRestrictedValue(event.target.value)} autoComplete="off" />
      </div>
      {partitioned.preserved.length > 0 ? (
        <div className="pw-hint" data-testid="contact-preserved-destinations">
          Preserved destinations on other networks or additional entries ({partitioned.preserved.length}):
          <ul>
            {partitioned.preserved.map(destination => (
              <li key={JSON.stringify(destination)}>
                <code>{destination.value}</code>
                {' — '}
                {destination.kind === 'public'
                  ? `Public, chain ${destination.chainId}`
                  : destination.applicability === 'universal'
                    ? 'Private, universal'
                    : `Private, chain ${destination.chainId}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="pw-hint">Addresses are validated by the service. Reviewed payments keep their copied destination.</p>
      {validation ? <p className="pw-field-error" role="alert">{validation}</p> : null}
      {conflict ? (
        <div className="pw-review-change" role="alert">
          <strong>Contact changed or has a revision conflict.</strong>
          <p>Reload the current contact before reviewing this edit again.</p>
          <button type="button" className="pw-button" onClick={onReload} disabled={pending}>Reload contact</button>
        </div>
      ) : null}
      {formattedError && !conflict ? (
        <div className="pw-review-change" role="alert">
          <strong>{formattedError.title}</strong>
          <p>{formattedError.guidance} {formattedError.retryGuidance}</p>
        </div>
      ) : null}
      <div className="pw-actions">
        <button type="button" className="pw-button pw-button-primary" onClick={submit} disabled={pending}>
          {pending ? 'Saving contact…' : 'Save contact'}
        </button>
        <button type="button" className="pw-button" onClick={onCancel} disabled={pending}>Cancel</button>
      </div>
    </>
  )
}
