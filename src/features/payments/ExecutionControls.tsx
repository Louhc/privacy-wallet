import { useRef, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type { Action, Operation, Quote } from '../../backend/client'
import { canonicalValueEqual } from '../../session/records'

export interface ExecutionControlsProps {
  readonly operation: Operation
  readonly quote: Quote | null
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly locked: boolean
  readonly ready: boolean
  readonly readinessReason?: string
  readonly blocked?: boolean
  readonly nowMs?: () => number
  readonly onAuthorize: () => void | Promise<void>
  readonly onSubmit: () => void | Promise<void>
}

type ExecutionAction = 'authorize' | 'submit'

export function ExecutionControls({
  operation,
  quote,
  permissions,
  gates,
  locked,
  ready,
  readinessReason,
  blocked = false,
  nowMs = Date.now,
  onAuthorize,
  onSubmit,
}: ExecutionControlsProps) {
  const [pending, setPending] = useState<ExecutionAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const pendingRef = useRef<ExecutionAction | null>(null)
  const intent = operation.quote.intent
  const commonReasons: string[] = []

  if (locked) commonReasons.push('Wallet is locked; execution controls are disabled.')
  if (!permissions.has(intent.kind)) {
    commonReasons.push(`Current wallet permissions do not allow ${intent.kind}.`)
  }
  if (!gates.canUseNetwork(intent.scope.chainId)) {
    commonReasons.push('Current service capabilities do not support this network.')
  }
  if (!gates.canPerformAction(intent.kind)) {
    commonReasons.push(`Current service capabilities do not support ${intent.kind}.`)
  }
  if (intent.kind !== 'shield' && !gates.canUseMethod(intent.method)) {
    commonReasons.push('The reviewed submission method is not currently supported.')
  }
  if (!ready) {
    commonReasons.push(readinessReason ?? 'Current execution prerequisites are not ready.')
  }
  if (blocked) commonReasons.push('A conflicting action is pending or unresolved.')
  if (!quote || !canonicalValueEqual(quote, operation.quote)) {
    commonReasons.push('A current quote matching the operation is required.')
  } else if (!(Date.parse(quote.expiresAt) > nowMs())) {
    commonReasons.push('The current quote has expired; review a new quote.')
  }

  const authorizationReasons = [...commonReasons]
  if (!operation.allowedNext.includes('authorize')) {
    authorizationReasons.push('The service does not currently offer sample authorization.')
  }
  if (!permissions.has('authorize')) {
    authorizationReasons.push('Current wallet permissions do not allow authorization.')
  }
  if (!gates.canPerformAction('authorize')) {
    authorizationReasons.push('Current service capabilities do not support authorization.')
  }
  if (!gates.canSign()) {
    authorizationReasons.push('Explicit sample authorization is unavailable.')
  }

  const submissionReasons = [...commonReasons]
  if (!operation.allowedNext.includes('submit')) {
    submissionReasons.push('The service does not currently offer submission.')
  }
  if (!permissions.has('submit')) {
    submissionReasons.push('Current wallet permissions do not allow submission.')
  }
  if (!gates.canPerformAction('submit')) {
    submissionReasons.push('Current service capabilities do not support submission.')
  }

  const reasons = [...new Set([...authorizationReasons, ...submissionReasons])]
  const authorizeDisabled = pending !== null || authorizationReasons.length > 0
  const submitDisabled = pending !== null || submissionReasons.length > 0

  async function run(action: ExecutionAction): Promise<void> {
    if (pendingRef.current !== null) return
    if (action === 'authorize' ? authorizeDisabled : submitDisabled) return
    pendingRef.current = action
    setPending(action)
    setActionError(null)
    try {
      await (action === 'authorize' ? onAuthorize() : onSubmit())
    } catch {
      setActionError('The action outcome is unavailable; review the current operation state.')
    } finally {
      pendingRef.current = null
      setPending(null)
    }
  }

  return (
    <section className="pw-execution-controls" aria-label="Operation execution">
      <h3 className="pw-subsection-title">Explicit operation execution</h3>
      <p className="pw-hint">Authorization uses a sample interaction. Submission proceeds only for the exact reviewed quote and service-offered transition.</p>
      <div className="pw-actions">
        <button
          type="button"
          className="pw-button"
          disabled={authorizeDisabled}
          onClick={() => void run('authorize')}
        >
          {pending === 'authorize' ? 'Authorizing…' : 'Authorize with sample interaction'}
        </button>
        <button
          type="button"
          className="pw-button pw-button-primary"
          disabled={submitDisabled}
          onClick={() => void run('submit')}
        >
          {pending === 'submit' ? 'Submitting…' : 'Submit operation'}
        </button>
      </div>
      <div className="pw-execution-status" role="status">
        {pending ? <p>Waiting for the current action; conflicting controls are disabled.</p> : null}
        {actionError ? <p>{actionError}</p> : null}
        {reasons.length > 0 ? (
          <ul>
            {reasons.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        ) : <p>Current service, quote, permission, capability, and readiness checks permit an offered action.</p>}
      </div>
    </section>
  )
}
