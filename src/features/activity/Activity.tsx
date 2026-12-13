import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CapabilityGates } from '../../app/bootstrap'
import {
  paymentConflictKey,
  type Action,
  type Asset,
  type BackendClient,
  type GasAsset,
  type Id,
  type OpState,
  type Operation,
  type PendingRequest,
  type PrivateBalances,
  type SafeError,
  type Scope,
  type Transaction,
  type WriteCoordinator,
} from '../../backend/client'
import { formatSafeErrorForDisplay } from '../../session/privacy'
import { canonicalValueEqual, compareRevisions } from '../../session/records'
import { createPaymentRecovery, type PaymentRecovery } from '../../session/recovery'
import {
  ActivityList,
  mergeOperationsByRevision,
  mergeTransactionsByRevision,
} from './ActivityList'
import { OperationDetails } from './OperationDetails'
import { useOperationProgress } from './useOperationProgress'

export interface ActivityProps {
  readonly client: BackendClient
  readonly coordinator: WriteCoordinator
  readonly recovery?: PaymentRecovery
  readonly scope: Scope
  readonly generation: number
  readonly assets: readonly Asset[]
  readonly gasAsset?: GasAsset | null
  readonly permissions: ReadonlySet<Action>
  readonly gates: CapabilityGates
  readonly locked: boolean
  readonly pendingRequests: readonly PendingRequest[]
  readonly pendingRequestsError: SafeError | null
  readonly refreshVersion?: number
  readonly onRefreshBalances?: () => void
  readonly onRefreshPendingRequests?: () => Promise<boolean>
}

