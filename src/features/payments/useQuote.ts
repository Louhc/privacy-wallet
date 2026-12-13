import { useLayoutEffect, useReducer, useRef, useState } from 'react'
import type {
  AuthorizationInteraction,
  BackendClient,
  Intent,
  Quote,
  SafeError,
} from '../../backend/client'
import { canonicalValueEqual } from '../../session/records'
import type { PaymentRecovery } from '../../session/recovery'

interface QuoteOptions {
  client: BackendClient
  recovery: PaymentRecovery
  intent: Intent
  configEpoch: number
  nowMs?: () => number
}

async function prerequisites(client: BackendClient, quote: Quote) {
  const { intent, resources } = quote
  const { scope } = intent
  const status = await client.getNetworkStatus({ chainId: scope.chainId })
  if (!status.ok || !status.result.available || status.result.chainId !== scope.chainId) return false
  if (status.result.deploymentId !== quote.deploymentId) return false
  if (intent.kind === 'shield') {
    if (!canonicalValueEqual(status.result.shieldSpender, intent.spender)) return false
    const account = await client.getPublicAccount({ scope })
    if (
      !account.ok ||
      account.result.kind !== 'linked' ||
      account.result.accountId !== intent.accountId ||
      !account.result.signerAvailable ||
      account.result.shieldPreparation === 'required'
    ) {
      return false
    }
    return true
  }
  if (!status.result.methods.includes(intent.method)) return false
  if (intent.kind === 'transfer') {
    if (
      intent.senderVisibility !== undefined &&
      (status.result.senderVisibility === undefined ||
        !status.result.senderVisibility.includes(intent.senderVisibility))
    ) {
      return false
    }
    if (
      quote.senderVisibility !== undefined &&
      status.result.senderVisibility !== undefined &&
      !status.result.senderVisibility.includes(quote.senderVisibility)
    ) {
      return false
    }
    if (intent.senderVisibility !== undefined && quote.senderVisibility !== intent.senderVisibility) {
      return false
    }
  }
  if (intent.method === 'selfRelay') {
    const account = await client.getPublicAccount({ scope })
    const expectedAccountId = intent.accountId ?? quote.gasTerms?.accountId
    if (
      !account.ok ||
      account.result.kind !== 'linked' ||
      expectedAccountId === undefined ||
      account.result.accountId !== expectedAccountId ||
      !account.result.signerAvailable ||
      account.result.address.chainId !== scope.chainId
    ) {
      return false
    }
  }
  if (quote.broadcaster && !status.result.feeAssets.includes(quote.broadcaster.feeAssetId)) return false
  if (!status.result.proofResources.every(req => resources.some(ref =>
    req.resourceId === ref.resourceId && req.version === ref.version))) return false
  const sync = await client.getSyncStatus({ scope })
  if (
    !sync.ok ||
    !canonicalValueEqual(sync.result.scope, scope) ||
    sync.result.stage !== 'ready' ||
    sync.result.eligibilityStage !== 'ready'
  ) {
    return false
  }
  for (const resourceRef of resources) {
    if (!canonicalValueEqual(resourceRef.scope, scope)) return false
    const artifact = await client.getArtifactStatus({ resourceRef })
    if (!artifact.ok || artifact.result.stage !== 'verified' ||
        !canonicalValueEqual(artifact.result.resourceRef, resourceRef)) return false
  }
  return true
}

