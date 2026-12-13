import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Account,
  Action,
  Artifact,
  AuthorizationInteraction,
  BackendClient,
  Destination,
  GasAsset,
  Intent,
  Method,
  Network,
  NetworkStatus,
  Operation,
  OperationAuthPurpose,
  PrivateBalances,
  Progress,
  PublicBalances,
  SafeError,
  Scope,
  Sync,
  WriteCoordinator,
} from '../../backend/client'
import type { DiscoveredAsset } from '../../session/discovery'
import { canonicalValueEqual } from '../../session/records'
import { formatSafeErrorForDisplay } from '../../session/privacy'
import type { PaymentRecovery } from '../../session/recovery'
import { ContactPicker } from '../contacts/ContactPicker'
import { validateAssetDecimals } from '../holdings/amounts'
import { ExecutionControls } from './ExecutionControls'
import { OperationStatus } from './OperationStatus'
import { PaymentForm, type PaymentDraft } from './PaymentForm'
import { PaymentReview } from './PaymentReview'
import { ProofProgress } from './ProofProgress'
import { useQuote } from './useQuote'

export interface PaymentFlowProps {
  readonly kind: 'transfer' | 'unshield'
  readonly client: BackendClient
  readonly coordinator: WriteCoordinator
  readonly recovery: PaymentRecovery
  readonly scope: Scope
  readonly generation: number
  readonly network: Network
  readonly networkStatus: Extract<NetworkStatus, { available: true }>
  readonly assets: readonly DiscoveredAsset[]
  readonly gasAsset?: GasAsset | null
  readonly configEpoch?: number
  readonly preferredMethod?: Method
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly locked: boolean
  readonly nowMs?: () => number
}

type PrivatePaymentIntent = Extract<Intent, { kind: 'transfer' | 'unshield' }>

function toIntent(scope: Scope, draft: PaymentDraft): PrivatePaymentIntent {
  const base = {
    scope: { walletId: scope.walletId, chainId: scope.chainId },
    assetId: draft.assetId,
    units: draft.units,
    amountMode: draft.amountMode,
    method: draft.method,
    ...(draft.method === 'broadcaster' && draft.feeAssetId !== undefined
      ? { feeAssetId: draft.feeAssetId }
      : {}),
    ...(draft.method === 'selfRelay' && draft.accountId !== undefined
      ? { accountId: draft.accountId }
      : {}),
  }
  return draft.kind === 'transfer'
    ? {
        ...base,
        kind: 'transfer',
        destination: structuredClone(draft.destination),
        ...(draft.senderVisibility !== undefined
          ? { senderVisibility: draft.senderVisibility }
          : {}),
      }
    : { ...base, kind: 'unshield', destination: structuredClone(draft.destination) }
}