export function Activity({
  client,
  coordinator,
  recovery: providedRecovery,
  scope,
  generation,
  assets,
  gasAsset = null,
  permissions,
  gates,
  locked,
  pendingRequests,
  pendingRequestsError,
  refreshVersion = 0,
  onRefreshBalances,
  onRefreshPendingRequests,
}: ActivityProps) {
  const [stateFilter, setStateFilter] = useState<OpState | 'all'>('all')
  const [operations, setOperations] = useState<Operation[]>([])
  const [operationsCursor, setOperationsCursor] = useState<Id | undefined>(undefined)
  const [operationsLoading, setOperationsLoading] = useState(false)
  const [operationsLoadingMore, setOperationsLoadingMore] = useState(false)
  const [operationsError, setOperationsError] = useState<SafeError | null>(null)

  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [transactionsCursor, setTransactionsCursor] = useState<Id | undefined>(undefined)
  const [transactionsLoading, setTransactionsLoading] = useState(false)
  const [transactionsError, setTransactionsError] = useState<SafeError | null>(null)

  const [selectedOperationId, setSelectedOperationId] = useState<Id | null>(null)
  const [selectedTransactionId, setSelectedTransactionId] = useState<Id | null>(null)
  const [selectedOperation, setSelectedOperation] = useState<Operation | null>(null)
  const [selectedOperationTxs, setSelectedOperationTxs] = useState<Transaction[]>([])
  const [selectedIndependentTx, setSelectedIndependentTx] = useState<Transaction | null>(null)
  const [privateBalances, setPrivateBalances] = useState<PrivateBalances | null>(null)

  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState<SafeError | null>(null)
  const [reconcileMessage, setReconcileMessage] = useState<string | null>(null)
  const [reconcilingRef, setReconcilingRef] = useState<Id | null>(null)
  const [localRefreshTick, setLocalRefreshTick] = useState(0)
  const [, forceCoordinatorUpdate] = useState(0)

  const listTokenRef = useRef(0)
  const detailTokenRef = useRef(0)
  const scopeKeyRef = useRef(`${scope.walletId}:${scope.chainId}:${generation}`)

  const isCurrent = useCallback(() => generation > 0 && !locked, [generation, locked])
  const ownedRecovery = useMemo(
    () => createPaymentRecovery(client, coordinator, scope, isCurrent),
    [client, coordinator, scope.walletId, scope.chainId, isCurrent],
  )
  const recovery = providedRecovery ?? ownedRecovery

  useEffect(() => coordinator.subscribe(() => forceCoordinatorUpdate(v => v + 1)), [coordinator])

  // Clear all private activity state immediately on lock, scope switch, or generation advance.
  useEffect(() => {
    scopeKeyRef.current = `${scope.walletId}:${scope.chainId}:${generation}`
    listTokenRef.current += 1
    detailTokenRef.current += 1
    setOperations([])
    setOperationsCursor(undefined)
    setOperationsError(null)
    setTransactions([])
    setTransactionsCursor(undefined)
    setTransactionsError(null)
    setSelectedOperationId(null)
    setSelectedTransactionId(null)
    setSelectedOperation(null)
    setSelectedOperationTxs([])
    setSelectedIndependentTx(null)
    setPrivateBalances(null)
    setActionError(null)
    setReconcileMessage(null)
    setReconcilingRef(null)
  }, [scope.walletId, scope.chainId, generation, locked])

  const loadActivityPages = useCallback(async () => {
    if (locked || !permissions.has('view')) return
    const capturedScopeKey = `${scope.walletId}:${scope.chainId}:${generation}`
    const token = ++listTokenRef.current
    setOperationsLoading(true)
    setTransactionsLoading(true)

    const [opsReply, txReply, balReply] = await Promise.all([
      client.listOperations({
        scope,
        filters: stateFilter === 'all' ? { kind: 'browse' } : { kind: 'browse', state: stateFilter },
        page: { limit: 50 },
      }),
      client.listTransactions({ scope, page: { limit: 50 } }),
      client.getPrivateBalances({ scope }),
    ])

    if (token !== listTokenRef.current || scopeKeyRef.current !== capturedScopeKey) return

    setOperationsLoading(false)
    setTransactionsLoading(false)

    if (opsReply.ok && opsReply.result.kind === 'page') {
      const validOps = opsReply.result.page.items.filter(op =>
        canonicalValueEqual(op.quote.intent.scope, scope),
      )
      setOperations(previous => validOps.map(operation => {
        const existing = previous.find(item => item.operationId === operation.operationId)
        return existing && compareRevisions(existing.revision, operation.revision) > 0
          ? existing
          : operation
      }))
      setOperationsCursor(opsReply.result.page.nextCursor)
      setOperationsError(null)
    } else if (!opsReply.ok) {
      setOperations([])
      setOperationsCursor(undefined)
      setOperationsError(opsReply.error)
    } else {
      setOperations([])
      setOperationsCursor(undefined)
      setOperationsError({ code: 'invalid', message: 'refresh', retry: 'readAgain' })
    }

    if (txReply.ok) {
      const validTxs = txReply.result.items.filter(tx => canonicalValueEqual(tx.scope, scope))
      setTransactions(previous => validTxs.map(transaction => {
        const existing = previous.find(item => item.transactionId === transaction.transactionId)
        return existing && compareRevisions(existing.revision, transaction.revision) > 0
          ? existing
          : transaction
      }))
      setTransactionsCursor(txReply.result.nextCursor)
      setTransactionsError(null)
    } else {
      setTransactions([])
      setTransactionsCursor(undefined)
      setTransactionsError(txReply.error)
    }

    if (balReply.ok && canonicalValueEqual(balReply.result.scope, scope)) {
      setPrivateBalances(balReply.result)
    }
  }, [client, generation, locked, permissions, scope.chainId, scope.walletId, stateFilter])

  useEffect(() => {
    void loadActivityPages()
  }, [loadActivityPages, refreshVersion, localRefreshTick])

  useEffect(() => {
    if (!locked) void recovery.reconcile()
  }, [recovery, locked])

  useEffect(() => {
    if (locked) return
    return client.onRefresh(notice => {
      if (notice.topic === 'operations' || notice.topic === 'balances' || notice.topic === 'network') {
        setLocalRefreshTick(tick => tick + 1)
        if (notice.topic === 'operations') {
          void onRefreshPendingRequests?.()
        }
      }
    })
  }, [client, locked, onRefreshPendingRequests])

  const loadOperationDetail = useCallback(
    async (operationId: Id, triggerBalanceCallback = false) => {
      if (locked || !permissions.has('view')) return
      const capturedScopeKey = `${scope.walletId}:${scope.chainId}:${generation}`
      const token = ++detailTokenRef.current
      setActionError(null)

      const [opReply, txsReply, balReply] = await Promise.all([
        client.getOperation({ operationId }),
        client.listTransactions({ scope, operationId, page: { limit: 50 } }),
        client.getPrivateBalances({ scope }),
      ])

      if (token !== detailTokenRef.current || scopeKeyRef.current !== capturedScopeKey) return

      if (!opReply.ok) {
        setActionError(opReply.error)
        return
      }
      const freshOp = opReply.result
      if (!canonicalValueEqual(freshOp.quote.intent.scope, scope)) {
        setActionError({ code: 'denied', message: 'refresh', retry: 'never' })
        return
      }

      setSelectedOperation(prev => {
        if (
          prev &&
          prev.operationId === freshOp.operationId &&
          compareRevisions(freshOp.revision, prev.revision) < 0
        ) {
          return prev
        }
        return freshOp
      })
      setOperations(prev => mergeOperationsByRevision(prev, [freshOp]))

      const validTxs = txsReply.ok
        ? txsReply.result.items.filter(
            tx => tx.operationId === operationId && canonicalValueEqual(tx.scope, scope),
          )
        : null
      if (validTxs) {
        setSelectedOperationTxs(previous => validTxs.map(transaction => {
          const existing = previous.find(item => item.transactionId === transaction.transactionId)
          return existing && compareRevisions(existing.revision, transaction.revision) > 0
            ? existing
            : transaction
        }))
        setTransactions(prev => mergeTransactionsByRevision(prev, validTxs))
      }

      const balancesCurrent = balReply.ok && canonicalValueEqual(balReply.result.scope, scope)
      if (balancesCurrent) {
        setPrivateBalances(balReply.result)
      }
      if (
        freshOp.state === 'cancelled' &&
        freshOp.reserved.length === 0 &&
        validTxs !== null &&
        !validTxs.some(tx => tx.state === 'unknown') &&
        balancesCurrent
      ) {
        const actionKey = `${paymentConflictKey(scope)}:cancel:${operationId}`
        let reconciled = false
        for (const tracked of coordinator.listTrackedWrites()) {
          if (tracked.command === 'cancel_operation' && tracked.actionKey === actionKey) {
            reconciled = coordinator.markReconciled(tracked.idempotencyKey) || reconciled
          }
        }
        if (reconciled) onRefreshBalances?.()
      }

      if (triggerBalanceCallback) {
        onRefreshBalances?.()
      }
    },
    [client, generation, locked, onRefreshBalances, permissions, scope.chainId, scope.walletId],
  )

  const loadIndependentTransactionDetail = useCallback(
    async (transactionId: Id, triggerBalanceCallback = false) => {
      if (locked || !permissions.has('view')) return
      const capturedScopeKey = `${scope.walletId}:${scope.chainId}:${generation}`
      const token = ++detailTokenRef.current
      setActionError(null)

      const [txReply, balReply] = await Promise.all([
        client.getTransaction({ transactionId }),
        client.getPrivateBalances({ scope }),
      ])

      if (token !== detailTokenRef.current || scopeKeyRef.current !== capturedScopeKey) return

      if (!txReply.ok) {
        setActionError(txReply.error)
        return
      }
      const freshTx = txReply.result
      if (!canonicalValueEqual(freshTx.scope, scope)) {
        setActionError({ code: 'denied', message: 'refresh', retry: 'never' })
        return
      }

      setSelectedIndependentTx(prev => {
        if (
          prev &&
          prev.transactionId === freshTx.transactionId &&
          compareRevisions(freshTx.revision, prev.revision) < 0
        ) {
          return prev
        }
        return freshTx
      })
      setTransactions(prev => mergeTransactionsByRevision(prev, [freshTx]))

      if (balReply.ok && canonicalValueEqual(balReply.result.scope, scope)) {
        setPrivateBalances(balReply.result)
      }
      if (triggerBalanceCallback) {
        onRefreshBalances?.()
      }
    },
    [client, generation, locked, onRefreshBalances, permissions, scope.chainId, scope.walletId],
  )

  useEffect(() => {
    if (selectedOperationId !== null) {
      void loadOperationDetail(selectedOperationId)
    } else if (selectedTransactionId !== null) {
      void loadIndependentTransactionDetail(selectedTransactionId)
    }
  }, [
    selectedOperationId,
    selectedTransactionId,
    loadOperationDetail,
    loadIndependentTransactionDetail,
    refreshVersion,
    localRefreshTick,
  ])

  const progressHook = useOperationProgress({
    client,
    operation: selectedOperation,
    scope,
    generation,
    locked,
    onOperationUpdated: updated => {
      setSelectedOperation(updated)
      setOperations(prev => mergeOperationsByRevision(prev, [updated]))
      onRefreshBalances?.()
    },
  })

  async function handleLoadMoreOperations(): Promise<void> {
    if (locked || !operationsCursor || operationsLoadingMore) return
    const capturedScopeKey = `${scope.walletId}:${scope.chainId}:${generation}`
    setOperationsLoadingMore(true)
    const reply = await client.listOperations({
      scope,
      filters: stateFilter === 'all' ? { kind: 'browse' } : { kind: 'browse', state: stateFilter },
      page: { limit: 50, cursor: operationsCursor },
    })
    if (scopeKeyRef.current !== capturedScopeKey) return
    setOperationsLoadingMore(false)
    if (reply.ok && reply.result.kind === 'page') {
      const valid = reply.result.page.items.filter(op =>
        canonicalValueEqual(op.quote.intent.scope, scope),
      )
      setOperations(prev => mergeOperationsByRevision(prev, valid))
      setOperationsCursor(reply.result.page.nextCursor)
    } else if (!reply.ok) {
      setOperationsError(reply.error)
      setOperationsCursor(undefined)
    }
  }

  async function handleLoadMoreTransactions(): Promise<void> {
    if (locked || !transactionsCursor || transactionsLoading) return
    const capturedScopeKey = `${scope.walletId}:${scope.chainId}:${generation}`
    setTransactionsLoading(true)
    const reply = await client.listTransactions({
      scope,
      page: { limit: 50, cursor: transactionsCursor },
    })
    if (scopeKeyRef.current !== capturedScopeKey) return
    setTransactionsLoading(false)
    if (reply.ok) {
      const valid = reply.result.items.filter(tx => canonicalValueEqual(tx.scope, scope))
      setTransactions(prev => mergeTransactionsByRevision(prev, valid))
      setTransactionsCursor(reply.result.nextCursor)
    } else {
      setTransactionsError(reply.error)
      setTransactionsCursor(undefined)
    }
  }

  async function handleCancelSelectedOperation(): Promise<void> {
    if (!selectedOperation || locked || actionPending) return
    setActionPending(true)
    setActionError(null)
    setReconcileMessage(null)
    const conflictKey = paymentConflictKey(scope)
    const idempotencyKey = coordinator.generateIdempotencyKey('cancel')
    try {
      const outcome = await coordinator.execute(
        'cancel_operation',
        { operationId: selectedOperation.operationId },
        {
          idempotencyKey,
          actionKey: `${conflictKey}:cancel:${selectedOperation.operationId}`,
          conflictKeys: [conflictKey],
          holdForReconciliation: true,
        },
      )
      if (!isCurrent()) return
      if (outcome.status === 'rejected' || outcome.status === 'unresolved') {
        setActionError(outcome.error)
      }
      await loadOperationDetail(selectedOperation.operationId, true)
      await loadActivityPages()
      await onRefreshPendingRequests?.()
    } finally {
      setActionPending(false)
    }
  }

  async function handleResolvePendingRequest(recoveryRef: Id): Promise<void> {
    if (locked || reconcilingRef !== null) return
    setReconcilingRef(recoveryRef)
    setActionError(null)
    setReconcileMessage(null)
    try {
      const outcome = await recovery.reconcileByRecoveryRef(recoveryRef)
      if (!isCurrent()) return
      await onRefreshPendingRequests?.()
      await loadActivityPages()
      onRefreshBalances?.()

      if (outcome.kind === 'error') {
        setActionError(outcome.error)
      } else if (outcome.kind === 'found') {
        setSelectedTransactionId(null)
        setSelectedIndependentTx(null)
        setSelectedOperationId(outcome.operation.operationId)
        setSelectedOperation(outcome.operation)
        setSelectedOperationTxs(outcome.snapshot?.transactions ?? [])
        if (outcome.snapshot?.privateBalances) {
          setPrivateBalances(outcome.snapshot.privateBalances)
        }
        setReconcileMessage(
          `Reconciled pending request ${recoveryRef} to operation ${outcome.operation.operationId}.`,
        )
      } else if (outcome.kind === 'notAccepted') {
        setReconcileMessage(
          `Pending request ${recoveryRef} was definitively rejected by the service. Request a new quote and consent before starting another attempt.`,
        )
      } else {
        setReconcileMessage(
          `Pending request ${recoveryRef} remains unresolved. Conflicting writes stay blocked; never retry from a missing record.`,
        )
      }
    } finally {
      setReconcilingRef(null)
    }
  }

  const formattedTopError = actionError ? formatSafeErrorForDisplay(actionError) : null
  const isBlocked = coordinator.isBlocked([paymentConflictKey(scope)])

  return (
    <div className="pw-panel" data-testid="wallet-activity">
      <h2 className="pw-panel-title">Activity and recovery</h2>

      {formattedTopError ? (
        <div className="pw-review-change" role="alert" data-testid="activity-error">
          <strong>{formattedTopError.title}</strong>
          <p>
            {formattedTopError.guidance} {formattedTopError.retryGuidance}
          </p>
        </div>
      ) : null}

      {reconcileMessage ? (
        <p className="pw-hint" role="status" data-testid="activity-reconcile-status">
          {reconcileMessage}
        </p>
      ) : null}

      <ActivityList
        operations={operations}
        operationsHasMore={operationsCursor !== undefined}
        operationsLoading={operationsLoading}
        operationsLoadingMore={operationsLoadingMore}
        operationsError={operationsError}
        stateFilter={stateFilter}
        onStateFilterChange={next => {
          setStateFilter(next)
          setOperationsCursor(undefined)
        }}
        onLoadMoreOperations={() => void handleLoadMoreOperations()}
        transactions={transactions}
        transactionsHasMore={transactionsCursor !== undefined}
        transactionsLoading={transactionsLoading}
        transactionsError={transactionsError}
        onLoadMoreTransactions={() => void handleLoadMoreTransactions()}
        pendingRequests={pendingRequests}
        pendingRequestsError={pendingRequestsError}
        pendingReconcilingRef={reconcilingRef}
        onResolvePendingRequest={ref => void handleResolvePendingRequest(ref)}
        selectedOperationId={selectedOperationId}
        selectedTransactionId={selectedTransactionId}
        onSelectOperation={id => {
          setSelectedTransactionId(null)
          setSelectedIndependentTx(null)
          setSelectedOperationId(id)
          const existing = operations.find(op => op.operationId === id) ?? null
          setSelectedOperation(existing)
        }}
        onSelectTransaction={id => {
          setSelectedOperationId(null)
          setSelectedOperation(null)
          setSelectedOperationTxs([])
          setSelectedTransactionId(id)
          const existing = transactions.find(tx => tx.transactionId === id) ?? null
          setSelectedIndependentTx(existing)
        }}
        onRefresh={() => {
          void onRefreshPendingRequests?.()
          setLocalRefreshTick(tick => tick + 1)
          onRefreshBalances?.()
        }}
        locked={locked}
        assets={assets}
        gasAsset={gasAsset}
      />

      {!locked ? (
        <OperationDetails
          operation={selectedOperation}
          independentTransaction={selectedIndependentTx}
          transactions={selectedOperationTxs}
          privateBalances={privateBalances}
          liveProgress={progressHook.progress}
          progressDismissed={progressHook.dismissed}
          onDismissProgress={progressHook.dismiss}
          onResumeProgress={() => void progressHook.resume()}
          assets={assets}
          gasAsset={gasAsset}
          permissions={permissions}
          gates={gates}
          locked={locked}
          blocked={isBlocked}
          actionPending={actionPending}
          actionError={null}
          onRefreshOperation={() => {
            if (selectedOperationId) {
              void loadOperationDetail(selectedOperationId, true)
            }
          }}
          onCancelOperation={() => void handleCancelSelectedOperation()}
          onRefreshTransaction={() => {
            if (selectedTransactionId) {
              void loadIndependentTransactionDetail(selectedTransactionId, true)
            }
          }}
        />
      ) : null}
    </div>
  )
}
