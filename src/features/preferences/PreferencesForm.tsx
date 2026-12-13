import { useEffect, useId, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type { Network, SafeError, Settings } from '../../backend/client'
import { formatSafeErrorForDisplay } from '../../session/privacy'

export interface PreferencesFormProps {
  readonly settings: Settings | null
  readonly status: 'idle' | 'loading' | 'ready' | 'unavailable'
  readonly error: SafeError | null
  readonly pending: boolean
  readonly conflictReloaded?: boolean
  readonly networks: readonly Network[]
  readonly gates: CapabilityGates
  readonly onSave: (changes: Settings) => Promise<boolean>
}

export function PreferencesForm({
  settings,
  status,
  error,
  pending,
  conflictReloaded = false,
  networks,
  gates,
  onSave,
}: PreferencesFormProps) {
  const prefix = useId()
  const [network, setNetwork] = useState('')
  const [autoLockSeconds, setAutoLockSeconds] = useState('')
  const [preferredMethod, setPreferredMethod] = useState('')
  const [message, setMessage] = useState('')
  const [rejected, setRejected] = useState(false)

  useEffect(() => {
    setNetwork(settings?.network ?? '')
    setAutoLockSeconds(settings?.autoLockSeconds ?? '')
    setPreferredMethod(settings?.preferredMethod ?? '')
  }, [settings])

  const formattedError = error ? formatSafeErrorForDisplay(error) : null

  async function save(): Promise<void> {
    if (!settings || pending) return
    setMessage('')
    setRejected(false)
    const saved = await onSave({
      network,
      autoLockSeconds,
      ...(preferredMethod ? { preferredMethod: preferredMethod as 'broadcaster' | 'selfRelay' } : {}),
      revision: settings.revision,
    })
    if (saved) {
      setMessage('Preferences saved. Confirmed values are now active.')
    } else {
      setNetwork(settings.network)
      setAutoLockSeconds(settings.autoLockSeconds)
      setPreferredMethod(settings.preferredMethod ?? '')
      setRejected(true)
    }
  }

  return (
    <section className="pw-panel" aria-label="Wallet preferences">
      <h2 className="pw-panel-title">Wallet preferences</h2>
      <p className="pw-hint">Preferences are wallet-scoped. A saved preference never grants unavailable network, signing or submission authority.</p>
      {status === 'loading' || !settings ? (
        <p role="status">{status === 'unavailable' ? 'Preferences are unavailable.' : 'Loading confirmed preferences…'}</p>
      ) : (
        <>
          <div className="pw-inline-fields">
            <div className="pw-field">
              <label className="pw-label" htmlFor={`${prefix}-network`}>Network</label>
              <select id={`${prefix}-network`} className="pw-select" value={network} onChange={event => setNetwork(event.target.value)} disabled={pending}>
                {networks.filter(item => gates.canUseNetwork(item.chainId)).map(item => (
                  <option key={item.chainId} value={item.chainId}>{item.label} (chain {item.chainId})</option>
                ))}
              </select>
            </div>
            <div className="pw-field">
              <label className="pw-label" htmlFor={`${prefix}-lock`}>Automatic lock (seconds)</label>
              <input id={`${prefix}-lock`} className="pw-input" type="text" inputMode="numeric" value={autoLockSeconds} onChange={event => setAutoLockSeconds(event.target.value)} disabled={pending} />
            </div>
            <div className="pw-field">
              <label className="pw-label" htmlFor={`${prefix}-method`}>Preferred submission method</label>
              <select id={`${prefix}-method`} className="pw-select" value={preferredMethod} onChange={event => setPreferredMethod(event.target.value)} disabled={pending}>
                <option value="">No preference</option>
                {gates.methods.map(method => <option key={method} value={method}>{method === 'broadcaster' ? 'Broadcaster' : 'Self-Relay'}</option>)}
              </select>
            </div>
          </div>
          <button type="button" className="pw-button pw-button-primary" onClick={() => void save()} disabled={pending || !network || !/^[1-9][0-9]*$/.test(autoLockSeconds)}>
            {pending ? 'Saving preferences…' : 'Save preferences'}
          </button>
          {message ? <p role="status">{message}</p> : null}
          {rejected || formattedError ? (
            <div className="pw-review-change" role="alert">
              <strong>
                {conflictReloaded
                  ? 'Preference conflict detected. Confirmed values were reloaded for review.'
                  : 'Preference update rejected or unavailable. Confirmed values are preserved.'}
              </strong>
              {formattedError ? <p>{formattedError.guidance} {formattedError.retryGuidance}</p> : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