// The caller provides the current discovery epoch and a session-scoped recovery
// controller. Consent always refers to the exact quote displayed at confirmation.
export function useQuote({ client, recovery, intent, configEpoch, nowMs = Date.now }: QuoteOptions) {
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState<SafeError | null>(null)
  const [, update] = useReducer(n => n + 1, 0)
  const active = useRef<Quote | null>(null)
  const generation = useRef(0)
  const pendingCheck = useRef(false)
  const draft = useRef({ intent: structuredClone(intent), configEpoch, recovery })

  function invalidate() {
    generation.current++
    active.current = null
    setQuote(null)
  }

  useLayoutEffect(() => {
    const previous = draft.current
    if (previous.recovery !== recovery || previous.configEpoch !== configEpoch ||
        !canonicalValueEqual(previous.intent, intent)) {
      draft.current = { intent: structuredClone(intent), configEpoch, recovery }
      setError(null)
      invalidate()
    }
  })

  useLayoutEffect(() => () => {
    generation.current++
    active.current = null
  }, [recovery])

  useLayoutEffect(() => {
    let mounted = true
    let scheduled = false
    const detach = client.onRefresh(notice => {
      if (notice.topic === 'wallet' || notice.topic === 'capabilities' || notice.topic === 'network') {
        invalidate()
      }
      if (scheduled || !recovery.snapshot() ||
          !['operations', 'balances', 'network'].includes(notice.topic)) return
      scheduled = true
      queueMicrotask(async () => {
        if (!mounted) return
        scheduled = false
        await recovery.reconcile()
        if (mounted) sync()
      })
    })
    return () => {
      mounted = false
      detach()
    }
  }, [client, recovery])

  useLayoutEffect(() => {
    if (!quote) return
    const remaining = Date.parse(quote.expiresAt) - nowMs()
    if (!(remaining > 0)) {
      invalidate()
      return
    }
    const timer = setTimeout(invalidate, remaining)
    return () => clearTimeout(timer)
  }, [quote, nowMs])

  function valid(candidate: Quote) {
    return recovery.isCurrent() && active.current !== null &&
      canonicalValueEqual(active.current, candidate) &&
      canonicalValueEqual(draft.current.intent, candidate.intent) &&
      Date.parse(candidate.expiresAt) > nowMs() && !recovery.rejected(candidate)
  }

  async function estimate() {
    if (pendingCheck.current || !recovery.canEstimate()) return
    setError(null)
    invalidate()
    const token = generation.current
    const original = structuredClone(intent)
    const reply = await client.estimateOperation({ intent: original })
    if (token !== generation.current || !recovery.canEstimate()) return
    if (!reply.ok) {
      setError(reply.error)
      return
    }
    if (!canonicalValueEqual(reply.result.intent, original) ||
        !canonicalValueEqual(draft.current.intent, original) ||
        !(Date.parse(reply.result.expiresAt) > nowMs())) {
      setError({ code: 'changed', message: 'review', retry: 'never' })
      return
    }
    active.current = structuredClone(reply.result)
    setQuote(reply.result)
  }

  function sync() {
    const op = recovery.snapshot()?.operation
    if (active.current && (!valid(active.current) || (op && op.quote.quoteId === active.current.quoteId &&
        ['reviewRequired', 'cancelled', 'failed', 'reversed', 'completed', 'pending', 'uncertain'].includes(op.state)))) {
      invalidate()
    }
    update()
  }

  async function advance(
    action: 'create' | 'authorize' | 'submit',
    candidate: Quote | null,
    authorizationInteraction?: AuthorizationInteraction,
  ) {
    if (pendingCheck.current || recovery.blocked() || !candidate) return
    if (!valid(candidate)) {
      invalidate()
      return
    }
    pendingCheck.current = true
    update()
    const token = generation.current
    try {
      const ready = await prerequisites(client, candidate)
      if (generation.current !== token) return
      if (!ready || !valid(candidate)) {
        setError({ code: 'notReady', message: 'refresh', retry: 'readAgain' })
        invalidate()
        return
      }
      const outcomeError = await recovery.execute(
        action,
        structuredClone(candidate),
        authorizationInteraction !== undefined ? { authorizationInteraction } : undefined,
      )
      setError(outcomeError)
    } finally {
      pendingCheck.current = false
      sync()
    }
  }

  async function reconcile() {
    await recovery.reconcile()
    sync()
  }

  async function cancel() {
    const current = recovery.snapshot()?.operation
    if (!current) return
    invalidate()
    await recovery.execute('cancel', current.quote)
    sync()
  }

  return {
    quote, error, snapshot: recovery.snapshot(), blocked: recovery.blocked() || pendingCheck.current,
    estimate, invalidate, reconcile, cancel,
    confirm: (reviewed: Quote) => advance('create', reviewed),
    authorize: (interaction?: AuthorizationInteraction) => advance('authorize', quote, interaction),
    submit: () => advance('submit', quote),
  }
}
