import { useState } from 'react'
import type {
  ImportChoice,
  Onboarded,
  SafeError,
  WalletSetup,
  WalletType,
} from '../../backend/client'
import type { CapabilityGates } from '../../app/bootstrap'
import { StatusView } from '../../ui/StatusView'

export interface ProtectedOnboardingProps {
  readonly gates: CapabilityGates
  readonly pending: boolean
  readonly error: SafeError | null
  readonly lastOnboarded: Onboarded | null
  readonly onCreate: (setup: WalletSetup) => Promise<unknown>
  readonly onRestore: (choice: ImportChoice) => Promise<unknown>
}

export function ProtectedOnboarding({
  gates,
  pending,
  error,
  lastOnboarded,
  onCreate,
  onRestore,
}: ProtectedOnboardingProps) {
  const [restoreWalletType, setRestoreWalletType] = useState<WalletType>('full')
  if (!gates.createProtected && !gates.restoreProtected) return null

  const resumable = lastOnboarded?.status === 'pending' || lastOnboarded?.status === 'interrupted'
    ? lastOnboarded
    : null

  function createWallet(interactionRef?: string): void {
    if (pending || !gates.createProtected) return
    void onCreate({
      kind: 'protected',
      purpose: 'createWallet',
      walletType: 'full',
      ...(interactionRef !== undefined ? { interactionRef } : {}),
    })
  }

  function restoreWallet(interactionRef?: string): void {
    if (pending || !gates.restoreProtected) return
    void onRestore({
      kind: 'protected',
      purpose: 'restoreWallet',
      walletType: restoreWalletType,
      ...(interactionRef !== undefined ? { interactionRef } : {}),
    })
  }

  function resume(): void {
    if (!resumable) return
    if (resumable.purpose === 'createWallet') createWallet(resumable.interactionRef)
    else restoreWallet(resumable.interactionRef)
  }

  return (
    <section className="pw-panel" aria-label="Protected wallet setup">
      <h2 className="pw-panel-title">Service-managed wallet setup</h2>
      <p className="pw-hint">
        The wallet service opens a protected interaction. Recovery phrases, private keys,
        passwords, and other credentials are never entered in this page.
      </p>

      {error ? (
        <StatusView
          kind="error"
          title="Protected wallet setup did not complete"
          description="Review the service status and try the protected interaction again."
          safeError={error}
        />
      ) : null}

      {resumable ? (
        <div role="status">
          <p>Protected interaction {resumable.status}. The service can resume it safely.</p>
          <button
            type="button"
            className="pw-button pw-button-primary"
            onClick={resume}
            disabled={pending}
          >
            Resume protected interaction
          </button>
        </div>
      ) : null}
      {lastOnboarded?.status === 'declined' ? (
        <p role="status">Protected interaction declined. No wallet was created or restored.</p>
      ) : null}
      {lastOnboarded?.status === 'completed' ? (
        <p role="status">Protected interaction completed for {lastOnboarded.walletId}.</p>
      ) : null}

      <div className="pw-two-col">
        {gates.createProtected ? (
          <section className="pw-subsection" aria-label="Create protected wallet">
            <h3 className="pw-subsection-title">Create a full wallet</h3>
            <p className="pw-hint">Creation is completed by the service outside the WebView.</p>
            <button
              type="button"
              className="pw-button pw-button-primary"
              onClick={() => createWallet()}
              disabled={pending}
            >
              {pending ? 'Waiting for service…' : 'Create wallet with service'}
            </button>
          </section>
        ) : null}

        {gates.restoreProtected ? (
          <section className="pw-subsection" aria-label="Restore protected wallet">
            <h3 className="pw-subsection-title">Restore a wallet</h3>
            <div className="pw-field">
              <label className="pw-label" htmlFor="protected-restore-wallet-type">
                Restore wallet type
              </label>
              <select
                id="protected-restore-wallet-type"
                className="pw-select"
                value={restoreWalletType}
                disabled={pending || resumable !== null}
                onChange={event => setRestoreWalletType(event.target.value as WalletType)}
              >
                <option value="full">Full wallet</option>
                <option value="viewOnly">View-only wallet</option>
              </select>
            </div>
            <button
              type="button"
              className="pw-button"
              onClick={() => restoreWallet()}
              disabled={pending}
            >
              {pending ? 'Waiting for service…' : 'Restore wallet with service'}
            </button>
          </section>
        ) : null}
      </div>
    </section>
  )
}
