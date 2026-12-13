import { useEffect, useId, useMemo, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Account,
  Action,
  Artifact,
  Destination,
  Id,
  Method,
  Network,
  NetworkStatus,
  Private,
  PrivateBalances,
  Public,
  PublicBalances,
  SafeError,
  SenderVisibility,
  Sync,
} from '../../backend/client'
import type { DiscoveredAsset } from '../../session/discovery'
import { compareExactUnits, parseExactPaymentAmount, validateAssetDecimals } from '../holdings/amounts'
import { formatPaymentValue } from './payment-values'
import { SubmissionMethod, type SubmissionSelection } from './SubmissionMethod'

interface PaymentDraftBase {
  readonly assetId: Id
  readonly units: string
  readonly amountMode: 'recipientNet'
  readonly method: Method
  readonly feeAssetId?: Id
  readonly accountId?: Id
}

export type PaymentDraft = PaymentDraftBase & (
  | {
      readonly kind: 'transfer'
      readonly destination: Private
      readonly senderVisibility?: SenderVisibility
    }
  | {
      readonly kind: 'unshield'
      readonly destination: Public
    }
)

export interface PaymentFormProps {
  readonly kind: 'transfer' | 'unshield'
  readonly selectedDestination?: Destination | null
  readonly preferredMethod?: Method
  readonly assets: readonly DiscoveredAsset[]
  readonly network: Network
  readonly networkStatus: Extract<NetworkStatus, { available: true }>
  readonly privateBalances: PrivateBalances | null
  readonly privateBalancesError: SafeError | null
  readonly publicBalances?: PublicBalances | null
  readonly publicBalancesError?: SafeError | null
  readonly sync: Sync | null
  readonly syncError: SafeError | null
  readonly artifacts: readonly Artifact[]
  readonly artifactsError: SafeError | null
  readonly account: Account | null
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly onSubmit: (draft: PaymentDraft) => void
  readonly onEdit?: () => void
}

const AMOUNT_ERROR_TEXT: Record<string, string> = {
  empty: 'Enter an amount.',
  signed: 'Signed amounts are not accepted.',
  exponential: 'Exponential notation is not accepted.',
  invalidFormat: 'Enter an unsigned decimal amount without rounding.',
  excessDecimals: 'The amount has more fractional digits than this asset supports.',
  zero: 'The amount must be greater than zero.',
  missingPrecision: 'Asset precision is missing; amount entry and review are blocked.',
  malformedPrecision: 'Asset precision is malformed; amount entry and review are blocked.',
  unsupportedPrecision: 'Asset precision exceeds the supported 0–18 decimals; review is blocked.',
}

