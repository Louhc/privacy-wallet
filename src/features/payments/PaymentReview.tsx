import { useId, type ReactNode } from 'react'
import type { Asset, Network, Quote, Value } from '../../backend/client'
import { formatPaymentValue } from './payment-values'

export interface PaymentReviewProps {
  readonly quote: Quote
  readonly network: Network
  readonly assets: readonly Asset[]
  readonly consentAccepted: boolean
  readonly onConsentChange: (accepted: boolean) => void
  readonly materialChange?: string | null
  readonly children?: ReactNode
}

const FEE_LABELS = {
  gas: 'Network gas',
  submission: 'Submission',
  protocol: 'Protocol',
  approval: 'Token approval',
} as const

export function PaymentReview({
  quote,
  network,
  assets,
  consentAccepted,
  onConsentChange,
  materialChange,
  children,
}: PaymentReviewProps) {
  const consentId = useId()
  const { intent } = quote
  const paymentValue: Value = {
    chainId: intent.scope.chainId,
    assetId: intent.assetId,
    units: intent.units,
  }

  return (
    <section className="pw-payment-review" aria-label="Payment review">
      <h3 className="pw-subsection-title">Review exact payment terms</h3>
      <dl className="pw-meta-grid">
        <div className="pw-meta-item" data-testid="payment-network">
          <dt>Network</dt>
          <dd>{network.label} (chain {network.chainId})</dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-amount">
          <dt>Asset and exact amount</dt>
          <dd>{formatPaymentValue(paymentValue, assets)}</dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-destination">
          <dt>{intent.destination.kind === 'private' ? 'Private destination' : 'Public destination'}</dt>
          <dd><code>{intent.destination.value}</code> (chain {intent.destination.chainId})</dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-net">
          <dt>Net proceeds</dt>
          <dd>{formatPaymentValue(quote.net, assets)}</dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-expiry">
          <dt>Quote expires</dt>
          <dd><time dateTime={quote.expiresAt}>{quote.expiresAt}</time></dd>
        </div>
      </dl>

      <section className="pw-review-fees" aria-label="Itemized fees">
        <h4>Itemized fees</h4>
        {quote.fees.length === 0 ? <p>No fees reported for this quote.</p> : (
          <ul>
            {quote.fees.map((fee, index) => (
              <li key={`${fee.category}-${fee.value.assetId}-${index}`} data-testid={`payment-fee-${index}`}>
                <strong>{FEE_LABELS[fee.category]}:</strong> {formatPaymentValue(fee.value, assets)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pw-review-approval" aria-label="Approval terms" data-testid="payment-approval">
        <h4>Approval terms</h4>
        {quote.approval ? (
          <dl>
            <div><dt>Account</dt><dd>{quote.approval.accountId}</dd></div>
            <div><dt>Spender</dt><dd><code>{quote.approval.spender.value}</code></dd></div>
            <div><dt>Exact approval amount</dt><dd>{formatPaymentValue({
              chainId: intent.scope.chainId,
              assetId: quote.approval.assetId,
              units: quote.approval.units,
            }, assets)}</dd></div>
          </dl>
        ) : <p>No separate token approval is requested by this quote.</p>}
      </section>

      <section className="pw-review-risks" aria-label="Method-specific risk details">
        <h4>Method-specific risk details</h4>
        {children ?? <p>No additional method-specific review details were supplied.</p>}
      </section>

      {materialChange ? (
        <div className="pw-review-change" role="alert">
          <strong>Quote terms changed.</strong>
          <p>{materialChange} Previous consent is invalid; review the current terms and consent again.</p>
        </div>
      ) : null}

      <div className="pw-review-consent">
        <input
          id={consentId}
          type="checkbox"
          checked={consentAccepted}
          onChange={event => onConsentChange(event.target.checked)}
        />
        <label htmlFor={consentId}>I consent to this exact quote</label>
        <p className="pw-hint">Consent applies only to the displayed intent, fees, net proceeds, approval terms, and expiry.</p>
      </div>
    </section>
  )
}
