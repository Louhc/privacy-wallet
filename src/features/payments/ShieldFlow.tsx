import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Account,
  Action,
  Approval,
  AuthorizationInteraction,
  BackendClient,
  GasAsset,
  Id,
  Intent,
  Network,
  Operation,
  OperationAuthPurpose,
  Private,
  Public,
  PublicBalances,
  SafeError,
  Scope,
  ShieldPrepInteraction,
  WriteCoordinator,
} from '../../backend/client'
import type { DiscoveredAsset } from '../../session/discovery'
import { formatSafeErrorForDisplay } from '../../session/privacy'
import { canonicalValueEqual } from '../../session/records'
import { createPaymentRecovery } from '../../session/recovery'
import { ContactPicker } from '../contacts/ContactPicker'
import { ExecutionControls } from './ExecutionControls'
import { OperationStatus } from './OperationStatus'
import { PaymentReview } from './PaymentReview'
import { ShieldForm, type ShieldDraft } from './ShieldForm'
import { formatPaymentValue } from './payment-values'
import { useQuote } from './useQuote'

export interface ShieldFlowProps {
  readonly client: BackendClient
  readonly coordinator: WriteCoordinator
  readonly scope: Scope
  readonly generation: number
  readonly network: Network
  readonly assets: readonly DiscoveredAsset[]
  readonly gasAsset?: GasAsset | null
  readonly deploymentId?: Id | null
  readonly spender: Public | null
  readonly walletAddresses: readonly Private[]
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly locked: boolean
  readonly nowMs?: () => number
}

type ShieldIntent = Extract<Intent, { kind: 'shield' }>

/** Placeholder draft intent. It is never estimated, created or submitted. */
const IDLE_INTENT: ShieldIntent = {
  kind: 'shield',
  scope: { walletId: '', chainId: '' },
  assetId: '',
  units: '1',
  accountId: '',
  destination: { kind: 'private', applicability: 'restricted', chainId: '', value: '' },
  spender: { kind: 'public', chainId: '', value: '' },
}

function toIntent(scope: Scope, draft: ShieldDraft): ShieldIntent | null {
  if (!draft.assetId || !draft.units || !draft.accountId) return null
  return {
    kind: 'shield',
    scope: { walletId: scope.walletId, chainId: scope.chainId },
    assetId: draft.assetId,
    units: draft.units,
    accountId: draft.accountId,
    destination: structuredClone(draft.destination),
    spender: structuredClone(draft.spender),
  }
}

/**
 * Connects Shield entry, estimate, explicit review and consent, keyed creation, the
 * conditional separate approval consent, the refreshed allowance, the shared execution
 * controls, explicit submission and the authoritative operation status.
 *
 * The flow never infers a deposit from an approval and never advances past a transition
 * the service has not offered. Every write goes through the session write coordinator and
 * the shared recovery controller, so an unresolved write disables every conflicting action.
 */
