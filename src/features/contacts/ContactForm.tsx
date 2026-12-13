import { useEffect, useId, useState } from 'react'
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
  const [label, setLabel] = useState('')
  const [publicValue, setPublicValue] = useState('')
  const [universalValue, setUniversalValue] = useState('')
  const [restrictedValue, setRestrictedValue] = useState('')
  const [validation, setValidation] = useState('')

  useEffect(() => {
    setLabel(contact?.label ?? '')
    setPublicValue(contact?.destinations.find(item => item.kind === 'public')?.value ?? '')
    setUniversalValue(contact?.destinations.find(item => item.kind === 'private' && item.applicability === 'universal')?.value ?? '')
    setRestrictedValue(contact?.destinations.find(item => item.kind === 'private' && item.applicability === 'restricted')?.value ?? '')
    setValidation('')
  }, [contact])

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
