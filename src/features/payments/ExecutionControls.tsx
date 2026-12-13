import { useRef, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Action,
  Id,
  Operation,
  OperationAuthPurpose,
  Quote,
} from '../../backend/client'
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
  readonly expectedDeploymentId?: Id | null
  readonly nowMs?: () => number
  readonly onAuthorize: (purpose: OperationAuthPurpose) => void | Promise<void>
  readonly onSubmit: () => void | Promise<void>
}

type ExecutionAction = 'authorize' | 'submit'

function resolveActivePurpose(operation: Operation): OperationAuthPurpose | null {
  if (operation.authorization.nextPurpose !== undefined) {
    return operation.authorization.nextPurpose
  }
  const { intent } = operation.quote
  if (intent.kind === 'shield') {
    return operation.authorization.publicSign !== 'granted' ? 'publicSign' : null
  }
  if (operation.authorization.privateSpend !== 'granted') {
    return 'privateSpend'
  }
  if (intent.method === 'selfRelay' && operation.authorization.publicSign !== 'granted') {
    return 'publicSign'
  }
  return null
}

function hasRequiredAuthorizations(operation: Operation): boolean {
  const { intent } = operation.quote
  if (intent.kind === 'shield') {
    return operation.authorization.publicSign === 'granted'
  }
  if (intent.method === 'broadcaster') {
    return operation.authorization.privateSpend === 'granted'
  }
  return (
    operation.authorization.privateSpend === 'granted' &&
    operation.authorization.publicSign === 'granted'
  )
}

function authorizationButtonLabel(
  gates: CapabilityGates,
  explicitNextPurpose: OperationAuthPurpose | undefined,
  effectivePurpose: OperationAuthPurpose | null,
  pending: boolean,
): string {
  if (pending) {
    if (gates.protectedInteractionsAllowed) {
      return effectivePurpose === 'privateSpend'
        ? 'Waiting for protected private spending authorization…'
        : effectivePurpose === 'publicSign'
          ? 'Waiting for protected public signing…'
          : 'Authorizing with service…'
    }
    return 'Authorizing…'
  }

  if (gates.protectedInteractionsAllowed) {
    if (effectivePurpose === 'privateSpend') return 'Authorize private spending with service'
    if (effectivePurpose === 'publicSign') return 'Authorize public signing with service'
    return 'Authorize with service'
  }

  if (gates.sampleInteractionsAllowed) {
    if (explicitNextPurpose === 'privateSpend') {
      return 'Authorize with sample interaction (private spending)'
    }
    if (explicitNextPurpose === 'publicSign') {
      return 'Authorize with sample interaction (public signing)'
    }
    return 'Authorize with sample interaction'
  }

  return 'Authorization unavailable'
}

export function ExecutionControls({
  operation,
  quote,
  permissions,
  gates,
  locked,
  ready,
  readinessReason,
  blocked = false,
  expectedDeploymentId = null,
  nowMs = Date.now,
  onAuthorize,
  onSubmit,
}: ExecutionControlsProps) {
  const [pending, setPending] = useState<ExecutionAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const pendingRef = useRef<ExecutionAction | null>(null)
  const intent = operation.quote.intent
  const activePurpose = resolveActivePurpose(operation)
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
  if (expectedDeploymentId !== null && operation.quote.deploymentId !== expectedDeploymentId) {
    commonReasons.push('The network deployment changed; review a new quote.')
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
    authorizationReasons.push('The service does not currently offer authorization.')
  }
  if (!permissions.has('authorize')) {
    authorizationReasons.push('Current wallet permissions do not allow authorization.')
  }
  if (!gates.canPerformAction('authorize')) {
    authorizationReasons.push('Current service capabilities do not support authorization.')
  }
  if (!activePurpose) {
    authorizationReasons.push('No authorization purpose is currently pending.')
  } else if (!gates.canAuthorizePurpose(activePurpose)) {
    authorizationReasons.push(
      activePurpose === 'privateSpend'
        ? 'Private spending authorization is unavailable for this session.'
        : 'Public signing authorization is unavailable for this session.',
    )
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
  if (!hasRequiredAuthorizations(operation)) {
    submissionReasons.push('All required purpose-specific authorizations must be granted before submission.')
  }

  const reasons = [...new Set([...authorizationReasons, ...submissionReasons])]
  const authorizeDisabled = pending !== null || authorizationReasons.length > 0
  const submitDisabled = pending !== null || submissionReasons.length > 0

  async function run(action: ExecutionAction): Promise<void> {
    if (pendingRef.current !== null) return
    if (action === 'authorize' ? authorizeDisabled : submitDisabled) return
    if (action === 'authorize' && !activePurpose) return
    pendingRef.current = action
    setPending(action)
    setActionError(null)
    try {
      await (action === 'authorize' ? onAuthorize(activePurpose!) : onSubmit())
    } catch {
      setActionError('The action outcome is unavailable; review the current operation state.')
    } finally {
      pendingRef.current = null
      setPending(null)
    }
  }

  const modeHint = gates.protectedInteractionsAllowed
    ? 'Authorization uses a service-managed protected interaction bound to the specific purpose below. Submission proceeds only for the exact reviewed quote and service-offered transition.'
    : gates.sampleInteractionsAllowed
      ? 'Authorization uses a sample interaction bound to the specific purpose below. Submission proceeds only for the exact reviewed quote and service-offered transition.'
      : 'Authorization is currently unavailable. Submission proceeds only for the exact reviewed quote and service-offered transition.'

  return (
    <section className="pw-execution-controls" aria-label="Operation execution">
      <h3 className="pw-subsection-title">Explicit operation execution</h3>
      <p className="pw-hint">{modeHint}</p>

      <dl className="pw-meta-grid" data-testid="execution-authorization">
        <div className="pw-meta-item">
          <dt>Private spending authorization</dt>
          <dd>{operation.authorization.privateSpend}</dd>
        </div>
        <div className="pw-meta-item">
          <dt>Public signing authorization</dt>
          <dd>{operation.authorization.publicSign}</dd>
        </div>
        <div className="pw-meta-item" data-testid="execution-next-purpose">
          <dt>Next authorization purpose</dt>
          <dd>
            {activePurpose === 'privateSpend'
              ? 'Private spending (authorizes spending private funds before proof generation; separate from public signing and submission)'
              : activePurpose === 'publicSign'
                ? 'Public signing (authorizes signing the public transaction; separate from token approval and private spending)'
                : 'None pending'}
          </dd>
        </div>
      </dl>

      <div className="pw-actions">
        <button
          type="button"
          className="pw-button"
          disabled={authorizeDisabled}
          onClick={() => void run('authorize')}
        >
          {authorizationButtonLabel(
            gates,
            operation.authorization.nextPurpose,
            activePurpose,
            pending === 'authorize',
          )}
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
