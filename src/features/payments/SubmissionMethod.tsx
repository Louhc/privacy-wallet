import { useEffect, useId } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Account,
  Id,
  Method,
  NetworkStatus,
} from '../../backend/client'
import type { DiscoveredAsset } from '../../session/discovery'
import { validateAssetDecimals } from '../holdings/amounts'

export interface SubmissionSelection {
  readonly method: Method
  readonly feeAssetId?: Id
  readonly accountId?: Id
}

export interface SubmissionMethodProps {
  readonly kind: 'transfer' | 'unshield'
  readonly networkStatus: Extract<NetworkStatus, { available: true }>
  readonly assets: readonly DiscoveredAsset[]
  readonly account: Account | null
  readonly gates: CapabilityGates
  readonly method: Method
  readonly feeAssetId?: Id | undefined
  readonly accountId?: Id | undefined
  readonly onChange: (selection: SubmissionSelection) => void
  readonly onBlockedChange?: (blocked: boolean) => void
}

export function SubmissionMethod({
  kind,
  networkStatus,
  assets,
  account,
  gates,
  method,
  feeAssetId,
  accountId,
  onChange,
  onBlockedChange,
}: SubmissionMethodProps) {
  const methodId = useId()
  const feeAssetFieldId = useId()
  const methodAvailable = networkStatus.methods.includes(method) && gates.canUseMethod(method)
  const linkedAccount = account?.kind === 'linked' ? account : null
  const feeAssets = assets.filter(item =>
    item.asset.chainId === networkStatus.chainId &&
    item.precisionValid &&
    networkStatus.feeAssets.includes(item.asset.assetId),
  )
  const reasons: string[] = []

  if (!methodAvailable) {
    reasons.push('The selected submission method is not currently available. No silent fallback will be used.')
  }
  if (!gates.canSpendPrivately()) {
    reasons.push('Private spending authority is unavailable for this session.')
  }
  if (method === 'broadcaster' && (!feeAssetId || !feeAssets.some(item => item.asset.assetId === feeAssetId))) {
    reasons.push('Select a currently supported broadcaster fee token with valid precision.')
  }
  if (method === 'selfRelay') {
    if (
      networkStatus.gasAsset.chainId !== networkStatus.chainId ||
      !validateAssetDecimals(networkStatus.gasAsset.decimals).ok
    ) {
      reasons.push('Network gas asset precision or network identity is invalid; Self-Relay is blocked.')
    }
    if (!linkedAccount) {
      reasons.push('A linked public account is required for Self-Relay.')
    } else if (!linkedAccount.signerAvailable || !gates.canSign()) {
      reasons.push('Self-Relay requires an available public signer.')
    } else if (linkedAccount.address.chainId !== networkStatus.chainId) {
      reasons.push('The linked public account belongs to a different network.')
    }
    if (accountId !== undefined && accountId !== linkedAccount?.accountId) {
      reasons.push('The selected public payer no longer matches the linked account.')
    }
  }

  function selectMethod(next: Method): void {
    if (next === 'broadcaster') {
      onChange({
        method: next,
        ...(feeAssetId !== undefined && networkStatus.feeAssets.includes(feeAssetId)
          ? { feeAssetId }
          : networkStatus.feeAssets[0] !== undefined
            ? { feeAssetId: networkStatus.feeAssets[0] }
            : {}),
      })
      return
    }
    onChange({
      method: next,
      ...(linkedAccount ? { accountId: linkedAccount.accountId } : {}),
    })
  }

  const blocked = reasons.length > 0
  useEffect(() => {
    onBlockedChange?.(blocked)
  }, [blocked, onBlockedChange])

  const selectedActor = method === 'broadcaster'
    ? 'A selected Broadcaster submits the payment.'
    : `Self-Relay submits through linked public account ${linkedAccount?.accountId ?? 'unavailable'}.`

  return (
    <section className="pw-subsection" aria-label="Submission method and privacy">
      <h3 className="pw-subsection-title">Submission method and privacy</h3>
      <div className="pw-inline-fields">
        <div className="pw-field">
          <label className="pw-label" htmlFor={methodId}>Submission method</label>
          <select
            id={methodId}
            className="pw-select"
            value={method}
            onChange={event => selectMethod(event.target.value as Method)}
          >
            {!methodAvailable ? <option value={method} disabled>{method} (unavailable)</option> : null}
            {networkStatus.methods.filter(candidate => gates.canUseMethod(candidate)).map(candidate => (
              <option key={candidate} value={candidate}>
                {candidate === 'broadcaster' ? 'Broadcaster' : 'Self-Relay'}
              </option>
            ))}
          </select>
        </div>
        {method === 'broadcaster' ? (
          <div className="pw-field">
            <label className="pw-label" htmlFor={feeAssetFieldId}>Broadcaster fee token</label>
            <select
              id={feeAssetFieldId}
              className="pw-select"
              value={feeAssetId ?? ''}
              onChange={event => onChange({ method, feeAssetId: event.target.value })}
            >
              <option value="" disabled>Select a fee token</option>
              {feeAssets.map(item => (
                <option key={item.asset.assetId} value={item.asset.assetId}>
                  {item.asset.symbol} ({item.asset.assetId})
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <div className="pw-method-review" data-testid="submission-method-risk">
        <strong>{selectedActor}</strong>
        {method === 'broadcaster' ? (
          <p>
            The Broadcaster may observe request metadata needed to relay and fee this {kind}.
            A linked public signer is not required. This method does not guarantee anonymity.
          </p>
        ) : (
          <p>
            Self-Relay can link this submission to public account {linkedAccount?.accountId ?? 'unavailable'}
            and requires a separate public signing step after proof. This method does not guarantee anonymity.
          </p>
        )}
      </div>

      <div
        className={blocked ? 'pw-gate-status pw-gate-blocked' : 'pw-gate-status pw-gate-ready'}
        data-testid="submission-method-status"
        data-blocked={blocked ? 'true' : 'false'}
        role="status"
      >
        <strong>{blocked ? 'Submission selection blocked' : 'Submission selection ready'}</strong>
        {blocked ? (
          <ul className="pw-gate-reasons">
            {reasons.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