export function PaymentForm({
  kind,
  selectedDestination = null,
  preferredMethod,
  assets,
  network,
  networkStatus,
  privateBalances,
  privateBalancesError,
  publicBalances = null,
  publicBalancesError = null,
  sync,
  syncError,
  artifacts,
  artifactsError,
  account,
  permissions,
  gates,
  onSubmit,
  onEdit,
}: PaymentFormProps) {
  const amountId = useId()
  const assetFieldId = useId()
  const destinationId = useId()
  const destinationScopeId = useId()
  const senderVisibilityId = useId()
  const [selectedAssetId, setSelectedAssetId] = useState(
    () => assets.find(item => item.asset.chainId === network.chainId)?.asset.assetId ?? '',
  )
  const [amount, setAmount] = useState('')
  const [destinationValue, setDestinationValue] = useState('')
  const [destinationApplicability, setDestinationApplicability] = useState<'universal' | 'restricted'>('universal')
  const [submission, setSubmission] = useState<SubmissionSelection>(() => {
    const initialMethod: Method =
      preferredMethod && networkStatus.methods.includes(preferredMethod) && gates.canUseMethod(preferredMethod)
        ? preferredMethod
        : networkStatus.methods.includes('broadcaster')
          ? 'broadcaster'
          : networkStatus.methods[0] ?? 'broadcaster'
    return initialMethod === 'broadcaster'
      ? {
          method: 'broadcaster',
          ...(networkStatus.feeAssets[0] !== undefined ? { feeAssetId: networkStatus.feeAssets[0] } : {}),
        }
      : {
          method: 'selfRelay',
          ...(account?.kind === 'linked' ? { accountId: account.accountId } : {}),
        }
  })
  const [senderVisibility, setSenderVisibility] = useState<SenderVisibility>(
    () => networkStatus.senderVisibility?.[0] ?? 'hidden',
  )
  const [submissionBlocked, setSubmissionBlocked] = useState(true)
  const linkedAccountId = account?.kind === 'linked' ? account.accountId : undefined

  useEffect(() => {
    if (submission.method !== 'selfRelay') return
    if (submission.accountId === linkedAccountId) return
    onEdit?.()
    setSubmission(current => {
      if (current.method !== 'selfRelay' || current.accountId === linkedAccountId) {
        return current
      }
      return {
        method: 'selfRelay',
        ...(linkedAccountId !== undefined ? { accountId: linkedAccountId } : {}),
      }
    })
  }, [submission.method, submission.accountId, linkedAccountId, onEdit])

  useEffect(() => {
    if (!selectedDestination) return
    setDestinationValue(selectedDestination.value)
    if (selectedDestination.kind === 'private') {
      setDestinationApplicability(selectedDestination.applicability)
    }
  }, [selectedDestination])

  const assetList = useMemo(
    () => assets.filter(item => item.asset.chainId === network.chainId),
    [assets, network.chainId],
  )
  const selected = assetList.find(item => item.asset.assetId === selectedAssetId) ?? null
  const parsed = useMemo(
    () => selected
      ? parseExactPaymentAmount(amount, selected.asset.decimals)
      : ({ ok: false, reason: 'empty' } as const),
    [amount, selected],
  )
  const balance = privateBalances?.assets.find(item => item.assetId === selectedAssetId) ?? null
  const feeBalance = privateBalances?.assets.find(item => item.assetId === submission.feeAssetId) ?? null
  const displayAssets = assetList.map(item => item.asset)
  const reasons: string[] = []
  const actionLabel = kind === 'transfer' ? 'private transfer' : 'public withdrawal'

  if (!permissions.has(kind)) {
    reasons.push(`Current wallet permissions do not allow ${actionLabel}.`)
  }
  if (!gates.canPerformAction(kind)) {
    reasons.push(`Current service capabilities do not support ${actionLabel}.`)
  }
  if (!gates.canUseNetwork(network.chainId) || networkStatus.chainId !== network.chainId) {
    reasons.push('Current network configuration is unavailable or does not match the selected network.')
  }
  if (!gates.canSpendPrivately()) {
    reasons.push('Private spending authority is unavailable for this session.')
  }
  if (privateBalancesError || !privateBalances) {
    reasons.push('Private balances are unavailable; unavailable funds are not treated as zero.')
  } else if (privateBalances.eligibilityStatus !== 'ready') {
    reasons.push(`Private eligibility must be ready; current stage is ${privateBalances.eligibilityStatus}.`)
  }
  if (syncError || !sync) {
    reasons.push('Synchronization status is unavailable.')
  } else if (sync.stage !== 'ready') {
    reasons.push('Synchronization must be ready before private spending can be reviewed.')
  } else if (sync.eligibilityStage !== 'ready') {
    reasons.push(`Eligibility must be ready before private spending can be reviewed; current stage is ${sync.eligibilityStage}.`)
  }
  if (artifactsError) {
    reasons.push('At least one required proof resource status is unavailable.')
  }
  for (const requirement of networkStatus.proofResources) {
    const artifact = artifacts.find(item =>
      item.resourceRef.resourceId === requirement.resourceId &&
      item.resourceRef.version === requirement.version &&
      item.resourceRef.scope.walletId === (privateBalances?.scope.walletId ?? '') &&
      item.resourceRef.scope.chainId === network.chainId,
    )
    if (artifact?.stage !== 'verified') {
      reasons.push(`Proof resource ${requirement.resourceId} version ${requirement.version} is not verified.`)
    }
  }
  if (!selected) {
    reasons.push('Select a discovered asset.')
  } else if (!selected.precisionValid) {
    reasons.push(AMOUNT_ERROR_TEXT[selected.precisionError ?? 'unsupportedPrecision'] ?? 'Asset precision is unsupported.')
  } else if (!parsed.ok) {
    reasons.push(AMOUNT_ERROR_TEXT[parsed.reason] ?? 'The amount is invalid.')
  }
  if (privateBalances && selected && !balance) {
    reasons.push('No private balance was reported for the selected asset.')
  }
  if (parsed.ok && balance && compareExactUnits(parsed.units, balance.spendable) > 0) {
    reasons.push('The amount exceeds spendable private funds. Incoming, pending, reserved, and ineligible funds cannot be spent.')
  }
  if (submission.method === 'broadcaster') {
    if (!submission.feeAssetId || !feeBalance) {
      reasons.push('No private balance was reported for the selected broadcaster fee token.')
    } else if (!/^[1-9][0-9]*$/.test(feeBalance.spendable)) {
      reasons.push('The selected fee token has no spendable private funds for the Broadcaster fee.')
    } else if (
      parsed.ok &&
      submission.feeAssetId === selectedAssetId &&
      compareExactUnits(parsed.units, feeBalance.spendable) >= 0
    ) {
      reasons.push('The payment and additional Broadcaster fee token debit exceed spendable private funds.')
    }
  }
  if (submission.method === 'selfRelay') {
    if (
      networkStatus.gasAsset.chainId !== network.chainId ||
      !validateAssetDecimals(networkStatus.gasAsset.decimals).ok
    ) {
      reasons.push('Network gas asset precision or network identity is invalid; Self-Relay review is blocked.')
    }
    if (publicBalancesError || !publicBalances) {
      reasons.push('Public payer gas is unavailable for Self-Relay.')
    } else if (!/^[1-9][0-9]*$/.test(publicBalances.gas.units)) {
      reasons.push('The linked public payer has no gas available for Self-Relay.')
    } else if (
      account?.kind !== 'linked' ||
      submission.accountId !== account.accountId ||
      publicBalances.accountId !== account.accountId ||
      publicBalances.scope.chainId !== network.chainId
    ) {
      reasons.push('The public payer balances do not match the linked Self-Relay account.')
    }
  }
  if (
    kind === 'transfer' &&
    networkStatus.senderVisibility !== undefined &&
    !networkStatus.senderVisibility.includes(senderVisibility)
  ) {
    reasons.push('The selected sender address visibility is no longer supported; choose a currently supported option.')
  }
  if (!destinationValue.trim()) {
    reasons.push(kind === 'transfer'
      ? 'Enter a private destination address.'
      : 'Enter a public destination address.')
  }

  const blocked = reasons.length > 0 || submissionBlocked

  function changeSubmission(next: SubmissionSelection): void {
    onEdit?.()
    setSubmission(next)
  }

  function submit(): void {
    if (blocked || !parsed.ok || !selected) return
    const base = {
      assetId: selected.asset.assetId,
      units: parsed.units,
      amountMode: 'recipientNet' as const,
      method: submission.method,
      ...(submission.method === 'broadcaster' && submission.feeAssetId !== undefined
        ? { feeAssetId: submission.feeAssetId }
        : {}),
      ...(submission.method === 'selfRelay' && submission.accountId !== undefined
        ? { accountId: submission.accountId }
        : {}),
    }
    if (kind === 'transfer') {
      const destination: Private = destinationApplicability === 'universal'
        ? { kind: 'private', applicability: 'universal', value: destinationValue.trim() }
        : {
            kind: 'private',
            applicability: 'restricted',
            chainId: network.chainId,
            value: destinationValue.trim(),
          }
      onSubmit({
        ...base,
        kind,
        destination,
        ...(networkStatus.senderVisibility ? { senderVisibility } : {}),
      })
      return
    }
    const destination: Public = {
      kind: 'public',
      chainId: network.chainId,
      value: destinationValue.trim(),
    }
    onSubmit({ ...base, kind, destination })
  }

  const title = kind === 'transfer' ? 'Private transfer details' : 'Public withdrawal details'
  const destinationLabel = kind === 'transfer' ? 'Private destination address' : 'Public destination address'

  return (
    <section className="pw-payment-form" aria-label={title}>
      <h3 className="pw-subsection-title">{title}</h3>
      <p className="pw-hint">
        Enter exact recipient-net amounts. The service validates the address encoding and applicability;
        this form does not decode addresses or create an operation.
      </p>
      <div className="pw-inline-fields">
        <div className="pw-field">
          <label className="pw-label" htmlFor={assetFieldId}>Asset</label>
          <select
            id={assetFieldId}
            className="pw-select"
            value={selectedAssetId}
            onChange={event => {
              onEdit?.()
              setSelectedAssetId(event.target.value)
              setAmount('')
            }}
          >
            {assetList.length === 0 ? <option value="">No discovered assets</option> : null}
            {assetList.map(item => (
              <option key={item.asset.assetId} value={item.asset.assetId}>
                {item.asset.symbol} ({item.asset.assetId})
              </option>
            ))}
          </select>
        </div>
        <div className="pw-field">
          <label className="pw-label" htmlFor={amountId}>Amount</label>
          <input
            id={amountId}
            className="pw-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={event => {
              onEdit?.()
              setAmount(event.target.value)
            }}
            aria-describedby={`${amountId}-status`}
          />
        </div>
        <div className="pw-field">
          <label className="pw-label" htmlFor={destinationId}>{destinationLabel}</label>
          <input
            id={destinationId}
            className="pw-input"
            type="text"
            autoComplete="off"
            value={destinationValue}
            onChange={event => {
              onEdit?.()
              setDestinationValue(event.target.value)
            }}
          />
        </div>
        {kind === 'transfer' ? (
          <div className="pw-field">
            <label className="pw-label" htmlFor={destinationScopeId}>Address network scope</label>
            <select
              id={destinationScopeId}
              className="pw-select"
              value={destinationApplicability}
              onChange={event => {
                onEdit?.()
                setDestinationApplicability(event.target.value as 'universal' | 'restricted')
              }}
            >
              <option value="universal">Universal (all networks)</option>
              <option value="restricted">Restricted to chain {network.chainId}</option>
            </select>
          </div>
        ) : null}
      </div>

      <SubmissionMethod
        kind={kind}
        networkStatus={networkStatus}
        assets={assets}
        account={account}
        gates={gates}
        method={submission.method}
        feeAssetId={submission.feeAssetId}
        accountId={submission.accountId}
        onChange={changeSubmission}
        onBlockedChange={setSubmissionBlocked}
      />

      {kind === 'transfer' && networkStatus.senderVisibility ? (
        <div className="pw-field">
          <label className="pw-label" htmlFor={senderVisibilityId}>Sender address visibility</label>
          <select
            id={senderVisibilityId}
            className="pw-select"
            value={senderVisibility}
            onChange={event => {
              onEdit?.()
              setSenderVisibility(event.target.value as SenderVisibility)
            }}
          >
            {!networkStatus.senderVisibility.includes(senderVisibility) ? (
              <option value={senderVisibility} disabled>
                Unsupported previous choice: {senderVisibility === 'hidden' ? 'Hidden from recipient' : 'Disclosed to recipient'}
              </option>
            ) : null}
            {networkStatus.senderVisibility.map(choice => (
              <option key={choice} value={choice}>
                {choice === 'hidden' ? 'Hidden from recipient' : 'Disclosed to recipient'}
              </option>
            ))}
          </select>
          <p className="pw-hint">This choice is bound into the quote and must be reviewed before consent.</p>
        </div>
      ) : null}

      <dl className="pw-meta-grid">
        <div className="pw-meta-item">
          <dt>Normalized base units</dt>
          <dd><output data-testid="payment-normalized-units">{parsed.ok ? parsed.units : '—'}</output></dd>
        </div>
        <div className="pw-meta-item">
          <dt>Spendable payment funds</dt>
          <dd data-testid="payment-spendable-funds">
            {balance && privateBalances
              ? formatPaymentValue({ chainId: network.chainId, assetId: selectedAssetId, units: balance.spendable }, displayAssets)
              : 'Unavailable'}
          </dd>
        </div>
        {submission.method === 'broadcaster' ? (
          <div className="pw-meta-item">
            <dt>Spendable fee-token funds</dt>
            <dd data-testid="payment-fee-funds">
              {feeBalance && submission.feeAssetId
                ? formatPaymentValue({ chainId: network.chainId, assetId: submission.feeAssetId, units: feeBalance.spendable }, displayAssets)
                : 'Unavailable'}
            </dd>
          </div>
        ) : null}
        <div className="pw-meta-item">
          <dt>Network</dt>
          <dd>{network.label} (chain {network.chainId})</dd>
        </div>
      </dl>

      <div
        id={`${amountId}-status`}
        className={blocked ? 'pw-gate-status pw-gate-blocked' : 'pw-gate-status pw-gate-ready'}
        data-testid="payment-form-status"
        data-blocked={blocked ? 'true' : 'false'}
        role="status"
      >
        <strong>{blocked ? 'Review blocked' : 'Ready for review'}</strong>
        {blocked ? (
          <ul className="pw-gate-reasons">
            {[...new Set(reasons)].map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        ) : (
          <p className="pw-hint">Exact amount, service configuration, funds, fees, permissions and readiness pass current checks.</p>
        )}
      </div>
      <button
        type="button"
        className="pw-button pw-button-primary"
        disabled={blocked}
        onClick={submit}
      >
        Continue to review
      </button>
    </section>
  )
}
