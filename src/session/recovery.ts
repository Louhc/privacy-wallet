import {
  paymentConflictKey,
  type Approval,
  type AuthorizationInteraction,
  type BackendClient,
  type Id,
  type Operation,
  type OperationAuthPurpose,
  type PendingRequest,
  type ProgressObserver,
  type Quote,
  type SafeError,
  type Scope,
  type WriteCoordinator,
} from '../backend/client'
import { canonicalValueEqual } from './records'
import { createOperationRefresh, type OperationSnapshot } from './refresh'

export type RecoveryRefOutcome =
  | { readonly kind: 'found'; readonly operation: Operation; readonly snapshot: OperationSnapshot | null }
  | { readonly kind: 'unresolved' }
  | { readonly kind: 'notAccepted' }
  | { readonly kind: 'error'; readonly error: SafeError }

type PaymentAction = 'create' | 'approve' | 'authorize' | 'prove' | 'submit' | 'cancel'

interface PendingPayment {
  key: string
  action: PaymentAction
  quote: Quote
  purpose?: OperationAuthPurpose
  known?: Operation
}

export interface PaymentExecutePayload {
  approvalConsent?: Approval
  authorizationInteraction?: AuthorizationInteraction
  onProgress?: ProgressObserver
}

function isApprovalPayload(value: Approval | PaymentExecutePayload | undefined): value is Approval {
  return value !== undefined && 'spender' in value && 'accountId' in value
}

function defaultPurposeForOperation(operation: Operation): OperationAuthPurpose {
  if (operation.authorization.nextPurpose !== undefined) {
    return operation.authorization.nextPurpose
  }
  const { intent } = operation.quote
  if (intent.kind === 'shield') return 'publicSign'
  if (operation.authorization.privateSpend !== 'granted') return 'privateSpend'
  return intent.method === 'selfRelay' ? 'publicSign' : 'privateSpend'
}

export type PaymentRecovery = ReturnType<typeof createPaymentRecovery>