export function ShieldFlow({
  client,
  coordinator,
  scope,
  generation,
  network,
  assets,
  gasAsset = null,
  deploymentId = null,
  spender,
  walletAddresses,
  permissions,
  gates,
  locked,
  nowMs = Date.now,
}: ShieldFlowProps) {
  const approvalConsentId = useId()
  const [draft, setDraft] = useState<ShieldDraft | null>(null)
  const [selectedContactDestination, setSelectedContactDestination] = useState<Private | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [publicBalances, setPublicBalances] = useState<PublicBalances | null>(null)
  const [publicBalancesError, setPublicBalancesError] = useState<SafeError | null>(null)
  const [configEpoch, setConfigEpoch] = useState(0)
  const [accountRefreshVersion, setAccountRefreshVersion] = useState(0)
  const [reviewConsent, setReviewConsent] = useState(false)
  const [approvalConsent, setApprovalConsent] = useState(false)
  const [approvalPending, setApprovalPending] = useState(false)
  const [prepPending, setPrepPending] = useState(false)
  const [prepInteractionRef, setPrepInteractionRef] = useState<Id | null>(null)
  const [prepNotice, setPrepNotice] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [, forceUpdate] = useState(0)
  const readToken = useRef(0)
  const approvalPendingRef = useRef(false)
  const prepPendingRef = useRef(false)
  const lastDeploymentRef = useRef<Id | null>(deploymentId)

  const isCurrent = useCallback(() => generation > 0 && !locked, [generation, locked])

  const recovery = useMemo(
    () => createPaymentRecovery(client, coordinator, scope, isCurrent),
    [client, coordinator, scope.walletId, scope.chainId, isCurrent],
  )

  const intent = useMemo(
    () => draft ? toIntent(scope, draft) : null,
    [scope.walletId, scope.chainId, draft],
  )

  const quoteHook = useQuote({
    client,
    recovery,
    intent: intent ?? IDLE_INTENT,
    configEpoch,
    nowMs,
  })

  const snapshot = quoteHook.snapshot
  const operation: Operation | null = snapshot?.operation ?? null
  const quote = quoteHook.quote
  const blocked = quoteHook.blocked || locked || approvalPending || prepPending
  const preparationRequired = account?.kind === 'linked' && account.shieldPreparation === 'required'

  useEffect(() => coordinator.subscribe(() => forceUpdate(value => value + 1)), [coordinator])

  // Any change to the reviewed draft, the current configuration or the session
  // invalidates every prior consent.
  useEffect(() => {
    setReviewConsent(false)
    setApprovalConsent(false)
    setNotice(null)
  }, [draft, configEpoch, generation])

  // Clear transient preparation references on lock, scope change, or generation advance.
  useEffect(() => {
    if (locked) {
      setPrepInteractionRef(null)
      setPrepNotice(null)
    }
  }, [locked, generation, scope.walletId, scope.chainId])

  // A changed deployment invalidates prior quotes and consent even on the same chain.
  useEffect(() => {
    if (lastDeploymentRef.current !== null && deploymentId !== lastDeploymentRef.current) {
      setConfigEpoch(epoch => epoch + 1)
    }
    lastDeploymentRef.current = deploymentId
  }, [deploymentId])

  // Current account and spender-specific public balances, read through the client only.
  useEffect(() => {
    const token = ++readToken.current
    let active = true
    setPublicBalances(null)
    setPublicBalancesError(null)
    void (async () => {
      const accountReply = await client.getPublicAccount({ scope })
      if (!active || token !== readToken.current) return
      const current = accountReply.ok ? accountReply.result : null
      setAccount(current)
      if (!accountReply.ok) {
        setPublicBalancesError(accountReply.error)
        return
      }
      if (!spender || current?.kind !== 'linked') return
      const balances = await client.getPublicBalances({ scope, accountId: current.accountId, spender })
      if (!active || token !== readToken.current) return
      if (balances.ok) setPublicBalances(balances.result)
      else setPublicBalancesError(balances.error)
    })()
    return () => {
      active = false
    }
  }, [client, scope.walletId, scope.chainId, spender, configEpoch, accountRefreshVersion, generation])

  // A changed or removed service spender invalidates the reviewed allowance and every prior consent.
  useEffect(() => {
    if (!draft) return
    if (!spender) {
      setConfigEpoch(epoch => epoch + 1)
      return
    }
    if (canonicalValueEqual(draft.spender, spender)) return
    setDraft(current => current ? { ...current, spender: structuredClone(spender) } : current)
    setConfigEpoch(epoch => epoch + 1)
  }, [spender, draft])

  useEffect(() => client.onRefresh(notice => {
    if (notice.topic === 'balances' || notice.topic === 'wallet') {
      setAccountRefreshVersion(version => version + 1)
    }
  }), [client])

  const assetList = useMemo(
    () => assets.filter(item => item.asset.chainId === network.chainId).map(item => item.asset),
    [assets, network.chainId],
  )

  const approvalTerms: Approval | null = operation?.quote.approval ?? null
  const approvalTransaction = snapshot?.transactions.find(tx => tx.role === 'approval') ?? null
  const approvalVisible = operation !== null && approvalTerms !== null
  const approvalOffered = approvalVisible && approvalTransaction === null &&
    operation.allowedNext.includes('approve')

  const readinessReasons: string[] = []
  if (locked) readinessReasons.push('The wallet is locked; Shield execution is disabled.')
  if (!permissions.has('shield')) {
    readinessReasons.push('Current wallet permissions do not allow shielding.')
  }
  if (!gates.canPerformAction('shield')) {
    readinessReasons.push('Current service capabilities do not support shielding.')
  }
  if (!gates.canSign()) {
    readinessReasons.push('Public signing authority is unavailable for this build.')
  }
  if (preparationRequired) {
    readinessReasons.push('Shield account preparation is required before continuing.')
  }
  if (operation?.state === 'approvalRequired') {
    readinessReasons.push('A confirmed token approval and a refreshed sufficient allowance are required first.')
  }
  if (operation?.state === 'approving') {
    readinessReasons.push('The approval outcome is not yet confirmed by the service.')
  }

  const approvalReasons: string[] = []
  if (blocked) approvalReasons.push('A conflicting action is pending or unresolved.')
  if (operation && !operation.allowedNext.includes('approve')) {
    approvalReasons.push('The service does not currently offer a token approval for this operation.')
  }
  if (!permissions.has('approve')) {
    approvalReasons.push('Current wallet permissions do not allow a token approval.')
  }
  if (!gates.canPerformAction('approve')) {
    approvalReasons.push('Current service capabilities do not support a token approval.')
  }
  if (operation) {
    if (!quote || !canonicalValueEqual(quote, operation.quote)) {
      approvalReasons.push('A current quote matching the operation is required before token approval.')
    } else if (!(Date.parse(quote.expiresAt) > nowMs())) {
      approvalReasons.push('The current quote has expired; review a new quote before token approval.')
    }
    if (deploymentId === null || operation.quote.deploymentId !== deploymentId) {
      approvalReasons.push('The network deployment changed or is unavailable; review a new quote before token approval.')
    }
  }

  function editShield(): void {
    setDraft(null)
    setReviewConsent(false)
    setApprovalConsent(false)
    setNotice(null)
    setSelectedContactDestination(null)
    quoteHook.invalidate()
  }

  async function requestEstimate(): Promise<void> {
    if (!intent) return
    setNotice(null)
    await quoteHook.estimate()
    forceUpdate(value => value + 1)
  }

  async function confirmAndCreate(): Promise<void> {
    if (!quote || !reviewConsent) return
    setNotice(null)
    await quoteHook.confirm(quote)
    forceUpdate(value => value + 1)
  }

  async function approveExactAmount(): Promise<void> {
    if (
      !operation ||
      !approvalTerms ||
      !approvalConsent ||
      approvalPendingRef.current ||
      !quote ||
      !canonicalValueEqual(quote, operation.quote) ||
      !(Date.parse(quote.expiresAt) > nowMs()) ||
      deploymentId === null ||
      operation.quote.deploymentId !== deploymentId ||
      approvalReasons.length > 0
    ) return
    approvalPendingRef.current = true
    setApprovalPending(true)
    setNotice(null)
    try {
      const error = await recovery.execute('approve', operation.quote, structuredClone(approvalTerms))
      if (error) {
        const safe = formatSafeErrorForDisplay(error)
        setNotice(`${safe.title}. ${safe.guidance} ${safe.retryGuidance}`)
      }
    } finally {
      approvalPendingRef.current = false
      setApprovalPending(false)
      forceUpdate(value => value + 1)
    }
  }

  async function reconcile(): Promise<void> {
    await quoteHook.reconcile()
    forceUpdate(value => value + 1)
  }

  async function cancel(): Promise<void> {
    await quoteHook.cancel()
    forceUpdate(value => value + 1)
  }

  async function prepareShieldAccount(): Promise<void> {
    if (
      !account ||
      account.kind !== 'linked' ||
      account.shieldPreparation !== 'required' ||
      prepPendingRef.current ||
      locked ||
      !permissions.has('prepareShield') ||
      !gates.canPrepareShield()
    ) {
      return
    }
    const interaction: ShieldPrepInteraction = gates.protectedInteractionsAllowed
      ? {
          kind: 'protected',
          purpose: 'shieldPreparation',
          ...(prepInteractionRef !== null ? { interactionRef: prepInteractionRef } : {}),
        }
      : {
          kind: 'sample',
          purpose: 'shieldPreparation',
        }
    prepPendingRef.current = true
    setPrepPending(true)
    setPrepNotice(null)
    try {
      const key = coordinator.generateIdempotencyKey()
      const conflictKey = JSON.stringify(['payments', scope.walletId, scope.chainId])
      const outcome = await coordinator.execute(
        'prepare_shield',
        { scope, accountId: account.accountId, interaction },
        {
          idempotencyKey: key,
          actionKey: `${conflictKey}:prepare_shield`,
          conflictKeys: [conflictKey],
        },
      )
      if (!isCurrent()) return
      if (outcome.status === 'completed') {
        const result = outcome.result
        if (result.status === 'ready') {
          setPrepInteractionRef(null)
          setPrepNotice(null)
          setNotice('Shield account preparation completed. No payment or approval was authorized.')
          setAccountRefreshVersion(version => version + 1)
        } else if (result.status === 'declined') {
          setPrepInteractionRef(null)
          setPrepNotice('Shield preparation was declined. No payment or approval was authorized.')
        } else {
          setPrepInteractionRef(result.interactionRef ?? null)
          setPrepNotice(
            `Shield preparation ${result.status}. Resume preparation explicitly when ready; no payment or approval was authorized.`,
          )
        }
      } else if (outcome.status === 'rejected' || outcome.status === 'unresolved') {
        const safe = formatSafeErrorForDisplay(outcome.error)
        setPrepNotice(`${safe.title}. ${safe.guidance} ${safe.retryGuidance}`)
      }
    } finally {
      prepPendingRef.current = false
      setPrepPending(false)
      forceUpdate(value => value + 1)
    }
  }

  function refuseShieldPreparation(): void {
    setPrepInteractionRef(null)
    setPrepNotice(
      'Shield preparation was refused. No payment or approval was authorized; quoting remains blocked until preparation is completed.',
    )
  }

  const estimateDisabled = blocked || preparationRequired || intent === null || !recovery.canEstimate()
  const prepDisabled =
    blocked ||
    !account ||
    account.kind !== 'linked' ||
    !account.signerAvailable ||
    !permissions.has('prepareShield') ||
    !gates.canPrepareShield()

  return (
    <section className="pw-panel" aria-label="Shield public tokens">
      <h2 className="pw-panel-title">Shield public tokens</h2>
      <p className="pw-hint">
        Shielding moves exact public tokens into the private balance. A token approval is a
        separate transaction and never deposits funds on its own.
      </p>

      {preparationRequired && account.kind === 'linked' ? (
        <section
          className="pw-panel"
          aria-label="Shield account preparation"
          data-testid="shield-preparation-panel"
        >
          <h3 className="pw-subsection-title">Shield account preparation required</h3>
          <p className="pw-hint">
            Purpose: <code>shieldPreparation</code> for linked public account{' '}
            <code>{account.accountId}</code>. Completing preparation enables Shield quotes without
            exposing secrets, approving a token spend, or authorizing a deposit. You may refuse
            preparation without approving any payment.
          </p>
          <div className="pw-actions">
            <button
              type="button"
              className="pw-button pw-button-primary"
              disabled={prepDisabled}
              onClick={() => void prepareShieldAccount()}
            >
              {prepPending
                ? 'Preparing account…'
                : prepInteractionRef
                  ? 'Resume Shield preparation'
                  : 'Prepare account for Shield'}
            </button>
            <button
              type="button"
              className="pw-button"
              disabled={prepPending}
              onClick={refuseShieldPreparation}
            >
              Refuse preparation
            </button>
          </div>
          {prepNotice ? (
            <p className="pw-hint" role="status">{prepNotice}</p>
          ) : null}
        </section>
      ) : null}

      {permissions.has('contacts') && gates.canPerformAction('contacts') ? (
        <ContactPicker
          client={client}
          walletId={scope.walletId}
          chainId={scope.chainId}
          kind="shield"
          onSelect={destination => {
            if (destination.kind !== 'private') return
            editShield()
            setSelectedContactDestination(structuredClone(destination))
          }}
        />
      ) : null}

      <ShieldForm
        assets={assets}
        gasAsset={gasAsset}
        network={network}
        account={account}
        publicBalances={publicBalances}
        publicBalancesError={publicBalancesError}
        spender={spender}
        walletAddresses={walletAddresses}
        selectedDestination={selectedContactDestination}
        permissions={permissions}
        gates={gates}
        onEdit={editShield}
        onSubmit={next => {
          setDraft(next)
          setReviewConsent(false)
          setApprovalConsent(false)
          setNotice(null)
        }}
      />

      <div className="pw-actions">
        <button
          type="button"
          className="pw-button"
          disabled={estimateDisabled}
          onClick={() => void requestEstimate()}
        >
          Request estimate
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
          disabled={blocked || operation === null || !operation.allowedNext.includes('cancel')}
          onClick={() => void cancel()}
        >
          Cancel operation
        </button>
      </div>

      <p className="pw-hint" data-testid="shield-flow-status" role="status">
        {notice ?? (quote
          ? 'Review the exact quote below before creating an operation.'
          : operation?.state === 'reviewRequired'
            ? 'The previous review is invalid because the current terms changed or expired. Cancel and reconcile this work before requesting a new review.'
            : operation
              ? 'Showing the authoritative operation snapshot. Request a new estimate only after reconciling this work.'
              : blocked
              ? 'The authoritative operation state is currently unavailable. Reconcile before continuing; no deposit is inferred.'
              : 'Enter an amount and destination, then request an estimate.')}
      </p>

      {quote ? (
        <>
          <PaymentReview
            quote={quote}
            network={network}
            assets={assetList}
            gasAsset={gasAsset}
            consentAccepted={reviewConsent}
            onConsentChange={setReviewConsent}
            materialChange={null}
          >
            {quote.beneficiary === 'external' ? (
              <p>
                This Shield sends funds from the linked public account to an external private
                recipient. It will not increase this wallet&apos;s private holdings, and no
                recipient balance or eligibility is exposed to the payer.
              </p>
            ) : (
              <p>
                Shielding moves funds from the linked public account into the private balance.
                A pending deposit is not spendable until the service reports it spendable.
              </p>
            )}
          </PaymentReview>
          <button
            type="button"
            className="pw-button pw-button-primary"
            disabled={blocked || !reviewConsent}
            onClick={() => void confirmAndCreate()}
          >
            Confirm and create operation
          </button>
        </>
      ) : null}

      {approvalVisible && approvalTerms ? (
        <section className="pw-approval-consent" aria-label="Token approval consent">
          <h3 className="pw-subsection-title">Separate token approval consent</h3>
          <p className="pw-hint">
            This approval authorizes the current spender for the exact reviewed amount. It is a
            separate transaction and does not deposit funds.
          </p>
          <dl className="pw-meta-grid" data-testid="approval-consent-terms">
            <div className="pw-meta-item">
              <dt>Account</dt>
              <dd>{approvalTerms.accountId}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Asset</dt>
              <dd>{approvalTerms.assetId}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Current spender</dt>
              <dd><code>{approvalTerms.spender.value}</code></dd>
            </div>
            <div className="pw-meta-item">
              <dt>Exact approval amount</dt>
              <dd>{formatPaymentValue({
                chainId: scope.chainId,
                assetId: approvalTerms.assetId,
                units: approvalTerms.units,
              }, assetList)}</dd>
            </div>
          </dl>
          <div className="pw-review-consent">
            <input
              id={approvalConsentId}
              type="checkbox"
              checked={approvalConsent}
              onChange={event => setApprovalConsent(event.target.checked)}
            />
            <label htmlFor={approvalConsentId}>I consent to this exact token approval</label>
          </div>
          <button
            type="button"
            className="pw-button pw-button-primary"
            disabled={!approvalOffered || !approvalConsent || approvalReasons.length > 0}
            onClick={() => void approveExactAmount()}
          >
            Approve exact amount
          </button>
          {approvalReasons.length > 0 ? (
            <ul className="pw-gate-reasons">
              {approvalReasons.map(reason => <li key={reason}>{reason}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}

      {operation ? (
        <>
          <OperationStatus
            operation={operation}
            privateBalances={
              operation.quote.beneficiary === 'external' ? null : (snapshot?.privateBalances ?? null)
            }
            assets={assetList}
            gasAsset={gasAsset}
            transactions={snapshot?.transactions ?? []}
          />
          <ExecutionControls
            operation={operation}
            quote={quote}
            permissions={permissions}
            gates={gates}
            locked={locked}
            ready={readinessReasons.length === 0}
            {...(readinessReasons[0] !== undefined ? { readinessReason: readinessReasons[0] } : {})}
            blocked={blocked}
            expectedDeploymentId={deploymentId}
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
          {operation.state === 'created' && operation.quote.approval === undefined ? (
            <p className="pw-hint">
              The current allowance already covers this amount, so no separate approval is requested.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