export function PaymentFlow({
  kind,
  client,
  coordinator,
  recovery,
  scope,
  generation,
  network,
  networkStatus,
  assets,
  gasAsset = null,
  configEpoch = 0,
  preferredMethod,
  permissions,
  gates,
  locked,
  nowMs = Date.now,
}: PaymentFlowProps) {
  const [draft, setDraft] = useState<PaymentDraft | null>(null)
  const [selectedContactDestination, setSelectedContactDestination] = useState<Destination | null>(null)
  const [reviewConsent, setReviewConsent] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [privateBalances, setPrivateBalances] = useState<PrivateBalances | null>(null)
  const [privateBalancesError, setPrivateBalancesError] = useState<SafeError | null>(null)
  const [publicBalances, setPublicBalances] = useState<PublicBalances | null>(null)
  const [publicBalancesError, setPublicBalancesError] = useState<SafeError | null>(null)
  const [sync, setSync] = useState<Sync | null>(null)
  const [syncError, setSyncError] = useState<SafeError | null>(null)
  const [artifacts, setArtifacts] = useState<readonly Artifact[]>([])
  const [artifactsError, setArtifactsError] = useState<SafeError | null>(null)
  const [quoteArtifacts, setQuoteArtifacts] = useState<readonly Artifact[]>([])
  const [quoteArtifactsVersion, setQuoteArtifactsVersion] = useState(0)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [actionPending, setActionPending] = useState(false)
  const [preparationPending, setPreparationPending] = useState(false)
  const [actionError, setActionError] = useState<SafeError | null>(null)
  const [proofProgress, setProofProgress] = useState<Progress | null>(null)
  const [proofDismissed, setProofDismissed] = useState(false)
  const [, forceUpdate] = useState(0)
  const readToken = useRef(0)
  const actionPendingRef = useRef(false)
  const proofDismissedRef = useRef(false)
  const proofSequenceRef = useRef<bigint | null>(null)

  const isCurrent = useCallback(() => generation > 0 && !locked, [generation, locked])
  const idleIntent = useMemo<PrivatePaymentIntent>(() => kind === 'transfer'
    ? {
        kind,
        scope,
        assetId: assets[0]?.asset.assetId ?? 'unselected',
        units: '1',
        amountMode: 'recipientNet',
        destination: { kind: 'private', applicability: 'universal', value: 'unselected' },
        method: networkStatus.methods[0] ?? 'broadcaster',
      }
    : {
        kind,
        scope,
        assetId: assets[0]?.asset.assetId ?? 'unselected',
        units: '1',
        amountMode: 'recipientNet',
        destination: { kind: 'public', chainId: scope.chainId, value: 'unselected' },
        method: networkStatus.methods[0] ?? 'broadcaster',
      }, [kind, scope.walletId, scope.chainId, assets, networkStatus.methods])
  const intent = useMemo(() => draft ? toIntent(scope, draft) : null, [scope.walletId, scope.chainId, draft])
  const quoteHook = useQuote({
    client,
    recovery,
    intent: intent ?? idleIntent,
    configEpoch,
    nowMs,
  })
  const quote = quoteHook.quote
  const operation: Operation | null = quoteHook.snapshot?.operation ?? null
  const blocked = quoteHook.blocked || locked || actionPending || preparationPending

  useEffect(() => coordinator.subscribe(() => forceUpdate(value => value + 1)), [coordinator])

  useEffect(() => {
    if (recovery.resetResolved()) forceUpdate(value => value + 1)
  }, [recovery])

  useEffect(() => {
    setReviewConsent(false)
    setActionError(null)
  }, [draft, configEpoch, generation])

  useEffect(() => {
    proofDismissedRef.current = false
    setProofDismissed(false)
    setProofProgress(null)
    proofSequenceRef.current = null
  }, [operation?.operationId, generation])

  useEffect(() => {
    const token = ++readToken.current
    let active = true
    void (async () => {
      const accountReply = await client.getPublicAccount({ scope })
      if (!active || token !== readToken.current) return
      const currentAccount = accountReply.ok ? accountReply.result : null
      setAccount(currentAccount)
      const [balancesReply, syncReply, publicReply] = await Promise.all([
        client.getPrivateBalances({ scope }),
        client.getSyncStatus({ scope }),
        currentAccount?.kind === 'linked'
          ? client.getPublicBalances({ scope, accountId: currentAccount.accountId })
          : Promise.resolve(null),
      ])
      if (!active || token !== readToken.current) return
      if (balancesReply.ok) {
        setPrivateBalances(balancesReply.result)
        setPrivateBalancesError(null)
      } else {
        setPrivateBalances(null)
        setPrivateBalancesError(balancesReply.error)
      }
      if (syncReply.ok) {
        setSync(syncReply.result)
        setSyncError(null)
      } else {
        setSync(null)
        setSyncError(syncReply.error)
      }
      if (publicReply === null) {
        setPublicBalances(null)
        setPublicBalancesError(null)
      } else if (publicReply.ok) {
        setPublicBalances(publicReply.result)
        setPublicBalancesError(null)
      } else {
        setPublicBalances(null)
        setPublicBalancesError(publicReply.error)
      }
      const artifactReplies = await Promise.all(networkStatus.proofResources.map(requirement =>
        client.getArtifactStatus({
          resourceRef: { scope, resourceId: requirement.resourceId, version: requirement.version },
        }),
      ))
      if (!active || token !== readToken.current) return
      const loaded: Artifact[] = []
      let artifactError: SafeError | null = null
      for (const reply of artifactReplies) {
        if (reply.ok) loaded.push(reply.result)
        else artifactError ??= reply.error
      }
      setArtifacts(loaded)
      setArtifactsError(artifactError)
    })()
    return () => {
      active = false
    }
  }, [client, scope.walletId, scope.chainId, generation, refreshVersion, networkStatus.proofResources])

  useEffect(() => client.onRefresh(notice => {
    if (notice.topic === 'balances' || notice.topic === 'network') {
      setRefreshVersion(version => version + 1)
    }
  }), [client])

  useEffect(() => {
    let active = true
    if (!quote) {
      setQuoteArtifacts([])
      return () => {
        active = false
      }
    }
    void Promise.all(quote.resources.map(resourceRef => client.getArtifactStatus({ resourceRef })))
      .then(replies => {
        if (!active) return
        setQuoteArtifacts(replies.flatMap(reply => reply.ok ? [reply.result] : []))
      })
    return () => {
      active = false
    }
  }, [client, quote, quoteArtifactsVersion, refreshVersion])

  const readinessReasons: string[] = []
  if (locked) readinessReasons.push('The wallet is locked; private payment execution is disabled.')
  if (!permissions.has(kind)) readinessReasons.push(`Current wallet permissions do not allow ${kind}.`)
  if (!gates.canPerformAction(kind)) readinessReasons.push(`Current service capabilities do not support ${kind}.`)
  if (!gates.canSpendPrivately()) readinessReasons.push('Private spending authority is unavailable.')
  if (!privateBalances || privateBalancesError || privateBalances.eligibilityStatus !== 'ready') {
    readinessReasons.push('Eligible private balances are unavailable or not ready.')
  }
  if (!sync || syncError || sync.stage !== 'ready' || sync.eligibilityStage !== 'ready') {
    readinessReasons.push('Synchronization and eligibility must be ready.')
  }
  if (artifactsError) readinessReasons.push('Required proof resource status is unavailable.')
  for (const requirement of networkStatus.proofResources) {
    if (!artifacts.some(artifact =>
      artifact.stage === 'verified' &&
      artifact.resourceRef.resourceId === requirement.resourceId &&
      artifact.resourceRef.version === requirement.version)) {
      readinessReasons.push(`Proof resource ${requirement.resourceId} version ${requirement.version} is not verified.`)
    }
  }
  if (intent?.method === 'selfRelay') {
    if (
      networkStatus.gasAsset.chainId !== network.chainId ||
      !validateAssetDecimals(networkStatus.gasAsset.decimals).ok
    ) {
      readinessReasons.push('Network gas asset precision or network identity is invalid; Self-Relay is disabled.')
    }
    if (account?.kind !== 'linked' || !account.signerAvailable || !gates.canSign()) {
      readinessReasons.push('Self-Relay requires an available linked public signer.')
    }
    if (!publicBalances || publicBalancesError || !/^[1-9][0-9]*$/.test(publicBalances.gas.units)) {
      readinessReasons.push('Self-Relay requires available public payer gas.')
    }
  }

  const missingQuoteResources = quote
    ? quote.resources.filter(resource => !quoteArtifacts.some(artifact =>
        artifact.stage === 'verified' &&
        artifact.resourceRef.resourceId === resource.resourceId &&
        artifact.resourceRef.version === resource.version &&
        artifact.resourceRef.scope.walletId === resource.scope.walletId &&
        artifact.resourceRef.scope.chainId === resource.scope.chainId))
    : []
  const proofTermsValid = operation !== null && quote !== null &&
    canonicalValueEqual(operation.quote, quote) &&
    quote.deploymentId === networkStatus.deploymentId &&
    Date.parse(quote.expiresAt) > nowMs() &&
    missingQuoteResources.length === 0

  function editPayment(): void {
    setDraft(null)
    setReviewConsent(false)
    setActionError(null)
    setSelectedContactDestination(null)
    quoteHook.invalidate()
  }

  async function requestEstimate(): Promise<void> {
    setActionError(null)
    await quoteHook.estimate()
    forceUpdate(value => value + 1)
  }

  async function confirmAndCreate(): Promise<void> {
    if (!quote || !reviewConsent) return
    setActionError(null)
    await quoteHook.confirm(quote)
    forceUpdate(value => value + 1)
  }

  async function reconcile(): Promise<void> {
    await quoteHook.reconcile()
    setRefreshVersion(version => version + 1)
    forceUpdate(value => value + 1)
  }

  async function cancel(): Promise<void> {
    await quoteHook.cancel()
    forceUpdate(value => value + 1)
  }

  async function preparePaymentResources(): Promise<void> {
    if (!quote || preparationPending || blocked) return
    setPreparationPending(true)
    setActionError(null)
    try {
      for (const resourceRef of missingQuoteResources) {
        const outcome = await coordinator.execute(
          'ensure_artifacts',
          { resourceRef },
          {
            idempotencyKey: coordinator.generateIdempotencyKey('artifact'),
            actionKey: `payment-artifact:${resourceRef.scope.walletId}:${resourceRef.scope.chainId}:${resourceRef.resourceId}:${resourceRef.version}`,
          },
        )
        if (outcome.status === 'rejected' || outcome.status === 'unresolved') {
          setActionError(outcome.error)
          return
        }
        if (outcome.status !== 'completed') return
      }
      setQuoteArtifactsVersion(version => version + 1)
      setRefreshVersion(version => version + 1)
    } finally {
      setPreparationPending(false)
      forceUpdate(value => value + 1)
    }
  }

  async function startProof(): Promise<void> {
    if (
      !operation ||
      !quote ||
      !proofTermsValid ||
      !operation.allowedNext.includes('prove') ||
      operation.authorization.privateSpend !== 'granted' ||
      !permissions.has('prove') ||
      !gates.canPerformAction('prove') ||
      blocked ||
      actionPendingRef.current
    ) return
    actionPendingRef.current = true
    setActionPending(true)
    setActionError(null)
    proofDismissedRef.current = false
    setProofDismissed(false)
    proofSequenceRef.current = null
    try {
      const outcomeError = await recovery.execute('prove', quote, {
        onProgress: progress => {
          const sequence = BigInt(progress.sequence)
          if (proofSequenceRef.current !== null && sequence <= proofSequenceRef.current) return
          proofSequenceRef.current = sequence
          if (!proofDismissedRef.current && isCurrent()) setProofProgress(progress)
        },
      })
      if (!isCurrent()) return
      setActionError(outcomeError)
      await quoteHook.reconcile()
      const resolvedProgress = recovery.snapshot()?.operation.progress
      if (resolvedProgress) {
        const sequence = BigInt(resolvedProgress.sequence)
        if (proofSequenceRef.current === null || sequence > proofSequenceRef.current) {
          proofSequenceRef.current = sequence
          if (!proofDismissedRef.current) setProofProgress(resolvedProgress)
        }
      }
    } finally {
      actionPendingRef.current = false
      setActionPending(false)
      forceUpdate(value => value + 1)
    }
  }

  const displayedError = actionError ?? quoteHook.error
  const formattedError = displayedError ? formatSafeErrorForDisplay(displayedError) : null
  const currentProof = proofProgress ?? operation?.progress ?? null
  const title = kind === 'transfer' ? 'Send private transfer' : 'Withdraw to public address'
  const proveDisabled =
    blocked ||
    !proofTermsValid ||
    !operation?.allowedNext.includes('prove') ||
    operation.authorization.privateSpend !== 'granted' ||
    !permissions.has('prove') ||
    !gates.canPerformAction('prove') ||
    readinessReasons.length > 0

  return (
    <section className="pw-panel" aria-label={title}>
      <h2 className="pw-panel-title">{title}</h2>
      <p className="pw-hint">
        Review the exact recipient, net proceeds, debits, whole-input holds and privacy consequences.
        Private spending authorization precedes proof; public Self-Relay signing is separate.
      </p>

      {permissions.has('contacts') && gates.canPerformAction('contacts') ? (
        <ContactPicker
          client={client}
          walletId={scope.walletId}
          chainId={scope.chainId}
          kind={kind}
          onSelect={destination => {
            editPayment()
            setSelectedContactDestination(destination)
          }}
        />
      ) : null}

      <PaymentForm
        kind={kind}
        selectedDestination={selectedContactDestination}
        {...(preferredMethod ? { preferredMethod } : {})}
        assets={assets}
        network={network}
        networkStatus={networkStatus}
        privateBalances={privateBalances}
        privateBalancesError={privateBalancesError}
        publicBalances={publicBalances}
        publicBalancesError={publicBalancesError}
        sync={sync}
        syncError={syncError}
        artifacts={artifacts}
        artifactsError={artifactsError}
        account={account}
        permissions={permissions}
        gates={gates}
        onEdit={editPayment}
        onSubmit={next => {
          setDraft(next)
          setReviewConsent(false)
          setActionError(null)
        }}
      />

      <div className="pw-actions">
        <button
          type="button"
          className="pw-button"
          disabled={blocked || !intent || !recovery.canEstimate() || readinessReasons.length > 0}
          onClick={() => void requestEstimate()}
        >
          Request estimate
        </button>
        <button
          type="button"
          className="pw-button"
          disabled={actionPending || preparationPending}
          onClick={() => setRefreshVersion(version => version + 1)}
        >
          Refresh payment prerequisites
        </button>
        <button
          type="button"
          className="pw-button"
          disabled={!recovery.canReconcile()}
          onClick={() => void reconcile()}
        >
          Reconcile operation
        </button>
        <button
          type="button"
          className="pw-button"
          disabled={blocked || !operation?.allowedNext.includes('cancel')}
          onClick={() => void cancel()}
        >
          Cancel operation
        </button>
      </div>

      {formattedError ? (
        <div className="pw-review-change" role="alert" data-testid="payment-flow-error">
          <strong>{formattedError.title}</strong>
          <p>{formattedError.guidance} {formattedError.retryGuidance}</p>
        </div>
      ) : null}

      {quote ? (
        <>
          {missingQuoteResources.length > 0 ? (
            <section className="pw-gate-status pw-gate-blocked" aria-label="Payment proof resources">
              <strong>Payment proof resources are not verified.</strong>
              <ul className="pw-gate-reasons">
                {missingQuoteResources.map(resource => (
                  <li key={`${resource.resourceId}:${resource.version}`}>
                    {resource.resourceId} version {resource.version}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="pw-button"
                disabled={blocked || !permissions.has('prepare') || !gates.canPrepareArtifacts()}
                onClick={() => void preparePaymentResources()}
              >
                {preparationPending ? 'Preparing payment resources…' : 'Prepare payment resources'}
              </button>
            </section>
          ) : null}
          <PaymentReview
            quote={quote}
            network={network}
            assets={assets.filter(item => item.asset.chainId === network.chainId).map(item => item.asset)}
            gasAsset={gasAsset}
            consentAccepted={reviewConsent}
            onConsentChange={setReviewConsent}
          />
          <button
            type="button"
            className="pw-button pw-button-primary"
            disabled={blocked || !reviewConsent || missingQuoteResources.length > 0 || readinessReasons.length > 0}
            onClick={() => void confirmAndCreate()}
          >
            Confirm and create operation
          </button>
        </>
      ) : (
        <p className="pw-hint" role="status">
          {operation
            ? 'Showing the authoritative operation. Reconcile or cancel existing work before a new estimate.'
            : `Complete the ${kind === 'transfer' ? 'private transfer' : 'public withdrawal'} details and request an estimate.`}
        </p>
      )}

      {operation ? (
        <>
          <OperationStatus
            operation={operation}
            privateBalances={quoteHook.snapshot?.privateBalances ?? null}
            assets={assets.map(item => item.asset)}
            gasAsset={gasAsset}
            transactions={quoteHook.snapshot?.transactions ?? []}
          />
          <div className="pw-actions">
            <button
              type="button"
              className="pw-button pw-button-primary"
              disabled={proveDisabled}
              onClick={() => void startProof()}
            >
              {actionPending ? 'Starting proof…' : 'Start proof generation'}
            </button>
          </div>
          {currentProof && operation.state === 'proving' && !proofDismissed ? (
            <ProofProgress
              progress={currentProof}
              proofCount={operation.proofCount}
              onDismiss={() => {
                proofDismissedRef.current = true
                setProofDismissed(true)
              }}
            />
          ) : null}
          {operation.state === 'proving' && proofDismissed ? (
            <button
              type="button"
              className="pw-button"
              onClick={() => {
                proofDismissedRef.current = false
                setProofDismissed(false)
                setProofProgress(operation.progress ?? null)
              }}
            >
              Show proof progress
            </button>
          ) : null}
          <ExecutionControls
            operation={operation}
            quote={quote}
            permissions={permissions}
            gates={gates}
            locked={locked}
            ready={readinessReasons.length === 0}
            {...(readinessReasons[0] !== undefined ? { readinessReason: readinessReasons[0] } : {})}
            blocked={blocked}
            expectedDeploymentId={networkStatus.deploymentId}
            nowMs={nowMs}
            onAuthorize={async (purpose: OperationAuthPurpose) => {
              const interaction: AuthorizationInteraction = gates.protectedInteractionsAllowed
                ? {
                    kind: 'protected',
                    purpose,
                    ...(operation.authorization.interactionRef !== undefined
                      ? { interactionRef: operation.authorization.interactionRef }
                      : {}),
                  }
                : { kind: 'sample', purpose }
              await quoteHook.authorize(interaction)
              forceUpdate(value => value + 1)
            }}
            onSubmit={async () => {
              await quoteHook.submit()
              forceUpdate(value => value + 1)
            }}
          />
        </>
      ) : null}
    </section>
  )
}
