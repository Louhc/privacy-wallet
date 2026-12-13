import type { Account, Capabilities, SafeError } from '../../backend/client'
import { StatusView } from '../../ui/StatusView'

export interface PublicAccountControlProps {
  readonly account: Account | null
  readonly loading: boolean
  readonly pending: boolean
  readonly error: SafeError | null
  readonly canSelect: boolean
  readonly canDisconnect: boolean
  readonly signing: Capabilities['publicSigning']
  readonly onSelect: () => void
  readonly onDisconnect: () => void
}

export function PublicAccountControl({
  account,
  loading,
  pending,
  error,
  canSelect,
  canDisconnect,
  signing,
  onSelect,
  onDisconnect,
}: PublicAccountControlProps) {
  const linked = account?.kind === 'linked' ? account : null
  return (
    <section className="pw-panel" aria-label="Public funding account">
      <h2 className="pw-panel-title">Public funding account</h2>
      <p className="pw-hint">
        Public signing and private spending are separate authorities. A linked signer never
        grants permission to spend private funds.
      </p>
      <p className="pw-hint">Public signing mode: {signing}.</p>

      {loading ? (
        <StatusView
          kind="loading"
          title="Refreshing public account"
          description="Reading the current account association from the wallet service."
        />
      ) : linked ? (
        <dl className="pw-meta-grid">
          <div className="pw-meta-item">
            <dt>Account</dt>
            <dd>{linked.accountId}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Public address</dt>
            <dd><code>{linked.address.value}</code></dd>
          </div>
          <div className="pw-meta-item">
            <dt>Public signer</dt>
            <dd>{linked.signerAvailable ? 'Signer available' : 'Signer unavailable'}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Shield preparation</dt>
            <dd>{linked.shieldPreparation}</dd>
          </div>
        </dl>
      ) : (
        <p>No public account linked.</p>
      )}

      {error ? (
        <StatusView
          kind="error"
          title="Public account update did not complete"
          description="The current account association must be refreshed before dependent actions continue."
          safeError={error}
        />
      ) : null}

      {canSelect || canDisconnect ? (
        <div className="pw-actions pw-actions-inline">
          {canSelect ? (
            <button
              type="button"
              className="pw-button"
              onClick={onSelect}
              disabled={pending || loading}
            >
              {linked ? 'Change public account' : 'Select public account'}
            </button>
          ) : null}
          {linked && canDisconnect ? (
            <button
              type="button"
              className="pw-button"
              onClick={onDisconnect}
              disabled={pending || loading}
            >
              Disconnect public account
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
