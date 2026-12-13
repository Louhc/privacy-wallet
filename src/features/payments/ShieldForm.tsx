import { useEffect, useId, useMemo, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Account,
  Action,
  Asset,
  GasAsset,
  Network,
  Private,
  Public,
  PublicBalances,
  SafeError,
} from '../../backend/client'
import type { DiscoveredAsset } from '../../session/discovery'
import { compareExactUnits, parseExactPaymentAmount, validateAssetDecimals } from '../holdings/amounts'
import { combineDisplayAssets, formatPaymentValue } from './payment-values'

export interface ShieldDraft {
  readonly assetId: string
  readonly units: string
  readonly accountId: string
  readonly spender: Public
  readonly destination: Private
}

export interface ShieldFormProps {
  readonly assets: readonly DiscoveredAsset[]
  readonly gasAsset?: GasAsset | null
  readonly network: Network
  readonly account: Account | null
  readonly publicBalances: PublicBalances | null
  readonly publicBalancesError: SafeError | null
  readonly spender: Public | null
  readonly walletAddresses: readonly Private[]
  readonly selectedDestination?: Private | null
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly onSubmit: (draft: ShieldDraft) => void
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

const PRECISION_ERROR_TEXT: Record<string, string> = {
  missing: 'Asset precision is missing; amount entry and review are blocked.',
  malformed: 'Asset precision is malformed; amount entry and review are blocked.',
  unsupportedPrecision: 'Asset precision exceeds the supported 0–18 decimals; review is blocked.',
}

const MANUAL_DESTINATION = '__manual__'

function defaultAssetId(assets: readonly DiscoveredAsset[]): string {
  const ordered = [...assets].sort((left, right) => {
    const precisionDifference =
      (left.decimals ?? Number.MAX_SAFE_INTEGER) - (right.decimals ?? Number.MAX_SAFE_INTEGER)
    return precisionDifference || left.asset.assetId.localeCompare(right.asset.assetId)
  })
  return ordered[0]?.asset.assetId ?? ''
}

/**
 * Shield entry. It only builds a reviewed draft; it never estimates, creates or submits.
 *
 * The amount is checked against the exact available public funds for the selected asset,
 * network gas, the linked public account association, current permissions and the current
 * service-provided Shield spender. Unavailable balances are never treated as zero.
 */
export function ShieldForm({
  assets,
  gasAsset = null,
  network,
  account,
  publicBalances,
  publicBalancesError,
  spender,
  walletAddresses,
  selectedDestination = null,
  permissions,
  gates,
  onSubmit,
  onEdit,
}: ShieldFormProps) {
  const amountId = useId()
  const assetFieldId = useId()
  const destinationId = useId()
  const manualDestinationId = useId()
  const manualScopeId = useId()
  const [selectedAssetId, setSelectedAssetId] = useState(() => defaultAssetId(assets))
  const [amount, setAmount] = useState('')
  const [destinationChoice, setDestinationChoice] = useState('')
  const [manualDestination, setManualDestination] = useState('')
  const [manualApplicability, setManualApplicability] = useState<'universal' | 'restricted'>('restricted')

  useEffect(() => {
    if (!selectedDestination) return
    setDestinationChoice(MANUAL_DESTINATION)
    setManualDestination(selectedDestination.value)
    setManualApplicability(selectedDestination.applicability)
  }, [selectedDestination])

  const assetList: readonly Asset[] = useMemo(
    () => assets.filter(item => item.asset.chainId === network.chainId).map(item => item.asset),
    [assets, network.chainId],
  )
  const displayAssets = useMemo(
    () => combineDisplayAssets(assetList, gasAsset),
    [assetList, gasAsset],
  )
  const selected = assets.find(
    item => item.asset.assetId === selectedAssetId && item.asset.chainId === network.chainId,
  ) ?? null
  const parsed = useMemo(
    () => selected
      ? parseExactPaymentAmount(amount, selected.asset.decimals)
      : ({ ok: false, reason: 'empty' } as const),
    [amount, selected],
  )

  // Only private destinations for the selected chain may be offered.
  const compatibleAddresses = useMemo(
    () => walletAddresses.filter(address =>
      address.applicability === 'universal' || address.chainId === network.chainId,
    ),
    [network.chainId, walletAddresses],
  )
  // An explicit choice is honoured whenever it is still offered. Only an unset or no
  // longer compatible choice falls back to the first compatible destination.
  const effectiveChoice = destinationChoice === ''
    ? compatibleAddresses[0]?.value ?? MANUAL_DESTINATION
    : compatibleAddresses.some(address => address.value === destinationChoice)
      ? destinationChoice
      : MANUAL_DESTINATION
  const manual = effectiveChoice === MANUAL_DESTINATION
  const destinationValue = manual ? manualDestination.trim() : effectiveChoice

  const token = publicBalances?.tokens.find(
    entry => entry.balance.assetId === selectedAssetId && entry.balance.chainId === network.chainId,
  ) ?? null

  const reasons: string[] = []
  if (!permissions.has('shield')) {
    reasons.push('Current wallet permissions do not allow shielding.')
  }
  if (!gates.canPerformAction('shield')) {
    reasons.push('Current service capabilities do not support shielding.')
  }
  if (!gates.canUseNetwork(network.chainId)) {
    reasons.push('Current service capabilities do not support this network.')
  }
  if (!gates.canSign()) {
    reasons.push('Public signing authority is unavailable for this build.')
  }
  if (!gasAsset || gasAsset.chainId !== network.chainId || !validateAssetDecimals(gasAsset.decimals).ok) {
    reasons.push('Network gas asset precision or network identity is invalid; Shield review is blocked.')
  }
  if (!spender || spender.kind !== 'public' || spender.chainId !== network.chainId) {
    reasons.push('No current service-provided Shield spender is available for this network.')
  }
  if (!account || account.kind !== 'linked') {
    reasons.push('A linked public account is required before shielding.')
  } else if (!account.signerAvailable) {
    reasons.push('The linked public account has no available signer.')
  } else if (account.shieldPreparation === 'required') {
    reasons.push('Shield account preparation is required before requesting a Shield estimate.')
  }
  const linkedAccountId = account?.kind === 'linked' ? account.accountId : null
  if (publicBalancesError) {
    reasons.push('Public balances are unavailable; unavailable values are not treated as zero.')
  } else if (!publicBalances) {
    reasons.push('Public balances are unavailable; unavailable values are not treated as zero.')
  } else if (!('spender' in publicBalances)) {
    reasons.push('Public allowances require an explicit current Shield spender.')
  } else {
    if (publicBalances.scope.chainId !== network.chainId ||
        publicBalances.accountId !== linkedAccountId) {
      reasons.push('The reported public balances do not match the selected account and network.')
    }
    if (!spender || publicBalances.spender.value !== spender.value ||
        publicBalances.spender.chainId !== spender.chainId) {
      reasons.push('The reported allowance does not belong to the current Shield spender.')
    }
    if (!isPositiveUnits(publicBalances.gas.units)) {
      reasons.push('Network gas is unavailable for this account and network.')
    }
    if (!token) {
      reasons.push('No public balance was reported for the selected asset.')
    }
  }
  if (!selected) {
    reasons.push('Select a discovered asset.')
  } else if (!selected.precisionValid) {
    reasons.push(PRECISION_ERROR_TEXT[selected.precisionError ?? 'unsupportedPrecision'] ?? 'Asset precision is unsupported.')
  } else if (!parsed.ok) {
    reasons.push(AMOUNT_ERROR_TEXT[parsed.reason] ?? 'The amount is invalid.')
  } else if (token && compareExactUnits(parsed.units, token.balance.units) > 0) {
    reasons.push('The amount exceeds the available public funds for this asset.')
  }
  if (destinationValue.length === 0) {
    reasons.push('Enter a private destination for the selected network.')
  }

  const blocked = reasons.length > 0

  function submit(): void {
    if (blocked || !parsed.ok || !selected || !spender || account?.kind !== 'linked') return
    const matchedWalletAddress = !manual
      ? compatibleAddresses.find(address => address.value === destinationValue)
      : undefined
    const destination: Private = matchedWalletAddress
      ? structuredClone(matchedWalletAddress)
      : manualApplicability === 'universal'
        ? {
            kind: 'private',
            applicability: 'universal',
            value: destinationValue,
          }
        : {
            kind: 'private',
            applicability: 'restricted',
            chainId: network.chainId,
            value: destinationValue,
          }
    onSubmit({
      assetId: selected.asset.assetId,
      units: parsed.units,
      accountId: account.accountId,
      spender: structuredClone(spender),
      destination,
    })
  }

  return (
    <section className="pw-shield-form" aria-label="Shield amount and destination">
      <h3 className="pw-subsection-title">Shield amount and destination</h3>
      <p className="pw-hint">
        Entering a draft creates no quote, operation or approval. Only the current available
        public funds may be shielded.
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
            }}
          >
            {assetList.length === 0 ? <option value="">No discovered assets</option> : null}
            {assetList.map(asset => (
              <option key={asset.assetId} value={asset.assetId}>
                {asset.symbol} ({asset.assetId})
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
          <label className="pw-label" htmlFor={destinationId}>Private destination</label>
          <select
            id={destinationId}
            className="pw-select"
            value={effectiveChoice}
            onChange={event => {
              onEdit?.()
              setDestinationChoice(event.target.value)
            }}
          >
            {compatibleAddresses.map(address => (
              <option key={address.value} value={address.value}>{address.value}</option>
            ))}
            <option value={MANUAL_DESTINATION}>Enter a destination manually</option>
          </select>
        </div>
      </div>

      {manual ? (
        <div className="pw-inline-fields">
          <div className="pw-field">
            <label className="pw-label" htmlFor={manualDestinationId}>Private destination address</label>
            <input
              id={manualDestinationId}
              className="pw-input"
              type="text"
              autoComplete="off"
              value={manualDestination}
              onChange={event => {
                onEdit?.()
                setManualDestination(event.target.value)
              }}
            />
          </div>
          <div className="pw-field">
            <label className="pw-label" htmlFor={manualScopeId}>Address network scope</label>
            <select
              id={manualScopeId}
              className="pw-select"
              value={manualApplicability}
              onChange={event => {
                onEdit?.()
                setManualApplicability(event.target.value as 'universal' | 'restricted')
              }}
            >
              <option value="universal">Universal (all networks)</option>
              <option value="restricted">Restricted to chain {network.chainId}</option>
            </select>
          </div>
        </div>
      ) : null}

      <dl className="pw-meta-grid">
        <div className="pw-meta-item">
          <dt>Normalized base units</dt>
          <dd><output data-testid="shield-normalized-units">{parsed.ok ? parsed.units : '—'}</output></dd>
        </div>
        <div className="pw-meta-item">
          <dt>Available public funds</dt>
          <dd data-testid="shield-available-funds">
            {token
              ? formatPaymentValue(token.balance, assetList)
              : 'Unavailable'}
          </dd>
        </div>
        <div className="pw-meta-item">
          <dt>Current spender allowance</dt>
          <dd data-testid="shield-current-allowance">
            {token && 'allowance' in token && typeof token.allowance === 'string'
              ? formatPaymentValue(
                  { chainId: network.chainId, assetId: selectedAssetId, units: token.allowance },
                  assetList,
                )
              : 'Unavailable'}
          </dd>
        </div>
        <div className="pw-meta-item">
          <dt>Network gas</dt>
          <dd data-testid="shield-gas">
            {publicBalances ? formatPaymentValue(publicBalances.gas, displayAssets) : 'Unavailable'}
          </dd>
        </div>
        <div className="pw-meta-item">
          <dt>Current Shield spender</dt>
          <dd data-testid="shield-spender">
            {spender && spender.chainId === network.chainId
              ? <code>{spender.value}</code>
              : 'Unavailable'}
          </dd>
        </div>
        <div className="pw-meta-item">
          <dt>Linked public account</dt>
          <dd data-testid="shield-account">
            {account?.kind === 'linked' ? account.accountId : 'None linked'}
          </dd>
        </div>
      </dl>

      <div
        id={`${amountId}-status`}
        className={blocked ? 'pw-gate-status pw-gate-blocked' : 'pw-gate-status pw-gate-ready'}
        data-testid="shield-form-status"
        data-blocked={blocked ? 'true' : 'false'}
        role="status"
      >
        <strong>{blocked ? 'Review blocked' : 'Ready for review'}</strong>
        {blocked ? (
          <ul className="pw-gate-reasons">
            {reasons.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        ) : (
          <p className="pw-hint">
            Exact amount, available public funds, gas, account, permissions and the current spender pass.
          </p>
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

function isPositiveUnits(units: string): boolean {
  return /^[1-9][0-9]*$/.test(units)
}
