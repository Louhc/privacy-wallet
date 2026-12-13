import type {
  Asset,
  GasAsset,
  Id,
  OpState,
  Operation,
  PendingRequest,
  SafeError,
  Transaction,
} from '../../backend/client'
import { formatSafeErrorForDisplay } from '../../session/privacy'
import { compareRevisions } from '../../session/records'
import { StatusView } from '../../ui/StatusView'
import { combineDisplayAssets, formatPaymentValue } from '../payments/payment-values'

export const OPERATION_STATES: readonly OpState[] = [
  'created',
  'approvalRequired',
  'approving',
  'proving',
  'awaitingAuthorization',
  'ready',
  'submitting',
  'uncertain',
  'pending',
  'completed',
  'reviewRequired',
  'cancelling',
  'cancelled',
  'failed',
  'reversed',
]

export function mergeOperationsByRevision(
  existing: readonly Operation[],
  incoming: readonly Operation[],
): Operation[] {
  const result = [...existing]
  const indexById = new Map<Id, number>()
  for (let i = 0; i < result.length; i++) {
    indexById.set(result[i]!.operationId, i)
  }
  for (const op of incoming) {
    const existingIndex = indexById.get(op.operationId)
    if (existingIndex === undefined) {
      indexById.set(op.operationId, result.length)
      result.push(op)
    } else if (compareRevisions(op.revision, result[existingIndex]!.revision) >= 0) {
      result[existingIndex] = op
    }
  }
  return result
}

export function mergeTransactionsByRevision(
  existing: readonly Transaction[],
  incoming: readonly Transaction[],
): Transaction[] {
  const result = [...existing]
  const indexById = new Map<Id, number>()
  for (let i = 0; i < result.length; i++) {
    indexById.set(result[i]!.transactionId, i)
  }
  for (const tx of incoming) {
    const existingIndex = indexById.get(tx.transactionId)
    if (existingIndex === undefined) {
      indexById.set(tx.transactionId, result.length)
      result.push(tx)
    } else if (compareRevisions(tx.revision, result[existingIndex]!.revision) >= 0) {
      result[existingIndex] = tx
    }
  }
  return result
}

export function formatOpStateLabel(state: OpState): string {
  return state.replace(/[A-Z]/g, char => ` ${char.toLowerCase()}`).replace(/^./, c => c.toUpperCase())
}

function describeIndependentTransaction(tx: Transaction): string {
  if (tx.role === 'change') {
    return tx.state === 'reversed'
      ? 'Reversed change output (not income)'
      : 'Change output (not income)'
  }
  if (tx.role === 'receive') {
    return tx.state === 'reversed'
      ? 'Reversed incoming receipt (scanned)'
      : 'Incoming receipt (scanned)'
  }
  return `${tx.role} (${tx.source})`
}

export interface ActivityListProps {
  readonly operations: readonly Operation[]
  readonly operationsHasMore: boolean
  readonly operationsLoading: boolean
  readonly operationsLoadingMore?: boolean
  readonly operationsError: SafeError | null
  readonly stateFilter: OpState | 'all'
  readonly onStateFilterChange: (filter: OpState | 'all') => void
  readonly onLoadMoreOperations: () => void
  readonly transactions: readonly Transaction[]
  readonly transactionsHasMore?: boolean
  readonly transactionsLoading?: boolean
  readonly transactionsError?: SafeError | null
  readonly onLoadMoreTransactions?: () => void
  readonly pendingRequests?: readonly PendingRequest[]
  readonly pendingRequestsError?: SafeError | null
  readonly pendingReconcilingRef?: Id | null
  readonly onResolvePendingRequest?: (recoveryRef: Id) => void
  readonly selectedOperationId: Id | null
  readonly selectedTransactionId: Id | null
  readonly onSelectOperation: (operationId: Id) => void
  readonly onSelectTransaction: (transactionId: Id) => void
  readonly onRefresh: () => void
  readonly locked: boolean
  readonly assets?: readonly Asset[]
  readonly gasAsset?: GasAsset | null
}

