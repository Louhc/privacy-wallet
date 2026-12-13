import type { CapabilityGates } from '../../app/bootstrap'
import type {
  Action,
  Asset,
  GasAsset,
  Operation,
  PrivateBalances,
  Progress,
  SafeError,
  Transaction,
} from '../../backend/client'
import { formatSafeErrorForDisplay } from '../../session/privacy'
import { StatusView } from '../../ui/StatusView'
import { OperationStatus } from '../payments/OperationStatus'
import { ProofProgress } from '../payments/ProofProgress'
import { combineDisplayAssets, formatDestinationScope, formatPaymentValue } from '../payments/payment-values'

export interface OperationDetailsProps {
  readonly operation: Operation | null
  readonly independentTransaction?: Transaction | null
  readonly transactions: readonly Transaction[]
  readonly privateBalances?: PrivateBalances | null
  readonly liveProgress?: Progress | null
  readonly progressDismissed?: boolean
  readonly onDismissProgress?: () => void
  readonly onResumeProgress?: () => void
  readonly assets?: readonly Asset[]
  readonly gasAsset?: GasAsset | null
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly locked: boolean
  readonly blocked?: boolean
  readonly actionPending?: boolean
  readonly actionError?: SafeError | null
  readonly onRefreshOperation?: () => void
  readonly onCancelOperation?: () => void
  readonly onRefreshTransaction?: () => void
}

function formatRoleLabel(tx: Transaction): string {
  if (tx.role === 'change') {
    return tx.state === 'reversed' ? 'Change output — reversed (not income)' : 'Change output (not income)'
  }
  if (tx.role === 'receive') {
    return tx.state === 'reversed' ? 'Incoming receipt — reversed' : 'Incoming receipt'
  }
  return tx.role
}

