import type {
  Action,
  Artifact,
  ProofRequirement,
  Resource,
  SafeError,
  Sync,
  SyncAction,
} from '../../backend/client'
import type { CapabilityGates } from '../../app/bootstrap'
import type { NetworkAvailability } from '../../session/discovery'
import { StatusView } from '../../ui/StatusView'

export interface ReadinessPanelProps {
  readonly networkAvailability: NetworkAvailability
  readonly sync: Sync | null
  readonly syncError: SafeError | null
  readonly requirements: readonly ProofRequirement[]
  readonly artifacts: readonly Artifact[]
  readonly artifactsError: SafeError | null
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly pendingRecovery: string | null
  readonly recoveryError: SafeError | null
  readonly onStartSync: (action: SyncAction) => void
  readonly onPrepareArtifact: (resourceRef: Resource) => void
}

function artifactForRequirement(
  artifacts: readonly Artifact[],
  requirement: ProofRequirement,
): Artifact | null {
  return artifacts.find(
    artifact =>
      artifact.resourceRef.resourceId === requirement.resourceId &&
      artifact.resourceRef.version === requirement.version,
  ) ?? null
}

export function ReadinessPanel({
  networkAvailability,
  sync,
  syncError,
  requirements,
  artifacts,
  artifactsError,
  permissions,
  gates,
  pendingRecovery,
  recoveryError,
  onStartSync,
  onPrepareArtifact,
}: ReadinessPanelProps) {
  const canPrepare = gates.canPrepareArtifacts() && permissions.has('prepare')
  const syncReady = sync?.stage === 'ready'

  return (
    <div className="pw-readiness-panel">
      <h2 className="pw-panel-title">Readiness and recovery</h2>
      <p className="pw-hint">
        Private transfer and public withdrawal require ready synchronization and verified proof
        resources. Heights and download activity alone do not establish readiness.
      </p>

      {networkAvailability !== 'available' ? (
        <StatusView
          kind="unavailable"
          title="Network readiness unavailable"
          description="Private spending is blocked until current network configuration is available."
          safeError={syncError}
        />
      ) : null}

      {syncError && networkAvailability === 'available' ? (
        <StatusView
          kind="unavailable"
          title="Synchronization status unavailable"
          description="Private transfer and public withdrawal are blocked until synchronization can be read again."
          safeError={syncError}
        />
      ) : null}

      {sync ? (
        <section className="pw-readiness-item" aria-label="Synchronization status">
          <div className="pw-panel-header">
            <div>
              <h3 className="pw-subsection-title">Synchronization</h3>
              <p className="pw-hint" data-testid="sync-readiness-status">
                Stage: <strong>{sync.stage}</strong> · Height {sync.current} of {sync.target}
              </p>
              <p className="pw-hint" data-testid="eligibility-readiness-status">
                Eligibility: <strong>{sync.eligibilityStage}</strong>
              </p>
              {sync.unavailableReason ? (
                <p className="pw-disclosure">Eligibility recovery reason: {sync.unavailableReason}</p>
              ) : null}
            </div>
            {!syncReady && sync.canRetry && sync.supportedActions.includes('scan') && permissions.has('sync') ? (
              <button
                type="button"
                className="pw-button"
                disabled={pendingRecovery !== null}
                onClick={() => onStartSync('scan')}
              >
                {pendingRecovery === 'scan'
                  ? 'Starting synchronization…'
                  : sync.stage === 'failed'
                    ? 'Retry sync'
                    : 'Start sync'}
              </button>
            ) : null}
          </div>
          {sync.eligibilityStage !== 'ready' && sync.canRetry && permissions.has('sync') ? (
            <div className="pw-inline-fields">
              {sync.supportedActions.includes('refreshEligibility') ? (
                <button
                  type="button"
                  className="pw-button"
                  disabled={pendingRecovery !== null}
                  onClick={() => onStartSync('refreshEligibility')}
                >
                  {pendingRecovery === 'refreshEligibility' ? 'Refreshing eligibility…' : 'Refresh eligibility'}
                </button>
              ) : null}
              {sync.supportedActions.includes('retryProofs') ? (
                <button
                  type="button"
                  className="pw-button"
                  disabled={pendingRecovery !== null}
                  onClick={() => onStartSync('retryProofs')}
                >
                  {pendingRecovery === 'retryProofs' ? 'Retrying proofs…' : 'Retry proofs'}
                </button>
              ) : null}
            </div>
          ) : null}
          <p className="pw-disclosure">
            {syncReady && sync.eligibilityStage === 'ready'
              ? 'The service reports ready synchronization and eligibility.'
              : 'Affected actions: private transfer and public withdrawal. Ready scan height alone does not establish eligibility.'}
          </p>
        </section>
      ) : null}

      <section className="pw-readiness-item" aria-label="Proof resource status">
        <h3 className="pw-subsection-title">Proof resources</h3>
        {requirements.length === 0 ? (
          <p className="pw-hint">No common proof resources are required for this network.</p>
        ) : (
          <ul className="pw-readiness-list">
            {requirements.map(requirement => {
              const artifact = artifactForRequirement(artifacts, requirement)
              const verified = artifact?.stage === 'verified'
              const key = `${requirement.resourceId}:${requirement.version}`
              const canRecover = artifact !== null && artifact.canRetry && canPrepare
              return (
                <li key={key} className="pw-readiness-resource" data-testid={`artifact-${key}`}>
                  <div>
                    <strong>{requirement.resourceId}</strong> · Version {requirement.version}
                    <p className="pw-hint">
                      {artifact
                        ? `Stage: ${artifact.stage}. ${verified
                            ? 'The exact required version is verified.'
                            : 'Private transfer and public withdrawal are blocked until this exact version is verified.'}`
                        : 'Status unavailable. Private transfer and public withdrawal remain blocked.'}
                    </p>
                    {artifact?.unavailableReason ? (
                      <p className="pw-disclosure">Resource unavailable reason: {artifact.unavailableReason}</p>
                    ) : null}
                  </div>
                  {canRecover ? (
                    <button
                      type="button"
                      className="pw-button"
                      disabled={pendingRecovery !== null}
                      onClick={() => onPrepareArtifact(artifact.resourceRef)}
                    >
                      {pendingRecovery === `artifact:${key}`
                        ? 'Preparing resources…'
                        : 'Prepare resources'}
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
        {artifactsError ? (
          <StatusView
            kind="unavailable"
            title="Proof resource status incomplete"
            description="Missing status is treated as unverified; no resource is assumed ready."
            safeError={artifactsError}
          />
        ) : null}
      </section>

      {recoveryError ? (
        <StatusView
          kind="error"
          title="Recovery request was not accepted"
          description="Read current status before choosing another recovery action."
          safeError={recoveryError}
        />
      ) : null}
    </div>
  )
}
