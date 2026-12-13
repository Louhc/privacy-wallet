import { describe, expect, it } from 'vitest'
import type { Intent, Scope } from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
  SAMPLE_SHIELD_SPENDER,
} from '../../src/backend/mock/fixtures/holdings'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

const VIEW_ONLY_SCOPE: Scope = {
  walletId: SAMPLE_VIEW_ONLY_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

function makeShieldIntent(units: string): Extract<Intent, { kind: 'shield' }> {
  return {
    kind: 'shield',
    scope: FULL_SCOPE,
    assetId: SAMPLE_ASSET_SUSD.assetId,
    units,
    accountId: 'sample-acct-a',
    destination: {
      kind: 'private',
      applicability: 'restricted',
      chainId: SAMPLE_CHAIN_ID,
      value: 'sample-priv-addr-a',
    },
    spender: { ...SAMPLE_SHIELD_SPENDER },
  }
}

describe('Creation-key reconciliation, lookup semantics, and conflict handling (T057)', () => {
  it('enforces limit 1 without cursor on creationKey lookup and keeps empty history uncertain', async () => {
    const service = createMockService()
    const client = createMockClient(service)

    // Invalid lookup pagination (limit != 1 or cursor present) must be rejected
    const badLimit = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-missing-1' },
      page: { limit: 2 },
    })
    expect(badLimit.ok).toBe(false)
    if (!badLimit.ok) expect(badLimit.error.code).toBe('invalid')

    const withCursor = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: 'key-missing-1' },
      page: { limit: 1, cursor: 'cur-1' },
    })
    expect(withCursor.ok).toBe(false)
    if (!withCursor.ok) expect(withCursor.error.code).toBe('invalid')

    // View-only wallet has empty operation history; looking up an unknown key MUST be unresolved (never notAccepted)
    const emptyBrowse = await client.listOperations({
      scope: VIEW_ONLY_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 10 },
    })
    expect(emptyBrowse.ok).toBe(true)
    if (emptyBrowse.ok && emptyBrowse.result.kind === 'page') {
      expect(emptyBrowse.result.page.items).toEqual([])
    } else {
      throw new Error('expected empty page result for browse')
    }

    const unknownLookup = await client.listOperations({
      scope: VIEW_ONLY_SCOPE,
      filters: { kind: 'creationKey', key: 'key-never-recorded' },
      page: { limit: 1 },
    })
    expect(unknownLookup.ok).toBe(true)
    if (unknownLookup.ok) {
      expect(unknownLookup.result).toEqual({ kind: 'unresolved' })
    }
  })

  it('reconciles a lost create_operation reply before operationId arrival via scoped creationKey lookup', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    const intent = makeShieldIntent('2000000')
    const estimate = await client.estimateOperation({ intent })
    expect(estimate.ok).toBe(true)
    if (!estimate.ok) throw new Error('expected estimate ok')

    // Drop the create_operation reply AFTER the service accepted and persisted the receipt/operation
    runtime.scheduleFault({ command: 'create_operation', kind: 'drop', afterAccept: true })

    const creationKey = 'idem-lost-reply-create'
    const lostReply = await client.createOperation(
      { intent, confirmedQuote: estimate.result },
      { idempotencyKey: creationKey },
    )
    expect(lostReply.ok).toBe(false)
    if (!lostReply.ok) {
      expect(lostReply.error.code).toBe('unknownOutcome')
      expect(lostReply.error.retry).toBe('reconcile')
    }

    // Reconcile using original scope + creationKey + limit 1 + no cursor
    const reconciled = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: creationKey },
      page: { limit: 1 },
    })
    expect(reconciled.ok).toBe(true)
    if (!reconciled.ok || reconciled.result.kind !== 'found') {
      throw new Error('expected found lookup after lost creation reply')
    }
    const foundOp = reconciled.result.operation
    expect(foundOp.quote.quoteId).toBe(estimate.result.quoteId)

    // Cross-wallet lookup for the same key must NOT leak the operation
    const wrongWalletLookup = await client.listOperations({
      scope: VIEW_ONLY_SCOPE,
      filters: { kind: 'creationKey', key: creationKey },
      page: { limit: 1 },
    })
    expect(wrongWalletLookup.ok).toBe(true)
    if (wrongWalletLookup.ok) {
      expect(wrongWalletLookup.result).toEqual({ kind: 'unresolved' })
    }

    // Known operation ID can then be reread authoritatively
    const reread = await client.getOperation({ operationId: foundOp.operationId })
    expect(reread.ok).toBe(true)
    if (reread.ok) {
      expect(reread.result.operationId).toBe(foundOp.operationId)
    }
  })

  it('distinguishes delayed/unresolved lookup from definitive notAccepted rejection and rejects changed-payload replays', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    const intentA = makeShieldIntent('2000000')
    const estimateA = await client.estimateOperation({ intent: intentA })
    expect(estimateA.ok).toBe(true)
    if (!estimateA.ok) throw new Error('expected estimateA ok')

    // 1. Definitive rejection (expired quote) records a non-unresolved failure receipt -> lookup returns notAccepted
    runtime.setNow(Date.parse(estimateA.result.expiresAt) + 1000)
    const rejectedKey = 'idem-definitive-reject'
    const rejected = await client.createOperation(
      { intent: intentA, confirmedQuote: estimateA.result },
      { idempotencyKey: rejectedKey },
    )
    expect(rejected.ok).toBe(false)

    // Delayed lookup remains pending until manually released, then reports definitive notAccepted
    runtime.scheduleFault({ command: 'list_operations', kind: 'delay', releaseOnManual: true })
    const delayedLookupPromise = client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: rejectedKey },
      page: { limit: 1 },
    })
    await Promise.resolve()
    expect(runtime.pendingDelayedCount()).toBe(1)
    runtime.releaseNextDelayed()

    const lookupRejected = await delayedLookupPromise
    expect(lookupRejected.ok).toBe(true)
    if (lookupRejected.ok) {
      expect(lookupRejected.result).toEqual({ kind: 'notAccepted' })
    }

    // 2. Fresh estimate -> accepted creation -> same-key replay succeeds, changed payload returns conflict
    const freshEst = await client.estimateOperation({ intent: intentA })
    expect(freshEst.ok).toBe(true)
    if (!freshEst.ok) throw new Error('expected fresh estimate ok')

    const okKey = 'idem-replay-and-conflict'
    const first = await client.createOperation(
      { intent: intentA, confirmedQuote: freshEst.result },
      { idempotencyKey: okKey, requestId: 'req-same-1' },
    )
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error('expected first create ok')

    const replay = await client.createOperation(
      { intent: intentA, confirmedQuote: freshEst.result },
      { idempotencyKey: okKey, requestId: 'req-same-2' },
    )
    expect(replay.ok).toBe(true)
    if (replay.ok) {
      expect(replay.requestId).toBe('req-same-2')
      expect(replay.result.operationId).toBe(first.result.operationId)
    }

    const changedIntent = makeShieldIntent('3000000')
    const conflict = await client.createOperation(
      { intent: changedIntent, confirmedQuote: freshEst.result },
      { idempotencyKey: okKey },
    )
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) {
      expect(conflict.error.code).toBe('conflict')
    }

    // 3. While an in-flight create_operation receipt is pending, creationKey lookup reports unresolved
    const intentB = makeShieldIntent('1500000')
    const estB = await client.estimateOperation({ intent: intentB })
    expect(estB.ok).toBe(true)
    if (!estB.ok) throw new Error('expected estB ok')

    runtime.scheduleFault({ command: 'create_operation', kind: 'delay', releaseOnManual: true })
    const inflightKey = 'idem-inflight-create'
    const inflightPromise = client.createOperation(
      { intent: intentB, confirmedQuote: estB.result },
      { idempotencyKey: inflightKey },
    )
    await Promise.resolve()

    const pendingLookup = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: inflightKey },
      page: { limit: 1 },
    })
    expect(pendingLookup.ok).toBe(true)
    if (pendingLookup.ok) {
      expect(pendingLookup.result).toEqual({ kind: 'unresolved' })
    }

    runtime.releaseNextDelayed()
    const inflightDone = await inflightPromise
    expect(inflightDone.ok).toBe(true)

    const resolvedLookup = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'creationKey', key: inflightKey },
      page: { limit: 1 },
    })
    expect(resolvedLookup.ok).toBe(true)
    if (resolvedLookup.ok) {
      expect(resolvedLookup.result.kind).toBe('found')
    }
  })
})
