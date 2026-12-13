import type {
  Asset,
  Operation,
  PrivateBalances,
  Transaction,
} from '../../backend/client'
import { formatPaymentValue } from './payment-values'

export interface OperationStatusProps {
  readonly operation: Operation
  readonly privateBalances?: PrivateBalances | null
  readonly assets?: readonly Asset[]
  readonly transactions?: readonly Transaction[]
}

const TRANSACTION_ROLES = ['approval', 'deposit', 'transfer', 'unshield'] as const

export function OperationStatus({
  operation,
  privateBalances,
  assets = [],
  transactions,
}: OperationStatusProps) {
  const progress = operation.progress
  const transactionCount = transactions?.length ?? operation.transactionIds.length
  const intent = operation.quote.intent
  const balance = intent.kind === 'shield'
    ? privateBalances?.assets.find(item => item.assetId === intent.assetId) ?? null
    : null

  return (
    <section className="pw-operation-status" aria-label="Operation status">
      <h3 className="pw-subsection-title">Authoritative operation status</h3>
      <dl className="pw-meta-grid">
        <div className="pw-meta-item">
          <dt>Service operation state</dt>
          <dd data-testid="operation-state">{operation.state}</dd>
        </div>
        <div className="pw-meta-item">
          <dt>Revision</dt>
          <dd>{operation.revision}</dd>
        </div>
        <div className="pw-meta-item">
          <dt>Last service update</dt>
          <dd><time dateTime={operation.updatedAt}>{operation.updatedAt}</time></dd>
        </div>
      </dl>

      <div className="pw-operation-progress" data-testid="operation-progress">
        <strong>Service progress</strong>
        {progress ? (
          <>
            <p>Stage: {progress.stage} · Sequence: {progress.sequence}</p>
            {progress.percent === undefined ? (
              <p>Measured percentage unavailable; the service stage remains authoritative.</p>
            ) : (
              <>
                <p>Measured progress: {progress.percent}%</p>
                <progress aria-label="Measured operation progress" max={100} value={progress.percent} />
              </>
            )}
          </>
        ) : <p>No service progress was reported for this snapshot.</p>}
      </div>

      {intent.kind === 'shield' ? (
        <div className="pw-deposit-availability" data-testid="pending-deposit-availability">
          <strong>Pending deposit availability</strong>
          {balance ? (
            <>
              <p>Pending deposit: {formatPaymentValue({
                chainId: intent.scope.chainId,
                assetId: intent.assetId,
                units: balance.pendingDeposit,
              }, assets)}</p>
              <p>Currently spendable across this asset: {formatPaymentValue({
                chainId: intent.scope.chainId,
                assetId: intent.assetId,
                units: balance.spendable,
              }, assets)}</p>
              <p className="pw-hint">Pending deposits are not spendable. These scoped balances do not assign availability to a particular operation.</p>
            </>
          ) : <p>Current scoped deposit and spendable balances are unavailable.</p>}
        </div>
      ) : null}

      <div className="pw-operation-transactions">
        <strong>Independent transaction history</strong>
        <p data-testid="transaction-total-count">
          {transactions ? 'Transaction records' : 'Transaction IDs'} reported: {transactionCount}
        </p>
        {transactions ? (
          <dl className="pw-meta-grid">
            {TRANSACTION_ROLES.map(role => (
              <div className="pw-meta-item" key={role}>
                <dt>{role} transactions</dt>
                <dd data-testid={`${role}-transaction-count`}>
                  {transactions.filter(transaction => transaction.role === role).length}
                </dd>
              </div>
            ))}
          </dl>
        ) : <p>Load transaction records for independent role counts.</p>}
        <p className="pw-hint">Transaction counts never establish operation state; only the service snapshot determines the operation state.</p>
      </div>
    </section>
  )
}
