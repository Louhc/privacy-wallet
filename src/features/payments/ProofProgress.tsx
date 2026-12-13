import type { Progress } from '../../backend/client'

export interface ProofProgressProps {
  readonly progress: Progress
  readonly proofCount?: string | undefined
  readonly onDismiss: () => void
}

export function ProofProgress({ progress, proofCount, onDismiss }: ProofProgressProps) {
  return (
    <section
      className="pw-proof-progress"
      aria-label="Proof progress"
      tabIndex={-1}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onDismiss()
        }
      }}
    >
      <h3 className="pw-subsection-title">Proof progress</h3>
      <dl className="pw-meta-grid">
        <div className="pw-meta-item">
          <dt>Actual service stage</dt>
          <dd data-testid="proof-stage">{progress.stage}</dd>
        </div>
        <div className="pw-meta-item">
          <dt>Channel sequence</dt>
          <dd data-testid="proof-sequence">{progress.sequence}</dd>
        </div>
        {proofCount !== undefined ? (
          <div className="pw-meta-item">
            <dt>Proof count</dt>
            <dd>{proofCount}</dd>
          </div>
        ) : null}
      </dl>
      {progress.percent === undefined ? (
        <p>Measured percentage unavailable; the service stage and sequence remain authoritative.</p>
      ) : (
        <>
          <p>Measured progress: {progress.percent}%</p>
          <progress aria-label="Measured proof progress" max={100} value={progress.percent} />
        </>
      )}
      <p className="pw-hint">
        Dismissing this view stops observation only and does not cancel backend proof work.
        Return to this operation to read its latest authoritative state.
      </p>
      <button type="button" className="pw-button" onClick={onDismiss}>
        Dismiss proof progress
      </button>
    </section>
  )
}
