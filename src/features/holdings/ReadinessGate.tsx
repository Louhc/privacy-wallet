import { useId, useMemo, useState } from 'react'
import type {
  Action,
  Artifact,
  PrivateBalances,
  ProofRequirement,
  SafeError,
  Sync,
} from '../../backend/client'
import type { DiscoveredAsset, NetworkAvailability } from '../../session/discovery'
import { compareExactUnits, parseExactPaymentAmount } from './amounts'

export interface ReadinessGateProps {
  readonly assets: readonly DiscoveredAsset[]
  readonly privateBalances: PrivateBalances | null
  readonly privateBalancesError: SafeError | null
  readonly networkAvailability: NetworkAvailability
  readonly sync: Sync | null
  readonly syncError: SafeError | null
  readonly requirements: readonly ProofRequirement[]
  readonly artifacts: readonly Artifact[]
  readonly artifactsError: SafeError | null
  readonly permissions: ReadonlySet<Action>
  readonly onReview?: (review: { assetId: string; units: string }) => void
}

const DISCOVERY_PRECISION_ERROR_TEXT = {
  missing: 'Asset precision is missing; amount entry and review are blocked.',
  malformed: 'Asset precision is malformed; amount entry and review are blocked.',
  unsupportedPrecision: 'Asset precision exceeds the supported 0–18 decimals; review is blocked.',
} as const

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

function defaultAssetId(assets: readonly DiscoveredAsset[]): string {
  const ordered = [...assets].sort((left, right) => {
    const precisionDifference =
      (left.decimals ?? Number.MAX_SAFE_INTEGER) - (right.decimals ?? Number.MAX_SAFE_INTEGER)
    return precisionDifference || left.asset.assetId.localeCompare(right.asset.assetId)
  })
  return ordered[0]?.asset.assetId ?? ''
}

export function ReadinessGate({
  assets,
  privateBalances,
  privateBalancesError,
  networkAvailability,
  sync,
  syncError,
  requirements,
  artifacts,
  artifactsError,
  permissions,
  onReview,
}: ReadinessGateProps) {
  const amountId = useId()
  const assetId = useId()
  const [selectedAssetId, setSelectedAssetId] = useState(() => defaultAssetId(assets))
  const [amount, setAmount] = useState('')

  const selected = assets.find(item => item.asset.assetId === selectedAssetId) ?? null
  const balance = privateBalances?.assets.find(item => item.assetId === selectedAssetId) ?? null
  const parsed = useMemo(
    () => selected
      ? parseExactPaymentAmount(amount, selected.asset.decimals)
      : ({ ok: false, reason: 'empty' } as const),
    [amount, selected],
  )

  const reasons: string[] = []
  if (!permissions.has('transfer') && !permissions.has('unshield')) {
    reasons.push('Current wallet permissions do not allow private transfer or public withdrawal.')
  }
  if (networkAvailability !== 'available') {
    reasons.push('Current network configuration is unavailable.')
  }
  if (syncError) {
    reasons.push('Synchronization status is unavailable.')
  } else if (sync?.stage !== 'ready') {
    reasons.push('Synchronization must be ready before private spending can be reviewed.')
  } else if (sync.eligibilityStage !== 'ready') {
    reasons.push(`Eligibility must be ready before private spending can be reviewed; current stage is ${sync.eligibilityStage}.`)
  }
  if (artifactsError) {
    reasons.push('At least one required proof resource status is unavailable.')
  }
  for (const requirement of requirements) {
    const artifact = artifacts.find(
      item =>
        item.resourceRef.resourceId === requirement.resourceId &&
        item.resourceRef.version === requirement.version,
    )
    if (artifact?.stage !== 'verified') {
      reasons.push(
        `Proof resource ${requirement.resourceId} version ${requirement.version} is not verified.`,
      )
    }
  }
  if (privateBalancesError || privateBalances === null) {
    reasons.push('Private balances are unavailable; unavailable funds are not treated as zero.')
  } else if (privateBalances.eligibilityStatus !== 'ready') {
    reasons.push(`Private eligibility checks are unavailable or incomplete; current stage is ${privateBalances.eligibilityStatus}.`)
  }
  if (!selected) {
    reasons.push('Select a discovered asset.')
  } else if (!selected.precisionValid) {
    reasons.push(DISCOVERY_PRECISION_ERROR_TEXT[selected.precisionError ?? 'unsupportedPrecision'])
  } else if (!parsed.ok) {
    reasons.push(AMOUNT_ERROR_TEXT[parsed.reason] ?? 'The amount is invalid.')
  }
  if (privateBalances !== null && balance === null && selected) {
    reasons.push('No private balance was reported for the selected asset.')
  }
  if (parsed.ok && balance && compareExactUnits(parsed.units, balance.spendable) > 0) {
    reasons.push('The amount exceeds spendable private funds. Incoming, pending, reserved, and ineligible funds cannot be spent.')
  }

  const blocked = reasons.length > 0

  return (
    <div className="pw-readiness-gate">
      <h3 className="pw-subsection-title">Amount readiness check</h3>
      <p className="pw-hint">
        Checks exact private spendable funds and current prerequisites. No payment is created here.
      </p>
      <div className="pw-inline-fields">
        <div className="pw-field">
          <label className="pw-label" htmlFor={assetId}>Asset</label>
          <select
            id={assetId}
            className="pw-select"
            value={selectedAssetId}
            onChange={event => {
              setSelectedAssetId(event.target.value)
              setAmount('')
            }}
          >
            {assets.length === 0 ? <option value="">No discovered assets</option> : null}
            {assets.map(item => (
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
            onChange={event => setAmount(event.target.value)}
            aria-describedby={`${amountId}-status`}
          />
        </div>
      </div>

      <dl className="pw-meta-grid">
        <div className="pw-meta-item">
          <dt>Normalized base units</dt>
          <dd>
            <output data-testid="normalized-base-units">{parsed.ok ? parsed.units : '—'}</output>
          </dd>
        </div>
        <div className="pw-meta-item">
          <dt>Spendable base units</dt>
          <dd>{balance?.spendable ?? 'Unavailable'}</dd>
        </div>
      </dl>

      <div
        id={`${amountId}-status`}
        className={blocked ? 'pw-gate-status pw-gate-blocked' : 'pw-gate-status pw-gate-ready'}
        data-testid="readiness-gate-status"
        data-blocked={blocked ? 'true' : 'false'}
        role="status"
      >
        <strong>{blocked ? 'Review blocked' : 'Ready for review'}</strong>
        {blocked ? (
          <ul className="pw-gate-reasons">
            {reasons.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        ) : (
          <p className="pw-hint">Exact amount, permission, funds, synchronization, and resources pass current checks.</p>
        )}
      </div>

      {onReview ? (
        <button
          type="button"
          className="pw-button pw-button-primary"
          disabled={blocked || !parsed.ok || !selected}
          onClick={() => {
            if (!blocked && parsed.ok && selected) {
              onReview({ assetId: selected.asset.assetId, units: parsed.units })
            }
          }}
        >
          Continue to review
        </button>
      ) : null}
    </div>
  )
}
