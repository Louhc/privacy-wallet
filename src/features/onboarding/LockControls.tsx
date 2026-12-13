import type { SafeError } from '../../backend/client'
import type { CapabilityGates } from '../../app/bootstrap'
import { PRIVACY_DISCLOSURE_NOTE } from '../../session/privacy'
import type { SessionState } from '../../session/reducer'
import { StatusView } from '../../ui/StatusView'

export interface LockControlsProps {
  readonly session: SessionState
  readonly gates: CapabilityGates
  readonly lockPending: boolean
  readonly lockAmbiguous: boolean
  readonly unlockPending: boolean
  readonly walletError: SafeError | null
  readonly onLock: () => void
  readonly onUnlockSample: () => void
  readonly onUnlockProtected: () => void
  readonly onReconcileLock: () => void
}

export function LockControls({
  session,
  gates,
  lockPending,
  lockAmbiguous,
  unlockPending,
  walletError,
  onLock,
  onUnlockSample,
  onUnlockProtected,
  onReconcileLock,
}: LockControlsProps) {
  if (session.selectedWallet === null) {
    return null
  }

  const isLocked = session.lockState === 'locked'
  const isLocking = session.lockState === 'locking' || lockPending
  const isUnlocked = !session.masked && session.lockState === 'unlocked'

  return (
    <section className="pw-panel" aria-label="Wallet lock protection">
      <div className="pw-panel-header">
        <div>
          <h2 className="pw-panel-title">Session protection</h2>
          <p className="pw-hint">
            Automatic lock is enforced by the wallet service clock. Manual lock hides private
            views, active forms, quotes, errors, and progress immediately.
          </p>
        </div>

        <div className="pw-actions pw-actions-inline">
          {isUnlocked ? (
            <button
              type="button"
              className="pw-button"
              onClick={onLock}
              disabled={isLocking}
            >
              Lock wallet
            </button>
          ) : null}
          {!lockAmbiguous && !isLocked && !isLocking && session.needsFreshRead ? (
            <button
              type="button"
              className="pw-button pw-button-primary"
              onClick={onReconcileLock}
              disabled={unlockPending}
            >
              Check lock state
            </button>
          ) : null}
        </div>
      </div>

      {isLocking ? (
        <StatusView
          kind="loading"
          title="Locking wallet"
          description="Sensitive views and transient drafts have been hidden while waiting for lock confirmation."
        />
      ) : lockAmbiguous ? (
        <StatusView
          kind="locked"
          title="Lock status unconfirmed"
          description="The lock reply was missing or invalid. Private content and dependent actions remain hidden and blocked until a fresh lock-state read completes."
          safeError={walletError}
          actions={[
            {
              label: 'Check lock state',
              onClick: onReconcileLock,
              primary: true,
            },
          ]}
        />
      ) : isLocked ? (
        <StatusView
          kind="locked"
          title={`Wallet locked (${session.selectedWallet})`}
          description={
            gates.protectedInteractionsAllowed && walletError?.code === 'declined'
              ? 'Protected unlock was declined. The wallet remains locked and no private details were loaded.'
              : gates.protectedInteractionsAllowed && walletError?.code === 'interrupted'
                ? 'Protected unlock was interrupted. The wallet remains locked; retry the service interaction when ready.'
                : gates.sampleInteractionsAllowed
                  ? 'Private details and prior drafts are hidden. Unlock retrieves the current backend state without restoring old forms.'
                  : gates.protectedInteractionsAllowed
                    ? 'Private details and prior drafts are hidden. Unlock uses a service-managed protected interaction.'
                    : 'Private details are hidden. Unlock is unavailable until the service declares a supported interaction mode.'
          }
          safeError={walletError}
          actions={[
            ...(gates.sampleInteractionsAllowed
              ? [
                  {
                    label: unlockPending ? 'Unlocking sample…' : 'Unlock sample wallet',
                    onClick: onUnlockSample,
                    primary: true,
                    disabled: unlockPending,
                  },
                ]
              : gates.protectedInteractionsAllowed
                ? [
                    {
                      label: unlockPending ? 'Waiting for protected unlock…' : 'Unlock wallet with service',
                      onClick: onUnlockProtected,
                      primary: true,
                      disabled: unlockPending,
                    },
                  ]
                : []),
            {
              label: 'Check lock state',
              onClick: onReconcileLock,
              disabled: unlockPending,
            },
          ]}
        />
      ) : null}

      <p className="pw-disclosure">{PRIVACY_DISCLOSURE_NOTE}</p>
    </section>
  )
}
