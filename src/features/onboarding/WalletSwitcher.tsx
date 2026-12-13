import { useEffect, useId, useState } from 'react'
import type { Action, Id, SafeError, Wallet, WalletSummary } from '../../backend/client'
import type { CapabilityGates } from '../../app/bootstrap'
import type { SensitiveCleanupRegistry } from '../../session/privacy'
import { scrubFormDraft } from '../../session/privacy'
import type { SessionState } from '../../session/reducer'
import type { WalletListStatus } from '../../session/wallet-scope'
import { StatusView } from '../../ui/StatusView'
import { ReceiveAddresses } from './ReceiveAddresses'

const DISPLAYED_ACTIONS: readonly { readonly action: Action; readonly label: string }[] = [
  { action: 'view', label: 'View private state' },
  { action: 'shield', label: 'Shield public tokens' },
  { action: 'transfer', label: 'Private transfer' },
  { action: 'unshield', label: 'Public withdrawal' },
  { action: 'sync', label: 'Synchronize wallet' },
  { action: 'contacts', label: 'Manage contacts' },
  { action: 'settings', label: 'Manage preferences' },
]

/**
 * Computes effective wallet permissions strictly from the authoritative backend
 * wallet snapshot intersected with current service capabilities.
 * Never infers authority from walletType.
 */
export function getEffectiveWalletPermissions(
  wallet: Wallet | null,
  masked: boolean,
  gates: CapabilityGates,
): ReadonlySet<Action> {
  if (masked || !wallet || wallet.kind !== 'unlocked') {
    return new Set<Action>()
  }
  const permitted = new Set<Action>()
  for (const action of wallet.allowed) {
    if (gates.canPerformAction(action)) {
      permitted.add(action)
    }
  }
  return permitted
}

export interface WalletSwitcherProps {
  readonly wallets: readonly WalletSummary[]
  readonly walletsStatus: WalletListStatus
  readonly walletsError: SafeError | null
  readonly session: SessionState
  readonly walletLoading: boolean
  readonly walletError: SafeError | null
  readonly gates: CapabilityGates
  readonly cleanup: SensitiveCleanupRegistry
  readonly onSelectWallet: (walletId: Id) => void
  readonly onRefreshWallets: () => void
  readonly onRefreshPermissions: () => void
}