export function ActivityList({
  operations,
  operationsHasMore,
  operationsLoading,
  operationsLoadingMore = false,
  operationsError,
  stateFilter,
  onStateFilterChange,
  onLoadMoreOperations,
  transactions,
  transactionsHasMore = false,
  transactionsLoading = false,
  transactionsError = null,
  onLoadMoreTransactions,
  pendingRequests = [],
  pendingRequestsError = null,
  pendingReconcilingRef = null,
  onResolvePendingRequest,
  selectedOperationId,
  selectedTransactionId,
  onSelectOperation,
  onSelectTransaction,
  onRefresh,
  locked,
  assets = [],
  gasAsset = null,
}: ActivityListProps) {
  if (locked) {
    return (
      <StatusView
        kind="locked"
        title="Wallet locked"
        description="Unlock this wallet to browse operations, scanned receipts, and pending recovery items."
      />
    )
  }

  const displayAssets = combineDisplayAssets(assets, gasAsset)
  const dedupedOperations = mergeOperationsByRevision([], operations)
  const dedupedTransactions = mergeTransactionsByRevision([], transactions)
  const independentTransactions = dedupedTransactions.filter(tx => tx.operationId === undefined)

  const initialLoading =
    operationsLoading &&
    dedupedOperations.length === 0 &&
    independentTransactions.length === 0 &&
    pendingRequests.length === 0

  if (initialLoading) {
    return (
      <StatusView
        kind="loading"
        title="Loading wallet activity"
        description="Fetching authoritative operations, independent scanned transactions, and pending requests."
      />
    )
  }

  if (
    operationsError &&
    dedupedOperations.length === 0 &&
    independentTransactions.length === 0 &&
    pendingRequests.length === 0
  ) {
    const formatted = formatSafeErrorForDisplay(operationsError)
    return (
      <StatusView
        kind="unavailable"
        title={formatted.title}
        description={`${formatted.guidance} ${formatted.retryGuidance}`}
        safeError={operationsError}
        actions={[{ label: 'Refresh activity', onClick: onRefresh }]}
      />
    )
  }

  const pendingErrorFormatted = pendingRequestsError
    ? formatSafeErrorForDisplay(pendingRequestsError)
    : null
  const opsErrorFormatted = operationsError
    ? formatSafeErrorForDisplay(operationsError)
    : null
  const txErrorFormatted = transactionsError
    ? formatSafeErrorForDisplay(transactionsError)
    : null

  return (
    <div className="pw-activity-list">
      <div className="pw-activity-toolbar">
        <label className="pw-field" htmlFor="pw-activity-state-filter">
          <span>Filter operations by state</span>
          <select
            id="pw-activity-state-filter"
            aria-label="Filter operations by state"
            value={stateFilter}
            onChange={event => onStateFilterChange(event.target.value as OpState | 'all')}
          >
            <option value="all">All states</option>
            {OPERATION_STATES.map(state => (
              <option key={state} value={state}>
                {formatOpStateLabel(state)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="pw-button"
          onClick={onRefresh}
          disabled={operationsLoading}
        >
          {operationsLoading ? 'Refreshing activity…' : 'Refresh activity'}
        </button>
      </div>

      {pendingErrorFormatted ? (
        <div className="pw-review-change" role="alert">
          <strong>Pending recovery discovery unavailable.</strong>{' '}
          <span>
            {pendingErrorFormatted.guidance} Conflicting writes remain disabled until discovery succeeds.
          </span>
        </div>
      ) : null}

      {pendingRequests.length > 0 ? (
        <section className="pw-panel" aria-label="Pending recovery requests">
          <h3 className="pw-subsection-title">Unresolved pending requests</h3>
          <p className="pw-hint">
            Discovered from the wallet service. Conflicting payments remain blocked until resolved;
            never infer failure from a missing operation.
          </p>
          <ul className="pw-list">
            {pendingRequests.map(req => (
              <li key={req.recoveryRef} className="pw-list-item">
                <div>
                  <strong>{req.command}</strong> · <span>{req.state}</span> ·{' '}
                  <code>{req.recoveryRef}</code>
                  <p className="pw-hint">
                    Next action: {req.nextAction} · Revision: {req.revision}
                    {req.blockedScope.kind === 'network' &&
                    req.blockedScope.reserved &&
                    req.blockedScope.reserved.length > 0 ? (
                      <>
                        {' · '}Pre-ID holds:{' '}
                        {req.blockedScope.reserved
                          .map(value => formatPaymentValue(value, displayAssets))
                          .join(', ')}
                      </>
                    ) : null}
                  </p>
                </div>
                {onResolvePendingRequest ? (
                  <button
                    type="button"
                    className="pw-button"
                    disabled={pendingReconcilingRef === req.recoveryRef}
                    onClick={() => onResolvePendingRequest(req.recoveryRef)}
                  >
                    {pendingReconcilingRef === req.recoveryRef
                      ? 'Reconciling…'
                      : 'Reconcile pending request'}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {dedupedOperations.length === 0 &&
      independentTransactions.length === 0 &&
      pendingRequests.length === 0 ? (
        <StatusView
          kind="empty"
          title="No matching activity"
          description={
            stateFilter === 'all'
              ? 'No operations or scanned transactions have been reported for this wallet and network.'
              : `No operations currently match state "${stateFilter}".`
          }
        />
      ) : (
        <>
          <section className="pw-panel" aria-label="Operations">
            <h3 className="pw-subsection-title">Operations</h3>
            {opsErrorFormatted ? (
              <p className="pw-hint" role="alert">
                {opsErrorFormatted.title}. {opsErrorFormatted.guidance}
              </p>
            ) : null}
            {dedupedOperations.length === 0 ? (
              <p className="pw-hint">
                {stateFilter === 'all'
                  ? 'No local operations for this scope.'
                  : `No operations in state "${stateFilter}".`}
              </p>
            ) : (
              <ul className="pw-list">
                {dedupedOperations.map(op => {
                  const { intent } = op.quote
                  const amount = formatPaymentValue(
                    { chainId: intent.scope.chainId, assetId: intent.assetId, units: intent.units },
                    displayAssets,
                  )
                  const selected = selectedOperationId === op.operationId
                  const stageSummary =
                    op.progress && op.progress.stage !== op.state
                      ? ` · stage: ${op.progress.stage}${op.progress.percent !== undefined ? ` (${op.progress.percent}%)` : ''}`
                      : op.progress?.percent !== undefined
                        ? ` (${op.progress.percent}%)`
                        : ''
                  return (
                    <li key={op.operationId} className="pw-list-item">
                      <button
                        type="button"
                        className="pw-button pw-activity-row-button"
                        aria-pressed={selected}
                        aria-label={`${intent.kind} ${op.state} ${op.operationId}`}
                        data-operation-id={op.operationId}
                        onClick={() => onSelectOperation(op.operationId)}
                      >
                        <span>
                          <strong>{intent.kind}</strong> · {amount} ·{' '}
                          <span data-testid={`op-state-${op.operationId}`}>
                            {op.state}
                            {stageSummary}
                          </span>
                        </span>
                        <span className="pw-hint">
                          {op.transactionIds.length}{' '}
                          {op.transactionIds.length === 1 ? 'tx' : 'txs'} · rev {op.revision}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {operationsHasMore ? (
              <div className="pw-actions">
                <button
                  type="button"
                  className="pw-button"
                  disabled={operationsLoadingMore}
                  onClick={onLoadMoreOperations}
                >
                  {operationsLoadingMore ? 'Loading more operations…' : 'Load more operations'}
                </button>
              </div>
            ) : null}
          </section>

          <section className="pw-panel" aria-label="Scanned receipts and independent transactions">
            <h3 className="pw-subsection-title">Scanned receipts and independent transactions</h3>
            <p className="pw-hint">
              Scanned receipts and change records appear here directly without inventing a local
              operation. Change outputs are never counted as income.
            </p>
            {txErrorFormatted ? (
              <p className="pw-hint" role="alert">
                {txErrorFormatted.title}. {txErrorFormatted.guidance}
              </p>
            ) : null}
            {independentTransactions.length === 0 ? (
              <p className="pw-hint">No independent scanned transactions reported for this scope.</p>
            ) : (
              <ul className="pw-list">
                {independentTransactions.map(tx => {
                  const selected = selectedTransactionId === tx.transactionId
                  return (
                    <li key={tx.transactionId} className="pw-list-item">
                      <button
                        type="button"
                        className="pw-button pw-activity-row-button"
                        aria-pressed={selected}
                        onClick={() => onSelectTransaction(tx.transactionId)}
                      >
                        <span>
                          <strong>{describeIndependentTransaction(tx)}</strong> ·{' '}
                          {formatPaymentValue(tx.value, displayAssets)} · <span>{tx.state}</span>
                        </span>
                        <span className="pw-hint">
                          {tx.transactionId} · rev {tx.revision}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {transactionsHasMore && onLoadMoreTransactions ? (
              <div className="pw-actions">
                <button
                  type="button"
                  className="pw-button"
                  disabled={transactionsLoading}
                  onClick={onLoadMoreTransactions}
                >
                  {transactionsLoading ? 'Loading more transactions…' : 'Load more transactions'}
                </button>
              </div>
            ) : null}
          </section>
        </>
      )}
    </div>
  )
}