// Keep this controller for the unlocked session, including while a payment view is
// detached. A new generation must supply its own controller and current-scope check.
export function createPaymentRecovery(
  client: BackendClient, coordinator: WriteCoordinator, scope: Scope, isCurrent: () => boolean,
) {
  const refresh = createOperationRefresh(client, scope, isCurrent)
  const conflictKeys = [paymentConflictKey(scope)]
  let pending: PendingPayment | null = null
  let snapshot: OperationSnapshot | null = null
  let lastKnown: Operation | null = null
  let busy = false
  let rejectedId: string | null = null

  const blocked = () => !isCurrent() || busy || !!pending || coordinator.isBlocked(conflictKeys)
  const canEstimate = () => !blocked() && (!snapshot ||
    (snapshot.operation.state === 'cancelled' && snapshot.operation.reserved.length === 0 &&
      snapshot.transactions.every(tx => tx.role === 'approval' &&
        ['confirmed', 'failed', 'dropped', 'reversed'].includes(tx.state))))

  function finish(work: PendingPayment) {
    pending = null
    coordinator.markReconciled(work.key)
  }

  async function reload() {
    const work = pending
    let known = work?.known ?? snapshot?.operation ?? lastKnown ?? undefined
    if (work && !work.known) {
      if (work.action !== 'create') return
      const lookup = await client.listOperations({
        scope, filters: { kind: 'creationKey', key: work.key }, page: { limit: 1 },
      })
      if (!isCurrent() || !lookup.ok) return
      const result = lookup.result
      if (result.kind === 'notAccepted') {
        rejectedId = work.quote.quoteId
        snapshot = null
        lastKnown = null
        finish(work)
        return
      }
      if (result.kind !== 'found' || !canonicalValueEqual(result.operation.quote, work.quote)) return
      known = result.operation
      work.known = structuredClone(known)
    }
    if (!known || !canonicalValueEqual(known.quote.intent.scope, scope)) return
    lastKnown = structuredClone(known)
    const fresh = await refresh.read(known.operationId, known)
    if (!fresh || !isCurrent()) return
    const op = fresh.operation
    snapshot = fresh
    lastKnown = structuredClone(op)
    if (!work || !fresh.privateBalances || ['uncertain', 'submitting', 'cancelling'].includes(op.state) ||
        fresh.transactions.some(tx => tx.state === 'unknown')) return
    // A read of the old state cannot disprove a delayed write.
    if (work.action === 'submit' && !['pending', 'completed', 'reversed', 'failed'].includes(op.state)) return
    if (work.action === 'approve' && op.state === 'approvalRequired' &&
        !fresh.transactions.some(tx => tx.role === 'approval')) return
    if (work.action === 'prove' && op.state === 'created' &&
        op.progress === undefined && op.proofCount === undefined) return
    if (work.action === 'cancel' && (op.state !== 'cancelled' || op.reserved.length ||
        fresh.transactions.some(tx => tx.role !== 'approval'))) return
    if (work.action === 'authorize') {
      const targetPurpose =
        work.purpose ??
        (work.quote.intent.kind === 'shield' ? 'publicSign' : 'privateSpend')
      if (['none', 'pending'].includes(op.authorization[targetPurpose])) return
    }
    finish(work)
  }

  async function reconcile(known?: Operation) {
    if (busy || !isCurrent()) return
    busy = true
    try {
      if (known && !pending && !snapshot && canonicalValueEqual(known.quote.intent.scope, scope)) {
        const current = await refresh.read(known.operationId, known)
        if (current && isCurrent()) {
          snapshot = current
          lastKnown = structuredClone(current.operation)
        }
      } else {
        await reload()
      }
    } finally {
      busy = false
    }
  }

  async function execute(
    action: PaymentAction,
    quote: Quote,
    payload?: Approval | PaymentExecutePayload,
  ): Promise<SafeError | null> {
    if (blocked() || !canonicalValueEqual(quote.intent.scope, scope)) return null
    const operation = snapshot?.operation
    const approvalConsent = isApprovalPayload(payload) ? payload : payload?.approvalConsent
    const authorizationInteraction =
      !isApprovalPayload(payload) ? payload?.authorizationInteraction : undefined

    if (action === 'create') {
      if (!canEstimate() || quote.quoteId === rejectedId || quote.quoteId === operation?.quote.quoteId) {
        return null
      }
    } else if (!operation || !operation.allowedNext.includes(action) ||
        !canonicalValueEqual(quote, operation.quote)) return null
    if (action === 'approve' && (!approvalConsent ||
        !canonicalValueEqual(approvalConsent, operation?.quote.approval))) return null

    const resolvedAuth: AuthorizationInteraction | undefined =
      action === 'authorize' && operation
        ? authorizationInteraction ?? {
            kind: 'sample',
            purpose: defaultPurposeForOperation(operation),
          }
        : undefined

    busy = true
    const key = coordinator.generateIdempotencyKey()
    const work: PendingPayment = {
      key,
      action,
      quote: structuredClone(quote),
      ...(resolvedAuth !== undefined ? { purpose: resolvedAuth.purpose } : {}),
    }
    if (action !== 'create' && operation) work.known = structuredClone(operation)
    const options = {
      idempotencyKey: key, actionKey: conflictKeys[0] + ':' + action, conflictKeys,
      holdForReconciliation: true,
      ...(action === 'prove' && payload && !isApprovalPayload(payload) && payload.onProgress
        ? { onProgress: payload.onProgress }
        : {}),
    }
    try {
      const operationId = operation?.operationId
      const send = () => {
        if (action === 'create') {
          return coordinator.execute('create_operation', { intent: quote.intent, confirmedQuote: quote }, options)
        }
        if (!operationId) return
        switch (action) {
          case 'approve': return approvalConsent
            ? coordinator.execute('approve_operation_token', { operationId, approvalConsent }, options)
            : undefined
          case 'cancel': return coordinator.execute('cancel_operation', { operationId }, options)
          case 'prove': return coordinator.execute('start_proving', { operationId }, options)
          case 'authorize': return resolvedAuth
            ? coordinator.execute('authorize_operation', {
                operationId,
                authorizationInteraction: resolvedAuth,
              }, options)
            : undefined
          case 'submit': return coordinator.execute('submit_operation', { operationId }, options)
        }
      }
      const outcome = await send()
      if (!isCurrent() || !outcome) return null
      if (outcome.status === 'rejected') {
        // A definitive rejection needs a fresh read so the actual service state is shown.
        if (action === 'create') rejectedId = quote.quoteId
        else if (action === 'approve') {
          const current = await refresh.read(operation!.operationId, operation!)
          if (current && isCurrent()) {
            snapshot = current
            lastKnown = structuredClone(current.operation)
          }
        } else await reload()
        return outcome.error
      }
      if (outcome.status !== 'completed' && outcome.status !== 'unresolved') return null
      pending = work
      if (action === 'create') {
        snapshot = null
        lastKnown = null
      }
      if (outcome.status === 'unresolved') {
        if (action === 'approve' || action === 'prove') await reload()
        return outcome.error
      }
      const result = outcome.result
      if (!canonicalValueEqual(result.quote, work.quote) ||
          (work.known && result.operationId !== work.known.operationId)) return null
      work.known = structuredClone(result)
      await reload()
      return null
    } finally {
      busy = false
    }
  }

  async function reconcileByRecoveryRef(recoveryRef: Id): Promise<RecoveryRefOutcome> {
    if (!isCurrent()) {
      return { kind: 'unresolved' }
    }
    const lookup = await client.listOperations({
      scope,
      filters: { kind: 'recoveryRef', recoveryRef },
      page: { limit: 1 },
    })
    if (!isCurrent()) {
      return { kind: 'unresolved' }
    }
    if (!lookup.ok) {
      return { kind: 'error', error: lookup.error }
    }
    if (lookup.result.kind === 'notAccepted') {
      return { kind: 'notAccepted' }
    }
    if (lookup.result.kind !== 'found') {
      return { kind: 'unresolved' }
    }
    const op = lookup.result.operation
    if (!canonicalValueEqual(op.quote.intent.scope, scope)) {
      return {
        kind: 'error',
        error: { code: 'denied', message: 'refresh', retry: 'never' },
      }
    }
    lastKnown = structuredClone(op)
    const fresh = await refresh.read(op.operationId, op)
    if (fresh && isCurrent()) {
      snapshot = fresh
      lastKnown = structuredClone(fresh.operation)
      return { kind: 'found', operation: fresh.operation, snapshot: fresh }
    }
    return { kind: 'found', operation: op, snapshot: null }
  }

  async function discoverPendingRequests(): Promise<readonly PendingRequest[] | null> {
    if (!isCurrent()) return null
    const res = await client.listPendingRequests({
      context: { kind: 'wallet', walletId: scope.walletId, chainId: scope.chainId },
      page: { limit: 50 },
    })
    if (!isCurrent() || !res.ok) return null
    coordinator.syncServicePendingRequests(
      `recovery:${scope.walletId}:${scope.chainId}`,
      res.result.items,
    )
    return res.result.items
  }

  return {
    execute, reconcile, reconcileByRecoveryRef, discoverPendingRequests, canEstimate, blocked, isCurrent,
    canReconcile: () => isCurrent() && (lastKnown !== null || pending !== null),
    snapshot: () => isCurrent() ? snapshot : null,
    /** The last authoritative operation identity, kept while a refreshed read is unavailable. */
    known: () => isCurrent() ? lastKnown : null,
    rejected: (quote: Quote) => rejectedId === quote.quoteId,
    resetResolved() {
      if (busy || pending || coordinator.isBlocked(conflictKeys) || (!snapshot && !lastKnown && !rejectedId)) {
        return false
      }
      snapshot = null
      lastKnown = null
      rejectedId = null
      return true
    },
  }
}