export function OperationDetails({
  operation,
  independentTransaction = null,
  transactions,
  privateBalances = null,
  liveProgress = null,
  progressDismissed = false,
  onDismissProgress,
  onResumeProgress,
  assets = [],
  gasAsset = null,
  permissions,
  gates,
  locked,
  blocked = false,
  actionPending = false,
  actionError = null,
  onRefreshOperation,
  onCancelOperation,
  onRefreshTransaction,
}: OperationDetailsProps) {
  if (locked) {
    return (
      <StatusView
        kind="locked"
        title="Details hidden while locked"
        description="Unlock the wallet to inspect operation or transaction details."
      />
    )
  }

  const displayAssets = combineDisplayAssets(assets, gasAsset)
  const formattedError = actionError ? formatSafeErrorForDisplay(actionError) : null

  if (!operation && independentTransaction) {
    const tx = independentTransaction
    return (
      <section className="pw-panel" aria-label="Transaction details">
        <h3 className="pw-panel-title">Independent transaction details</h3>
        <p className="pw-hint">
          No local operation was created for this {tx.source} record.
          {tx.role === 'change'
            ? ' Returned change is tracked separately and is not income.'
            : tx.state === 'reversed'
              ? ' This scanned receipt was reversed by the wallet service; prior credit has been removed.'
              : ''}
        </p>

        {formattedError ? (
          <div className="pw-review-change" role="alert">
            <strong>{formattedError.title}</strong>
            <p>
              {formattedError.guidance} {formattedError.retryGuidance}
            </p>
          </div>
        ) : null}

        <dl className="pw-meta-grid">
          <div className="pw-meta-item">
            <dt>Transaction ID</dt>
            <dd><code>{tx.transactionId}</code></dd>
          </div>
          <div className="pw-meta-item">
            <dt>Record type</dt>
            <dd>{formatRoleLabel(tx)}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Source</dt>
            <dd>{tx.source}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Service state</dt>
            <dd data-testid="transaction-state">{tx.state}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Amount</dt>
            <dd>{formatPaymentValue(tx.value, displayAssets)}</dd>
          </div>
          {tx.fee ? (
            <div className="pw-meta-item">
              <dt>Fee</dt>
              <dd>{formatPaymentValue(tx.fee, displayAssets)}</dd>
            </div>
          ) : null}
          {tx.change ? (
            <div className="pw-meta-item">
              <dt>Change (not income)</dt>
              <dd>{formatPaymentValue(tx.change, displayAssets)}</dd>
            </div>
          ) : null}
          {tx.hash ? (
            <div className="pw-meta-item">
              <dt>Transaction hash</dt>
              <dd><code>{tx.hash}</code></dd>
            </div>
          ) : null}
          {tx.confirmations !== undefined ? (
            <div className="pw-meta-item">
              <dt>Confirmations</dt>
              <dd>{tx.confirmations}</dd>
            </div>
          ) : null}
          {tx.replacementId ? (
            <div className="pw-meta-item">
              <dt>Replaced by</dt>
              <dd><code>{tx.replacementId}</code></dd>
            </div>
          ) : null}
          {tx.updatedAt ? (
            <div className="pw-meta-item">
              <dt>Updated at</dt>
              <dd><time dateTime={tx.updatedAt}>{tx.updatedAt}</time></dd>
            </div>
          ) : null}
          <div className="pw-meta-item">
            <dt>Revision</dt>
            <dd>{tx.revision}</dd>
          </div>
        </dl>

        {onRefreshTransaction ? (
          <div className="pw-actions">
            <button
              type="button"
              className="pw-button"
              disabled={actionPending}
              onClick={onRefreshTransaction}
            >
              {actionPending ? 'Refreshing transaction…' : 'Refresh transaction'}
            </button>
          </div>
        ) : null}
      </section>
    )
  }

  if (!operation) {
    return (
      <StatusView
        kind="empty"
        title="Select an item to inspect"
        description="Choose an operation or an independent scanned transaction from the list to view authoritative status, reservations, and transactions."
      />
    )
  }

  const { quote } = operation
  const { intent } = quote
  const activeProgress = liveProgress ?? operation.progress ?? null
  const canCancel =
    !blocked &&
    !actionPending &&
    operation.allowedNext.includes('cancel') &&
    permissions.has('cancel') &&
    gates.canPerformAction('cancel')

  return (
    <section className="pw-panel" aria-label="Operation details">
      <h3 className="pw-panel-title">Operation details: {operation.operationId}</h3>

      {formattedError ? (
        <div className="pw-review-change" role="alert">
          <strong>{formattedError.title}</strong>
          <p>
            {formattedError.guidance} {formattedError.retryGuidance}
          </p>
        </div>
      ) : null}

      {operation.state === 'uncertain' ? (
        <p className="pw-hint" role="status">
          Broadcast outcome is uncertain. Reservations remain held and cancellation or replacement is
          blocked until the service resolves the broadcast state.
        </p>
      ) : null}
      {operation.state === 'reviewRequired' ? (
        <p className="pw-hint" role="status">
          Quote expired or execution terms changed. Authorization was invalidated; cancel unbroadcast
          work and refresh reservations before requesting a new quote.
        </p>
      ) : null}
      {operation.state === 'reversed' ? (
        <p className="pw-hint" role="status">
          A newer authoritative reversal superseded earlier confirmation. Balances and activity
          reflect the reversed state.
        </p>
      ) : null}

      <OperationStatus
        operation={operation}
        privateBalances={privateBalances}
        assets={assets}
        gasAsset={gasAsset}
        transactions={transactions}
      />

      {operation.state === 'proving' && activeProgress && !progressDismissed && onDismissProgress ? (
        <ProofProgress
          progress={activeProgress}
          proofCount={operation.proofCount}
          onDismiss={onDismissProgress}
        />
      ) : null}

      {operation.state === 'proving' && progressDismissed && onResumeProgress ? (
        <div className="pw-actions">
          <button type="button" className="pw-button" onClick={onResumeProgress}>
            Resume proof progress
          </button>
        </div>
      ) : null}

      <div className="pw-actions">
        {onRefreshOperation ? (
          <button
            type="button"
            className="pw-button"
            disabled={actionPending}
            onClick={onRefreshOperation}
          >
            {actionPending ? 'Refreshing…' : 'Refresh operation'}
          </button>
        ) : null}
        {onCancelOperation ? (
          <button
            type="button"
            className="pw-button"
            disabled={!canCancel}
            onClick={onCancelOperation}
          >
            Cancel operation
          </button>
        ) : null}
      </div>

      <section className="pw-subsection" aria-label="Reviewed quote and intent">
        <h4 className="pw-subsection-title">Reviewed quote and intent</h4>
        <dl className="pw-meta-grid">
          <div className="pw-meta-item">
            <dt>Kind</dt>
            <dd>{intent.kind}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Network</dt>
            <dd>{intent.scope.chainId}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Deployment</dt>
            <dd><code>{quote.deploymentId}</code></dd>
          </div>
          <div className="pw-meta-item">
            <dt>Requested amount</dt>
            <dd>
              {formatPaymentValue(
                { chainId: intent.scope.chainId, assetId: intent.assetId, units: intent.units },
                displayAssets,
              )}
            </dd>
          </div>
          <div className="pw-meta-item">
            <dt>Recipient net</dt>
            <dd>{formatPaymentValue(quote.net, displayAssets)}</dd>
          </div>
          <div className="pw-meta-item">
            <dt>Destination</dt>
            <dd>
              {intent.destination.kind} ({formatDestinationScope(intent.destination)}):{' '}
              <code>{intent.destination.value}</code>
            </dd>
          </div>
          {intent.kind !== 'shield' ? (
            <div className="pw-meta-item">
              <dt>Submission method</dt>
              <dd>{intent.method}</dd>
            </div>
          ) : null}
          <div className="pw-meta-item">
            <dt>Quote expiry</dt>
            <dd><time dateTime={quote.expiresAt}>{quote.expiresAt}</time></dd>
          </div>
          <div className="pw-meta-item">
            <dt>Allowed next actions</dt>
            <dd>{operation.allowedNext.length > 0 ? operation.allowedNext.join(', ') : 'None'}</dd>
          </div>
        </dl>

        {quote.fees.length > 0 ? (
          <div className="pw-subsection">
            <strong>Itemized fees</strong>
            <ul className="pw-list">
              {quote.fees.map((fee, index) => (
                <li key={`${fee.category}-${fee.value.assetId}-${index}`}>
                  {fee.category}: {formatPaymentValue(fee.value, displayAssets)} ({fee.treatment})
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="pw-subsection" aria-label="Operation transactions">
        <h4 className="pw-subsection-title">Transactions ({transactions.length})</h4>
        {transactions.length === 0 ? (
          <p className="pw-hint">
            0 transactions recorded for this operation. Absence of a transaction does not imply
            cancellation or completion.
          </p>
        ) : (
          <ul className="pw-list">
            {transactions.map(tx => (
              <li key={tx.transactionId} className="pw-list-item">
                <div>
                  <strong>{formatRoleLabel(tx)}</strong> · <span>{tx.state}</span> ·{' '}
                  {formatPaymentValue(tx.value, displayAssets)}
                  <p className="pw-hint">
                    <code>{tx.transactionId}</code> · source: {tx.source} · rev {tx.revision}
                    {tx.fee ? ` · fee: ${formatPaymentValue(tx.fee, displayAssets)}` : ''}
                    {tx.change
                      ? ` · change (not income): ${formatPaymentValue(tx.change, displayAssets)}`
                      : ''}
                    {tx.hash ? ` · hash: ${tx.hash}` : ''}
                    {tx.confirmations !== undefined ? ` · confirmations: ${tx.confirmations}` : ''}
                    {tx.replacementId ? ` · replaced by: ${tx.replacementId}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  )
}
