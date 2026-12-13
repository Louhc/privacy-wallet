import { describe, expect, it } from 'vitest'
import {
  createWriteCoordinator,
  type Operation,
  type PendingRequest,
  type Scope,
  type Transaction,
} from '../../src/backend/client'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { preparedOperationIds } from '../../src/backend/mock/fixtures/operations'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import {
  SAMPLE_ASSET_SETH,
  SAMPLE_ASSET_SUSD,
  SAMPLE_CHAIN_ID,
} from '../../src/backend/mock/fixtures/holdings'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
} from '../../src/backend/mock/fixtures/wallets'
import { createSensitiveCleanupRegistry } from '../../src/session/privacy'
import { applyVersionedSnapshot, createObservationLifecycle } from '../../src/session/records'
import { createPaymentRecovery } from '../../src/session/recovery'
import { createWalletScopeController } from '../../src/session/wallet-scope'

const FULL_SCOPE: Scope = {
  walletId: SAMPLE_FULL_WALLET_ID,
  chainId: SAMPLE_CHAIN_ID,
}

const VIEW_ONLY_SCOPE: Scope = {
  walletId: SAMPLE_VIEW_ONLY_WALLET_ID,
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

describe('US5 Scanned records, change vs income, pre-ID holds, and denied cross-wallet resolution (T090)', () => {
  it('tracks independent scanned receipts without fabricating operations, separates change from income, and updates balances on reversal', async () => {
    const service = createMockService()
    const client = createMockClient(service)

    const opsBefore = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 50 },
    })
    expect(opsBefore.ok).toBe(true)
    const opCountBefore =
      opsBefore.ok && opsBefore.result.kind === 'page' ? opsBefore.result.page.items.length : 0

    const balBefore = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balBefore.ok).toBe(true)
    if (!balBefore.ok) throw new Error('expected private balances before')
    const susdBefore = balBefore.result.assets.find(a => a.assetId === SAMPLE_ASSET_SUSD.assetId)!

    // Independent scanned incoming receipt without an operationId
    const scannedReceipt: Transaction = {
      transactionId: 'tx-scanned-only-recv-1',
      attributionId: 'attr-scanned-only-recv-1',
      scope: FULL_SCOPE,
      role: 'receive',
      source: 'scanned',
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '2500000' },
      state: 'confirmed',
      hash: 'sample-hash-scanned-only-recv',
      confirmations: '4',
      updatedAt: '2026-12-13T10:00:00Z',
      revision: '1',
    }
    service.recordTransaction(scannedReceipt, { attachToOperation: false, emitRefresh: true })

    // Independent scanned change record without an operationId: must NOT count as income
    const scannedChange: Transaction = {
      transactionId: 'tx-scanned-only-change-1',
      scope: FULL_SCOPE,
      role: 'change',
      source: 'scanned',
      value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
      change: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '7000000' },
      state: 'confirmed',
      updatedAt: '2026-12-13T10:01:00Z',
      revision: '1',
    }
    service.recordTransaction(scannedChange, { attachToOperation: false, emitRefresh: true })

    // Zero new operations fabricated
    const opsAfter = await client.listOperations({
      scope: FULL_SCOPE,
      filters: { kind: 'browse' },
      page: { limit: 50 },
    })
    expect(opsAfter.ok).toBe(true)
    if (opsAfter.ok && opsAfter.result.kind === 'page') {
      expect(opsAfter.result.page.items.length).toBe(opCountBefore)
    }

    // Both independent transactions appear in list_transactions with no operationId
    const txList = await client.listTransactions({ scope: FULL_SCOPE, page: { limit: 50 } })
    expect(txList.ok).toBe(true)
    if (!txList.ok) throw new Error('expected list_transactions ok')
    const foundRecv = txList.result.items.find(t => t.transactionId === scannedReceipt.transactionId)
    const foundChange = txList.result.items.find(t => t.transactionId === scannedChange.transactionId)
    expect(foundRecv?.operationId).toBeUndefined()
    expect(foundRecv?.source).toBe('scanned')
    expect(foundRecv?.role).toBe('receive')
    expect(foundChange?.operationId).toBeUndefined()
    expect(foundChange?.role).toBe('change')

    // Only the receive receipt increased spendable by 2.5 SUSD; change did NOT count as income
    const balAfterReceipt = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balAfterReceipt.ok).toBe(true)
    if (!balAfterReceipt.ok) throw new Error('expected private balances after receipt')
    const susdAfterReceipt = balAfterReceipt.result.assets.find(
      a => a.assetId === SAMPLE_ASSET_SUSD.assetId,
    )!
    expect(BigInt(susdAfterReceipt.spendable)).toBe(BigInt(susdBefore.spendable) + 2_500_000n)

    // Reversing the scanned receipt bumps its revision and deducts its prior credit from private balances
    const reversed = service.reverseTransaction(scannedReceipt.transactionId, { emitRefresh: true })
    expect(reversed?.state).toBe('reversed')
    expect(BigInt(reversed!.revision)).toBeGreaterThan(BigInt(scannedReceipt.revision))

    const balAfterReversal = await client.getPrivateBalances({ scope: FULL_SCOPE })
    expect(balAfterReversal.ok).toBe(true)
    if (!balAfterReversal.ok) throw new Error('expected private balances after reversal')
    const susdAfterReversal = balAfterReversal.result.assets.find(
      a => a.assetId === SAMPLE_ASSET_SUSD.assetId,
    )!
    expect(BigInt(susdAfterReversal.spendable)).toBe(BigInt(susdBefore.spendable))
  })

  it('clears pending and incoming scanned-receipt buckets when receipts drop or fail (T162)', async () => {
    for (const [initialState, bucket] of [['pending', 'pendingDeposit'], ['included', 'incoming']] as const) {
      for (const terminalState of ['dropped', 'failed'] as const) {
        const service = createMockService()
        const client = createMockClient(service)
        const before = await client.getPrivateBalances({ scope: FULL_SCOPE })
        if (!before.ok) throw new Error('expected balances before scanned receipt')
        const beforeRow = before.result.assets.find(row => row.assetId === SAMPLE_ASSET_SUSD.assetId)!
        const transactionId = `tx-t162-${initialState}-${terminalState}`
        service.recordTransaction({
          transactionId,
          attributionId: `attr-t162-${initialState}-${terminalState}`,
          scope: FULL_SCOPE,
          role: 'receive',
          source: 'scanned',
          value: { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '1000000' },
          state: initialState,
          updatedAt: '2026-12-13T10:00:00Z',
          revision: '1',
        }, { attachToOperation: false })

        const attributed = await client.getPrivateBalances({ scope: FULL_SCOPE })
        if (!attributed.ok) throw new Error('expected attributed balances')
        const attributedRow = attributed.result.assets.find(row => row.assetId === SAMPLE_ASSET_SUSD.assetId)!
        expect(BigInt(attributedRow[bucket])).toBe(BigInt(beforeRow[bucket]) + 1_000_000n)

        expect(service.updateTransactionState(transactionId, { state: terminalState })?.state).toBe(terminalState)
        const cleared = await client.getPrivateBalances({ scope: FULL_SCOPE })
        if (!cleared.ok) throw new Error('expected cleared balances')
        const clearedRow = cleared.result.assets.find(row => row.assetId === SAMPLE_ASSET_SUSD.assetId)!
        expect(BigInt(clearedRow[bucket])).toBe(BigInt(beforeRow[bucket]))
      }
    }
  })

  it('rediscovers pre-ID holds after restart without client keys, blocks competing writes, and denies cross-wallet resolution', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    service.preparePrivateSpend(FULL_SCOPE)
    const client = createMockClient(service)

    const pendingRecord: PendingRequest = {
      recoveryRef: 'rec-preid-hold-1',
      category: 'write',
      command: 'create_operation',
      state: 'unresolved',
      blockedScope: {
        kind: 'network',
        scope: FULL_SCOPE,
        reserved: [
          { chainId: SAMPLE_CHAIN_ID, assetId: SAMPLE_ASSET_SUSD.assetId, units: '2000000' },
        ],
      },
      nextAction: 'reconcile',
      updatedAt: runtime.nowUtc(),
      revision: '1',
    }
    service.recordPendingRequest(pendingRecord, { applyHolds: true })

    // Wallet-scoped discovery returns the pre-ID pending request and holds
    const listed = await client.listPendingRequests({
      context: { kind: 'wallet', walletId: FULL_SCOPE.walletId, chainId: FULL_SCOPE.chainId },
      page: { limit: 10 },
    })
    expect(listed.ok).toBe(true)
    if (!listed.ok) throw new Error('expected listPendingRequests ok')
    expect(listed.result.items).toHaveLength(1)
    expect(listed.result.items[0]?.recoveryRef).toBe('rec-preid-hold-1')
    expect(listed.result.items[0]?.blockedScope).toEqual(pendingRecord.blockedScope)

    // Competing payment estimation is blocked by the service while pre-ID hold is unresolved
    const competingEstimate = await client.estimateOperation({
      intent: {
        kind: 'transfer',
        scope: FULL_SCOPE,
        assetId: SAMPLE_ASSET_SUSD.assetId,
        units: '1000000',
        destination: {
          kind: 'private',
          applicability: 'universal',
          value: '0zk1sample-universal-recipient',
        },
        method: 'broadcaster',
      },
    })
    expect(competingEstimate.ok).toBe(false)
    if (!competingEstimate.ok) {
      expect(competingEstimate.error.code).toBe('conflict')
    }

    // Cross-wallet resolution via list_pending_requests and list_operations(recoveryRef) MUST be denied
    const crossWalletPending = await client.listPendingRequests({
      context: {
        kind: 'wallet',
        walletId: VIEW_ONLY_SCOPE.walletId,
        chainId: VIEW_ONLY_SCOPE.chainId,
        recoveryRef: 'rec-preid-hold-1',
      },
      page: { limit: 10 },
    })
    expect(crossWalletPending.ok).toBe(false)
    if (!crossWalletPending.ok) {
      expect(crossWalletPending.error.code).toBe('denied')
    }

    const crossWalletLookup = await client.listOperations({
      scope: VIEW_ONLY_SCOPE,
      filters: { kind: 'recoveryRef', recoveryRef: 'rec-preid-hold-1' },
      page: { limit: 1 },
    })
    expect(crossWalletLookup.ok).toBe(false)
    if (!crossWalletLookup.ok) {
      expect(crossWalletLookup.error.code).toBe('denied')
    }

    // Onboarding context MUST NOT resolve a wallet financial recoveryRef
    const onboardingLeak = await client.listPendingRequests({
      context: { kind: 'onboarding', recoveryRef: 'rec-preid-hold-1' },
      page: { limit: 10 },
    })
    expect(onboardingLeak.ok).toBe(false)
    if (!onboardingLeak.ok) {
      expect(onboardingLeak.error.code).toBe('denied')
    }

    // Fresh UI client with zero saved keys rediscovers pre-ID hold on wallet authentication
    const freshCoordinator = createWriteCoordinator(client)
    const freshWalletScope = createWalletScopeController({
      client,
      writeCoordinator: freshCoordinator,
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: SAMPLE_CHAIN_ID,
    })
    await freshWalletScope.selectWallet(FULL_SCOPE.walletId)
    expect(freshWalletScope.getState().pendingRequests).toHaveLength(1)

    const freshRecovery = createPaymentRecovery(
      client,
      freshCoordinator,
      FULL_SCOPE,
      () => freshWalletScope.getState().session.lockState === 'unlocked',
    )
    expect(freshRecovery.blocked()).toBe(true)
    expect(freshRecovery.canEstimate()).toBe(false)

    // Unknown recoveryRef returns unresolved (never inferring notAccepted from a missing record)
    const missingLookup = await freshRecovery.reconcileByRecoveryRef('rec-missing-never-existed')
    expect(missingLookup.kind).toBe('unresolved')

    // Resolving the pre-ID pending request to an authoritative operation returns found
    const targetOp = service.listOperationRecords(FULL_SCOPE)[0]!
    service.resolvePendingRequest('rec-preid-hold-1', {
      state: 'resolved',
      nextAction: 'readOperation',
      resultRef: { kind: 'operation', scope: FULL_SCOPE, operationId: targetOp.operationId },
      clearBlockedHolds: true,
    })
    const resolved = await freshRecovery.reconcileByRecoveryRef('rec-preid-hold-1')
    expect(resolved.kind).toBe('found')
    if (resolved.kind === 'found') {
      expect(resolved.operation.operationId).toBe(targetOp.operationId)
    }
  })
})


describe('Prepared operation authorization invariants (T154)', () => {
  it('keeps proving and Shield authorization purposes aligned with the data model', () => {
    const service = createMockService()
    const ids = preparedOperationIds(FULL_SCOPE.walletId)
    const operations = service.listOperationRecords(FULL_SCOPE)
    const proving = operations.find(operation => operation.operationId === ids.proving)
    const multi = operations.find(operation => operation.operationId === ids.multiTransaction)
    expect(proving?.authorization).toEqual({ privateSpend: 'granted', publicSign: 'notRequired' })
    expect(multi?.authorization).toEqual({ privateSpend: 'notRequired', publicSign: 'granted' })
  })
})
