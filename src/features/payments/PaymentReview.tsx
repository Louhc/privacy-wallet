import { useId, type ReactNode } from 'react'
import type { Asset, GasAsset, Network, Quote, Value } from '../../backend/client'
import {
  combineDisplayAssets,
  formatDestinationScope,
  formatFundingSource,
  formatPaymentValue,
} from './payment-values'

export interface PaymentReviewProps {
  readonly quote: Quote
  readonly network: Network
  readonly assets: readonly Asset[]
  readonly gasAsset?: GasAsset | null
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
  gasAsset = null,
  consentAccepted,
  onConsentChange,
  materialChange,
  children,
}: PaymentReviewProps) {
  const consentId = useId()
  const { intent } = quote
  const displayAssets = combineDisplayAssets(assets, gasAsset)
  const paymentValue: Value = {
    chainId: intent.scope.chainId,
    assetId: intent.assetId,
    units: intent.units,
  }
  const broadcasterFeeAsset = quote.broadcaster
    ? displayAssets.find(
        item =>
          item.chainId === intent.scope.chainId &&
          item.assetId === quote.broadcaster!.feeAssetId,
      )
    : undefined

  return (
    <section className="pw-payment-review" aria-label="Payment review">
      <h3 className="pw-subsection-title">Review exact payment terms</h3>
      <dl className="pw-meta-grid">
        <div className="pw-meta-item" data-testid="payment-network">
          <dt>Network</dt>
          <dd>{network.label} (chain {network.chainId})</dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-deployment">
          <dt>Deployment</dt>
          <dd><code>{quote.deploymentId}</code></dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-amount">
          <dt>Asset and exact amount</dt>
          <dd>
            {formatPaymentValue(paymentValue, displayAssets)} ·{' '}
            {quote.amountMode === 'recipientNet' ? 'Exact recipient net' : 'Total funding amount'}
          </dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-destination">
          <dt>{intent.destination.kind === 'private' ? 'Private destination' : 'Public destination'}</dt>
          <dd>
            <code>{intent.destination.value}</code> ({formatDestinationScope(intent.destination)})
          </dd>
        </div>
        {quote.beneficiary ? (
          <div className="pw-meta-item" data-testid="payment-beneficiary">
            <dt>Private beneficiary</dt>
            <dd>
              {quote.beneficiary === 'self'
                ? 'This wallet (self-recipient)'
                : 'External private recipient (another wallet; will not credit this wallet)'}
            </dd>
          </div>
        ) : null}
        {intent.kind === 'transfer' ? (
          <div className="pw-meta-item" data-testid="payment-sender-visibility">
            <dt>Sender address visibility</dt>
            <dd>
              {(quote.senderVisibility ?? intent.senderVisibility) === 'disclosed'
                ? 'Disclosed to recipient'
                : (quote.senderVisibility ?? intent.senderVisibility) === 'hidden'
                  ? 'Hidden from recipient'
                  : 'Not reported by the service; do not assume the sender address is hidden.'}
            </dd>
          </div>
        ) : null}
        <div className="pw-meta-item" data-testid="payment-net">
          <dt>Net proceeds</dt>
          <dd>{formatPaymentValue(quote.net, displayAssets)}</dd>
        </div>
        <div className="pw-meta-item" data-testid="payment-expiry">
          <dt>Quote expires</dt>
          <dd><time dateTime={quote.expiresAt}>{quote.expiresAt}</time></dd>
        </div>
      </dl>

      {intent.kind !== 'shield' ? (
        <section className="pw-review-method" aria-label="Submission actor and privacy risk">
          <div data-testid="payment-submission-actor">
            <strong>Selected submitting actor</strong>
            <p>
              {intent.method === 'broadcaster'
                ? `Broadcaster ${quote.broadcaster?.broadcasterId ?? 'selected by the service'} submits this payment.`
                : 'Self-Relay submits this payment through the linked public account.'}
            </p>
          </div>
          <div data-testid="payment-privacy-risk">
            <strong>Privacy risk</strong>
            {intent.method === 'broadcaster' ? (
              <p>
                The Broadcaster may observe request metadata needed to relay and fee this payment.
                No public signer is required. Broadcaster submission does not guarantee anonymity.
              </p>
            ) : (
              <p>
                Self-Relay can link this payment to public account{' '}
                <code>{intent.accountId ?? quote.gasTerms?.accountId ?? 'unavailable'}</code>.
                Public signing is a separate action after proof and does not guarantee anonymity.
              </p>
            )}
          </div>
        </section>
      ) : null}

      <section className="pw-review-debits" aria-label="Total debits by payer" data-testid="payment-debits">
        <h4>Total debits by payer</h4>
        <ul>
          {quote.debits.map((debit, index) => (
            <li
              key={`${debit.source.kind}-${debit.source.kind === 'publicAccount' ? debit.source.accountId : 'private'}-${debit.value.assetId}-${index}`}
              data-testid={`payment-debit-${index}`}
            >
              <strong>{formatFundingSource(debit.source)}:</strong>{' '}
              {formatPaymentValue(debit.value, displayAssets)}
              {debit.maxValue
                ? ` · Authorized ceiling: ${formatPaymentValue(debit.maxValue, displayAssets)}`
                : null}
            </li>
          ))}
        </ul>
      </section>

      {quote.broadcaster ? (
        <section className="pw-review-broadcaster" aria-label="Broadcaster terms" data-testid="payment-broadcaster">
          <h4>Broadcaster terms</h4>
          <dl className="pw-meta-grid">
            <div className="pw-meta-item">
              <dt>Submitting party</dt>
              <dd><code>{quote.broadcaster.broadcasterId}</code></dd>
            </div>
            <div className="pw-meta-item">
              <dt>Fee recipient</dt>
              <dd>
                <code>{quote.broadcaster.feeRecipient.value}</code>{' '}
                ({formatDestinationScope(quote.broadcaster.feeRecipient)})
              </dd>
            </div>
            <div className="pw-meta-item">
              <dt>Fee asset</dt>
              <dd>
                {broadcasterFeeAsset
                  ? `${broadcasterFeeAsset.symbol} (${quote.broadcaster.feeAssetId})`
                  : quote.broadcaster.feeAssetId}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      {quote.gasTerms ? (
        <section className="pw-review-gas" aria-label="Gas estimate and ceiling" data-testid="payment-gas-terms">
          <h4>Gas estimate and ceiling</h4>
          <dl className="pw-meta-grid">
            <div className="pw-meta-item">
              <dt>Gas payer account</dt>
              <dd>{quote.gasTerms.accountId}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Estimated gas</dt>
              <dd>{formatPaymentValue(quote.gasTerms.estimatedGas, displayAssets)}</dd>
            </div>
            <div className="pw-meta-item">
              <dt>Authorized gas ceiling</dt>
              <dd>{formatPaymentValue(quote.gasTerms.maxGasCeiling, displayAssets)}</dd>
            </div>
            {quote.gasTerms.approvalEstimatedGas && quote.gasTerms.approvalMaxGasCeiling ? (
              <>
                <div className="pw-meta-item">
                  <dt>Estimated approval gas</dt>
                  <dd>{formatPaymentValue(quote.gasTerms.approvalEstimatedGas, displayAssets)}</dd>
                </div>
                <div className="pw-meta-item">
                  <dt>Approval gas ceiling</dt>
                  <dd>{formatPaymentValue(quote.gasTerms.approvalMaxGasCeiling, displayAssets)}</dd>
                </div>
              </>
            ) : null}
          </dl>
          {quote.gasTerms.approvalEstimatedGas ? (
            <p className="pw-hint">
              Approval gas applies only to the separate token approval transaction and is not charged again at deposit.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="pw-review-fees" aria-label="Itemized fees">
        <h4>Itemized fees</h4>
        {quote.fees.length === 0 ? <p>No fees reported for this quote.</p> : (
          <ul>
            {quote.fees.map((fee, index) => (
              <li key={`${fee.category}-${fee.value.assetId}-${index}`} data-testid={`payment-fee-${index}`}>
                <strong>{FEE_LABELS[fee.category]}:</strong> {formatPaymentValue(fee.value, displayAssets)}
                {' · '}Payer: {formatFundingSource(fee.payer)}
                {' · '}Treatment: {fee.treatment === 'included' ? 'Included in funding total' : 'Additional debit'}
                {fee.maxValue ? ` · Ceiling: ${formatPaymentValue(fee.maxValue, displayAssets)}` : null}
                {fee.recipient ? (
                  <>
                    {' · '}Recipient: <code>{fee.recipient.value}</code>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(quote.estimatedHolds && quote.estimatedHolds.length > 0) ||
      (quote.expectedChange && quote.expectedChange.length > 0) ? (
        <section className="pw-review-holds" aria-label="Estimated holds and expected change" data-testid="payment-holds">
          <h4>Whole-input holds and expected change</h4>
          {quote.estimatedHolds && quote.estimatedHolds.length > 0 ? (
            <div>
              <strong>Estimated whole-input holds</strong>
              <ul>
                {quote.estimatedHolds.map((hold, index) => (
                  <li key={`hold-${hold.assetId}-${index}`}>
                    {formatPaymentValue(hold, displayAssets)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {quote.expectedChange && quote.expectedChange.length > 0 ? (
            <div>
              <strong>Expected change (unavailable until eligible)</strong>
              <ul>
                {quote.expectedChange.map((change, index) => (
                  <li key={`change-${change.assetId}-${index}`}>
                    {formatPaymentValue(change, displayAssets)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="pw-hint">
            Complete eligible inputs are held atomically during proving and broadcast. Expected change cannot be spent until the service reports it eligible.
          </p>
        </section>
      ) : null}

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
            }, displayAssets)}</dd></div>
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
        <p className="pw-hint">Consent applies only to the displayed deployment, intent, debits, fees, net proceeds, approval terms, and expiry.</p>
      </div>
    </section>
  )
}
