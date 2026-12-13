import type {
  Asset,
  GasAsset,
  Operation,
  PrivateBalances,
  Transaction,
} from '../../backend/client'
import { combineDisplayAssets, formatPaymentValue } from './payment-values'

export interface OperationStatusProps {
  readonly operation: Operation
  readonly privateBalances?: PrivateBalances | null
  readonly assets?: readonly Asset[]
  readonly gasAsset?: GasAsset | null
  readonly transactions?: readonly Transaction[]
}

const TRANSACTION_ROLES = ['approval', 'deposit', 'transfer', 'unshield'] as const

export function OperationStatus({
  operation,
  privateBalances,
  assets = [],
  gasAsset = null,
  transactions,
}: OperationStatusProps) {
  const progress = operation.progress
  const transactionCount = transactions?.length ?? operation.transactionIds.length
  const intent = operation.quote.intent
  const displayAssets = combineDisplayAssets(assets, gasAsset)
  const externalShield = intent.kind === 'shield' && operation.quote.beneficiary === 'external'
  const balance = intent.kind === 'shield' && !externalShield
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

      {operation.reserved.length > 0 || (operation.expectedChange && operation.expectedChange.length > 0) ? (
        <div className="pw-operation-holds">
          <strong>Reserved inputs and expected change</strong>
          {operation.reserved.length > 0 ? (
            <div data-testid="operation-reserved">
              <span>Whole-input holds:</span>
              <ul>
                {operation.reserved.map((hold, index) => (
                  <li key={`op-hold-${hold.assetId}-${index}`}>
                    {formatPaymentValue(hold, displayAssets)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {operation.expectedChange && operation.expectedChange.length > 0 ? (
            <div data-testid="operation-expected-change">
              <span>Expected change (unavailable until eligible):</span>
              <ul>
                {operation.expectedChange.map((change, index) => (
                  <li key={`op-change-${change.assetId}-${index}`}>
                    {formatPaymentValue(change, displayAssets)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {intent.kind === 'shield' ? (
        externalShield ? (
          <div className="pw-deposit-availability" data-testid="external-shield-status">
            <strong>Outgoing third-party Shield</strong>
            <p>
              This deposit targets an external private recipient and does not increase this wallet&apos;s
              private holdings. The recipient learns of the receipt through their own wallet; no
              recipient balance or eligibility information is exposed here.
            </p>
          </div>
        ) : (
          <div className="pw-deposit-availability" data-testid="pending-deposit-availability">
            <strong>Pending deposit availability</strong>
            {balance ? (
              <>
                <p>Pending deposit: {formatPaymentValue({
                  chainId: intent.scope.chainId,
                  assetId: intent.assetId,
                  units: balance.pendingDeposit,
                }, displayAssets)}</p>
                <p>Currently spendable across this asset: {formatPaymentValue({
                  chainId: intent.scope.chainId,
                  assetId: intent.assetId,
                  units: balance.spendable,
                }, displayAssets)}</p>
                <p className="pw-hint">Pending deposits are not spendable. These scoped balances do not assign availability to a particular operation.</p>
              </>
            ) : <p>Current scoped deposit and spendable balances are unavailable.</p>}
          </div>
        )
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