export function WalletSwitcher({
  wallets,
  walletsStatus,
  walletsError,
  session,
  walletLoading,
  walletError,
  gates,
  cleanup,
  onSelectWallet,
  onRefreshWallets,
  onRefreshPermissions,
}: WalletSwitcherProps) {
  const draftInputId = useId()
  const [draft, setDraft] = useState(() => scrubFormDraft({ note: '' }))

  // Register transient form draft with centralized privacy cleanup so lock, switch,
  // disconnect, or resume clears it immediately and unlock never restores old input.
  useEffect(() => {
    return cleanup.register(() => {
      setDraft(scrubFormDraft({ note: '' }))
    })
  }, [cleanup])

  const unlockedWallet =
    !session.masked && session.lockState === 'unlocked' && session.wallet?.kind === 'unlocked'
      ? session.wallet
      : null

  const effectivePermissions = getEffectiveWalletPermissions(session.wallet, session.masked, gates)

  return (
    <div className="pw-wallet-switcher">
      <section className="pw-panel" aria-label="Wallet selector">
        <div className="pw-panel-header">
          <h2 className="pw-panel-title">Wallets</h2>
          <button
            type="button"
            className="pw-button"
            onClick={onRefreshWallets}
            disabled={walletsStatus === 'loading'}
          >
            Refresh list
          </button>
        </div>

        {walletsStatus === 'loading' ? (
          <StatusView
            kind="loading"
            title="Loading wallets"
            description="Retrieving selectable wallet summaries from the service."
          />
        ) : walletsStatus === 'unavailable' ? (
          <StatusView
            kind="unavailable"
            title="Wallet list unavailable"
            description="Could not retrieve wallet summaries from the service."
            safeError={walletsError}
            actions={[{ label: 'Refresh list', onClick: onRefreshWallets }]}
          />
        ) : wallets.length === 0 ? (
          <StatusView
            kind="empty"
            title="No wallets yet"
            description="Use the available service-managed or demo onboarding controls to begin."
          />
        ) : (
          <ul className="pw-wallet-list">
            {wallets.map(summary => {
              const isSelected = summary.walletId === session.selectedWallet
              return (
                <li key={summary.walletId} className="pw-wallet-list-item">
                  <button
                    type="button"
                    className={
                      isSelected
                        ? 'pw-wallet-choice pw-wallet-choice-active'
                        : 'pw-wallet-choice'
                    }
                    aria-pressed={isSelected}
                    onClick={() => onSelectWallet(summary.walletId)}
                  >
                    <span className="pw-wallet-choice-id">{summary.walletId}</span>
                    <span className="pw-wallet-choice-meta">
                      <span>{summary.locked ? 'Locked' : 'Unlocked'}</span>
                      <span>Rev {summary.revision}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {session.selectedWallet === null ? null : walletLoading ? (
        <StatusView
          kind="loading"
          title="Loading selected wallet"
          description="Previous private state is hidden while current wallet permissions are loaded."
        />
      ) : unlockedWallet ? (
        <section className="pw-panel" aria-label="Active wallet details">
          <div className="pw-panel-header">
            <h2 className="pw-panel-title">Active wallet: {unlockedWallet.walletId}</h2>
            <button
              type="button"
              className="pw-button"
              onClick={onRefreshPermissions}
            >
              Refresh permissions
            </button>
          </div>

          {walletError ? (
            <StatusView
              kind="error"
              title="Wallet refresh warning"
              description="The latest wallet read could not be validated."
              safeError={walletError}
            />
          ) : null}

          <dl className="pw-meta-grid">
            <div className="pw-meta-item">
              <dt>Wallet type</dt>
              <dd>
                {unlockedWallet.walletType === 'full' ? 'Full' : 'View-only'} (informational only)
              </dd>
            </div>
            <div className="pw-meta-item">
              <dt>Authoritative revision</dt>
              <dd>{unlockedWallet.revision}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Linked public account</dt>
              <dd>{unlockedWallet.accountId ?? 'None linked'}</dd>
            </div>
          </dl>

          <ReceiveAddresses
            addresses={unlockedWallet.addresses}
            canReceive={effectivePermissions.has('receive')}
          />

          <section
            className="pw-subsection"
            aria-label="Current wallet permissions"
          >
            <h3 className="pw-subsection-title">Current wallet permissions</h3>
            <p className="pw-hint">
              Actions below reflect authoritative backend permissions and service capabilities,
              never wallet type alone.
            </p>
            <ul className="pw-perm-list">
              {DISPLAYED_ACTIONS.map(({ action, label }) => {
                const permitted = effectivePermissions.has(action)
                return (
                  <li
                    key={action}
                    className={permitted ? 'pw-perm-item pw-perm-allowed' : 'pw-perm-item pw-perm-denied'}
                    data-testid={`action-perm-${action}`}
                    data-permitted={permitted ? 'true' : 'false'}
                  >
                    <span>{label}</span>
                    <span>{permitted ? 'Permitted' : 'Not permitted'}</span>
                  </li>
                )
              })}
            </ul>
          </section>

          <div className="pw-subsection">
            <div className="pw-field">
              <label className="pw-label" htmlFor={draftInputId}>
                Rehearsal draft note (transient, cleared on switch or lock)
              </label>
              <input
                id={draftInputId}
                type="text"
                className="pw-input"
                value={draft.note}
                onChange={e => setDraft({ note: e.target.value })}
                placeholder="Temporary fictitious rehearsal note"
              />
            </div>
          </div>
        </section>
      ) : null}
    </div>
  )
}
