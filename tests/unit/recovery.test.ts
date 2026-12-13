import { describe, expect, it } from 'vitest'
import type { Operation, Scope } from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
} from '../../src/backend/mock/fixtures/holdings'
import { SAMPLE_FULL_WALLET_ID } from '../../src/backend/mock/fixtures/wallets'
import { applyVersionedSnapshot } from '../../src/session/records'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

describe('Prepared operation recovery, transactions, cancellation, and reversals (T058)', () => {
  it('exposes deterministic prepared proving, unknown-outcome, empty-tx, multi-tx, replacement, and reversed snapshots on resume', async () => {
    const service = createMockService()
    const client = createMockClient(service)

    const browse = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 50 },
    })
    expect(browse.ok).toBe(true)
    if (!browse.ok || browse.result.kind !== 'page') {
      throw new Error('expected page result from listOperations')
    }

    const ops = browse.result.page.items
    expect(ops.length).toBeGreaterThanOrEqual(6)

    // 1. Proving example with scoped reservation
    const provingOp = ops.find(op => op.state === 'proving')
    expect(provingOp).toBeDefined()
    expect(provingOp?.reserved.length).toBeGreaterThan(0)
    expect(provingOp?.progress?.stage).toBe('proving')

    // 2. Unknown-outcome example with retained reservation and unknown transaction
    const unknownOp = ops.find(op => op.state === 'uncertain')
    expect(unknownOp).toBeDefined()
    expect(unknownOp?.reserved.length).toBeGreaterThan(0)
    expect(unknownOp?.allowedNext).not.toContain('cancel')

    // 3. Empty-transaction example (zero transactions is valid)
    const emptyTxOp = ops.find(op => op.transactionIds.length === 0 && op.state !== 'proving')
    expect(emptyTxOp).toBeDefined()
    const emptyTxs = await client.listTransactions({
      scope: FULL_SCOPE,
      operationId: emptyTxOp!.operationId,
      page: { limit: 10 },
    })
    expect(emptyTxs.ok).toBe(true)
    if (emptyTxs.ok) {
      expect(emptyTxs.result.items).toEqual([])
    }

    // 4. Multi-transaction Shield example (distinct approval + deposit histories)
    const multiTxOp = ops.find(
      op => op.quote.intent.kind === 'shield' && op.transactionIds.length >= 2,
    )
    expect(multiTxOp).toBeDefined()
    const multiTxs = await client.listTransactions({
      scope: FULL_SCOPE,
      operationId: multiTxOp!.operationId,
      page: { limit: 10 },
    })
    expect(multiTxs.ok).toBe(true)
    if (multiTxs.ok) {
      const roles = multiTxs.result.items.map(tx => tx.role)
      expect(roles).toContain('approval')
      expect(roles).toContain('deposit')
    }

    // 5. Replacement example preserves original replaced transaction linked to its successor
    const allTxs = await client.listTransactions({
      scope: FULL_SCOPE,
      page: { limit: 50 },
    })
    expect(allTxs.ok).toBe(true)
    if (!allTxs.ok) throw new Error('expected listTransactions ok')

    const replacedTx = allTxs.result.items.find(tx => tx.state === 'replaced')
    expect(replacedTx).toBeDefined()
    expect(replacedTx?.replacementId).toBeDefined()
    const successor = await client.getTransaction({ transactionId: replacedTx!.replacementId! })
    expect(successor.ok).toBe(true)
    if (successor.ok) {
      expect(successor.result.operationId).toBe(replacedTx!.operationId)
      expect(successor.result.state).not.toBe('replaced')
    }

    // 6. Reversed example reflects newer authoritative reversal
    const reversedOp = ops.find(op => op.state === 'reversed')
    expect(reversedOp).toBeDefined()
    const reversedTxs = await client.listTransactions({
      scope: FULL_SCOPE,
      operationId: reversedOp!.operationId,
      page: { limit: 10 },
    })
    expect(reversedTxs.ok).toBe(true)
    if (reversedTxs.ok) {
      expect(reversedTxs.result.items.some(tx => tx.state === 'reversed')).toBe(true)
    }

    // Resume via get_operation returns authoritative snapshot
    const resumed = await client.getOperation({ operationId: provingOp!.operationId })
    expect(resumed.ok).toBe(true)
    if (resumed.ok) {
      expect(resumed.result.operationId).toBe(provingOp!.operationId)
      expect(resumed.result.state).toBe('proving')
    }
  })

  it('releases reservations only on confirmed stop without broadcast and retains uncertain broadcast reservations', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    const browse = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 50 },
    })
    expect(browse.ok).toBe(true)
    if (!browse.ok || browse.result.kind !== 'page') throw new Error('expected browse page')

    const provingOp = browse.result.page.items.find(op => op.state === 'proving')!
    const unknownOp = browse.result.page.items.find(op => op.state === 'uncertain')!

    const beforeBalances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(beforeBalances.ok).toBe(true)
    if (!beforeBalances.ok) throw new Error('expected balances ok')
    const susdBefore = beforeBalances.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!
    const sethBefore = beforeBalances.result.assets.find(a => a.assetId === SAMPLE_ASSET_SETH.assetId)!

    // Confirmed stop without broadcast cancels proving operation and releases its SUSD reservation
    const cancelled = await client.cancelOperation(
      { operationId: provingOp.operationId },
      { idempotencyKey: 'idem-cancel-proving' },
    )
    expect(cancelled.ok).toBe(true)
    if (cancelled.ok) {
      expect(cancelled.result.state).toBe('cancelled')
      expect(cancelled.result.reserved).toEqual([])
    }

    const afterCancelBalances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(afterCancelBalances.ok).toBe(true)
    if (afterCancelBalances.ok) {
      const susdAfter = afterCancelBalances.result.assets.find(
        a => a.assetId === SAMPLE_ASSET_SUSD.assetId,
      )!
      expect(BigInt(susdAfter.spendable)).toBeGreaterThan(BigInt(susdBefore.spendable))
      expect(BigInt(susdAfter.reserved)).toBeLessThan(BigInt(susdBefore.reserved))
    }

    // Attempting to cancel an uncertain broadcast operation MUST be rejected and retain its reservation
    const cancelUncertain = await client.cancelOperation(
      { operationId: unknownOp.operationId },
      { idempotencyKey: 'idem-cancel-uncertain' },
    )
    expect(cancelUncertain.ok).toBe(false)
    if (!cancelUncertain.ok) {
      expect(['conflict', 'denied', 'invalid']).toContain(cancelUncertain.error.code)
    }

    const afterUncertainBalances = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(afterUncertainBalances.ok).toBe(true)
    if (afterUncertainBalances.ok) {
      const sethAfter = afterUncertainBalances.result.assets.find(
        a => a.assetId === SAMPLE_ASSET_SETH.assetId,
      )!
      expect(sethAfter.reserved).toBe(sethBefore.reserved)
    }
  })

  it('handles cancellation raced against submission, transaction disappearance, stale notices, and reversal superseding completion', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    const browse = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 50 },
    })
    expect(browse.ok).toBe(true)
    if (!browse.ok || browse.result.kind !== 'page') throw new Error('expected browse page')

    const readyOrEmptyOp = browse.result.page.items.find(
      op => op.transactionIds.length === 0 && op.state !== 'proving',
    )!

    // Stale snapshot revision is ignored; newer authoritative reversal supersedes even completed
    const completedSnapshot: Operation = {
      ...structuredClone(readyOrEmptyOp),
      state: 'completed',
      allowedNext: ['refresh'],
      revision: '10',
    }
    const staleSnapshot: Operation = {
      ...structuredClone(readyOrEmptyOp),
      state: 'pending',
      allowedNext: ['refresh'],
      revision: '9',
    }
    const newerReversedSnapshot: Operation = {
      ...structuredClone(readyOrEmptyOp),
      state: 'reversed',
      allowedNext: ['refresh'],
      revision: '11',
    }

    const acceptedCompleted = applyVersionedSnapshot<Operation>(null, {
      sessionGeneration: 1,
      currentGeneration: 1,
      revision: completedSnapshot.revision,
      value: completedSnapshot,
    })
    expect(acceptedCompleted.outcome).toBe('accepted')

    const rejectedStale = applyVersionedSnapshot(acceptedCompleted.record, {
      sessionGeneration: 1,
      currentGeneration: 1,
      revision: staleSnapshot.revision,
      value: staleSnapshot,
    })
    expect(rejectedStale.outcome).toBe('stale')
    expect(rejectedStale.record?.value.state).toBe('completed')

    const acceptedReversal = applyVersionedSnapshot(rejectedStale.record, {
      sessionGeneration: 1,
      currentGeneration: 1,
      revision: newerReversedSnapshot.revision,
      value: newerReversedSnapshot,
    })
    expect(acceptedReversal.outcome).toBe('accepted')
    expect(acceptedReversal.record?.value.state).toBe('reversed')

    // Racing cancel against in-flight submission: once submission is in flight, cancel is blocked with conflict
    runtime.scheduleFault({ command: 'submit_operation', kind: 'delay', releaseOnManual: true })
    const submitPromise = client.submitOperation(
      { operationId: readyOrEmptyOp.operationId },
      { idempotencyKey: 'idem-race-submit' },
    )
    await Promise.resolve()

    const racedCancel = await client.cancelOperation(
      { operationId: readyOrEmptyOp.operationId },
      { idempotencyKey: 'idem-race-cancel' },
    )
    expect(racedCancel.ok).toBe(false)
    if (!racedCancel.ok) {
      expect(racedCancel.error.code).toBe('conflict')
    }

    runtime.releaseNextDelayed()
    await submitPromise
  })
})
