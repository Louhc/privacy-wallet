import { describe, expect, it } from 'vitest'
import { createWriteCoordinator } from '../../src/backend/write-coordinator'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import {
  ALL_WRITE_COMMANDS,
  deriveWriteReceiptScope,
  normalizeWriteRequest,
} from '../../src/backend/mock/receipts'
import type { SafeError, Sync } from '../../src/backend/client'

describe('Service write receipts and client write coordination (T014)', () => {
  it('derives scoped receipts and canonical normalized payloads across all 18 write commands', () => {
    expect(ALL_WRITE_COMMANDS).toHaveLength(18)

    const onboardingScope = deriveWriteReceiptScope('caller-a', 'create_wallet', {
      setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' },
    })
    expect(onboardingScope.scopeKey).toContain('onboarding')
    expect(onboardingScope.callerId).toBe('caller-a')

    const syncScope = deriveWriteReceiptScope('caller-a', 'start_sync', {
      scope: { walletId: 'sample-wallet-a', chainId: '1001' },
    })
    expect(syncScope.walletId).toBe('sample-wallet-a')
    expect(syncScope.chainId).toBe('1001')

    const normA = normalizeWriteRequest('update_settings', {
      context: { walletId: 'w1' },
      changes: { revision: '1', autoLockSeconds: '300', network: '1001' },
    })
    const normB = normalizeWriteRequest('update_settings', {
      changes: { network: '1001', autoLockSeconds: '300', revision: '1' },
      context: { walletId: 'w1' },
    })
    expect(normA).toBe(normB)
  })

  it('coalesces concurrent identical deliveries and returns the same logical result with each current delivery ID', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    let handlerExecutions = 0

    service.registerHandler('start_sync', request => {
      handlerExecutions += 1
      return {
        scope: structuredClone(request.args.scope),
        origin: '0',
        current: '0',
        target: '1000',
        stage: 'syncing',
        eligibilityStage: 'checking',
        supportedActions: ['scan'],
        updatedAt: runtime.nowUtc(),
        canRetry: false,
        revision: String(handlerExecutions),
      } satisfies Sync
    })

    const client = createMockClient(service)
    runtime.scheduleFault({ command: 'start_sync', kind: 'delay', releaseOnManual: true })

    const firstPromise = client.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-concurrent-1', idempotencyKey: 'idem-concurrent-sync' },
    )
    const secondPromise = client.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-concurrent-2', idempotencyKey: 'idem-concurrent-sync' },
    )

    // Allow both requests to reach the service while the first is still paused.
    await Promise.resolve()
    expect(runtime.pendingDelayedCount()).toBe(1)

    runtime.releaseNextDelayed()

    const [first, second] = await Promise.all([firstPromise, secondPromise])
    expect(handlerExecutions).toBe(1)
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(first.requestId).toBe('req-concurrent-1')
      expect(second.requestId).toBe('req-concurrent-2')
      expect(first.result).toEqual(second.result)
    }

    // Subsequent sequential replay also returns the same logical result under the new delivery ID.
    const third = await client.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-replay-3', idempotencyKey: 'idem-concurrent-sync' },
    )
    expect(handlerExecutions).toBe(1)
    expect(third.ok).toBe(true)
    if (first.ok && third.ok) {
      expect(third.requestId).toBe('req-replay-3')
      expect(third.result).toEqual(first.result)
    }
  })

  it('rejects changed arguments on the same idempotency key with conflict (both onboarding and scoped)', async () => {
    const service = createMockService()
    let createCount = 0
    service.registerHandler('create_wallet', request => {
      createCount += 1
      const sampleId = request.args.setup.kind === 'sample' ? request.args.setup.sampleId : 'protected'
      return {
        status: 'completed',
        walletId: `created-${sampleId}-${createCount}`,
        next: 'refresh',
      }
    })

    const client = createMockClient(service)
    const first = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' } },
      { requestId: 'req-onboard-1', idempotencyKey: 'idem-onboard-1' },
    )
    expect(first.ok).toBe(true)
    expect(createCount).toBe(1)

    // Identical onboarding replay returns the same logical result with current requestId.
    const replay = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' } },
      { requestId: 'req-onboard-2', idempotencyKey: 'idem-onboard-1' },
    )
    expect(createCount).toBe(1)
    expect(replay.ok).toBe(true)
    if (first.ok && replay.ok) {
      expect(replay.requestId).toBe('req-onboard-2')
      expect(replay.result).toEqual(first.result)
    }

    // Changed arguments with same idempotencyKey yield conflict without executing handler.
    const changed = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' } },
      { requestId: 'req-onboard-3', idempotencyKey: 'idem-onboard-1' },
    )
    expect(createCount).toBe(1)
    expect(changed.ok).toBe(false)
    if (!changed.ok) {
      expect(changed.error.code).toBe('conflict')
      expect(changed.error.retry).toBe('newReview')
    }
  })

  it('enforces lock, ownership, and permission checks on replay', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    let syncRuns = 0

    service.registerHandler('start_sync', request => {
      syncRuns += 1
      return {
        scope: structuredClone(request.args.scope),
        origin: '0',
        current: '10',
        target: '1000',
        stage: 'syncing',
        eligibilityStage: 'checking',
        supportedActions: ['scan'],
        updatedAt: runtime.nowUtc(),
        canRetry: false,
        revision: String(syncRuns),
      } satisfies Sync
    })

    const ownerClient = createMockClient(service, { callerId: 'demo-caller' })
    const otherClient = createMockClient(service, { callerId: 'other-caller' })

    const initial = await ownerClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-lock-1', idempotencyKey: 'idem-sync-lock-test' },
    )
    expect(initial.ok).toBe(true)
    expect(syncRuns).toBe(1)

    // Lock the wallet: replay must fail with locked, never returning cached unlocked result.
    const locked = await ownerClient.lockWallet(
      { walletId: 'sample-wallet-a' },
      { requestId: 'req-do-lock', idempotencyKey: 'idem-do-lock' },
    )
    expect(locked.ok).toBe(true)

    const replayWhileLocked = await ownerClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-lock-2', idempotencyKey: 'idem-sync-lock-test' },
    )
    expect(syncRuns).toBe(1)
    expect(replayWhileLocked.ok).toBe(false)
    if (!replayWhileLocked.ok) {
      expect(replayWhileLocked.error.code).toBe('locked')
    }

    // Unlock wallet, revoke sync permission: replay must be denied.
    const rec = service.getWalletRecord('sample-wallet-a')!
    rec.locked = false
    rec.allowed = rec.allowed.filter(a => a !== 'sync')
    service.setWalletRecord(rec)

    const replayDenied = await ownerClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-lock-3', idempotencyKey: 'idem-sync-lock-test' },
    )
    expect(syncRuns).toBe(1)
    expect(replayDenied.ok).toBe(false)
    if (!replayDenied.ok) {
      expect(replayDenied.error.code).toBe('denied')
    }

    // Restore sync permission; another caller cannot replay owner's wallet receipt.
    rec.allowed = [...rec.allowed, 'sync']
    service.setWalletRecord(rec)

    const otherCallerReplay = await otherClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-other-caller', idempotencyKey: 'idem-sync-lock-test' },
    )
    expect(syncRuns).toBe(1)
    expect(otherCallerReplay.ok).toBe(false)
    if (!otherCallerReplay.ok) {
      expect(otherCallerReplay.error.code).toBe('denied')
    }

    // Owner with unlocked wallet and restored permission receives original logical outcome.
    const replayRestored = await ownerClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-lock-4', idempotencyKey: 'idem-sync-lock-test' },
    )
    expect(syncRuns).toBe(1)
    expect(replayRestored.ok).toBe(true)
    if (initial.ok && replayRestored.ok) {
      expect(replayRestored.requestId).toBe('req-lock-4')
      expect(replayRestored.result).toEqual(initial.result)
    }
  })

  it('atomically rejects conflicting writes while in flight and blocks after lost client keys', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    let syncExecutions = 0

    service.registerHandler('start_sync', request => {
      syncExecutions += 1
      return {
        scope: structuredClone(request.args.scope),
        origin: '0',
        current: '0',
        target: '1000',
        stage: 'syncing',
        eligibilityStage: 'checking',
        supportedActions: ['scan'],
        updatedAt: runtime.nowUtc(),
        canRetry: false,
        revision: String(syncExecutions),
      } satisfies Sync
    })

    const client = createMockClient(service)
    runtime.scheduleFault({ command: 'start_sync', kind: 'delay', releaseOnManual: true })

    // First write starts and pauses in flight.
    const firstWrite = client.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-conflict-1', idempotencyKey: 'idem-key-a' },
    )

    await Promise.resolve()

    // A second conflicting write with a DIFFERENT key (as if from another caller/lost key)
    // must be atomically rejected without running its handler.
    const conflictingWrite = await client.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'req-conflict-2', idempotencyKey: 'idem-key-b' },
    )
    expect(conflictingWrite.ok).toBe(false)
    if (!conflictingWrite.ok) {
      expect(conflictingWrite.error.code).toBe('conflict')
      expect(conflictingWrite.error.retry).toBe('reconcile')
    }
    expect(syncExecutions).toBe(0)

    // Locking the wallet is protective and must NOT be blocked by an in-flight sync.
    runtime.releaseNextDelayed()
    const firstResult = await firstWrite
    expect(firstResult.ok).toBe(true)
    expect(syncExecutions).toBe(1)

    // Now simulate an unresolved write outcome (unknownOutcome) followed by complete client state loss.
    let uncertainExecutions = 0
    service.registerHandler('update_settings', (): SafeError => {
      uncertainExecutions += 1
      return { code: 'unknownOutcome', message: 'refresh', retry: 'reconcile' }
    })

    const coordinator1 = createWriteCoordinator(client)
    const firstAttempt = await coordinator1.execute(
      'update_settings',
      {
        context: { walletId: 'sample-wallet-a' },
        changes: { network: '1001', autoLockSeconds: '300', revision: '0' },
      },
      {
        actionKey: 'settings:sample-wallet-a',
        conflictKeys: ['settings:sample-wallet-a'],
      },
    )
    expect(firstAttempt.status).toBe('unresolved')
    expect(uncertainExecutions).toBe(1)

    // Simulate client state loss (e.g., lock cleared keys and a brand new coordinator is created).
    coordinator1.maskOnLock()
    expect(coordinator1.listTrackedWrites()).toHaveLength(0)

    const freshCoordinator = createWriteCoordinator(client)
    const secondAttemptAfterKeyLoss = await freshCoordinator.execute(
      'update_settings',
      {
        context: { walletId: 'sample-wallet-a' },
        changes: { network: '1001', autoLockSeconds: '600', revision: '0' },
      },
      {
        actionKey: 'settings:sample-wallet-a',
        conflictKeys: ['settings:sample-wallet-a'],
      },
    )

    // Even with a fresh client and brand-new idempotency key, the service atomically blocks
    // the conflicting write until the unresolved receipt is reconciled or reset.
    expect(uncertainExecutions).toBe(1)
    expect(secondAttemptAfterKeyLoss.status).toBe('rejected')
    if (secondAttemptAfterKeyLoss.status === 'rejected') {
      expect(secondAttemptAfterKeyLoss.error.code).toBe('conflict')
      expect(secondAttemptAfterKeyLoss.error.retry).toBe('reconcile')
    }

    // Protective lock_wallet is still allowed even while settings write is unresolved.
    const lockWhileUnresolved = await client.lockWallet(
      { walletId: 'sample-wallet-a' },
      { requestId: 'req-lock-allowed', idempotencyKey: 'idem-lock-allowed' },
    )
    expect(lockWhileUnresolved.ok).toBe(true)
  })

  it('suppresses duplicate clicks, blocks conflicting writes, masks on lock, and never auto-retries in client coordinator', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    let dispatchCount = 0

    service.registerHandler('start_sync', request => {
      dispatchCount += 1
      return {
        scope: structuredClone(request.args.scope),
        origin: '0',
        current: '0',
        target: '1000',
        stage: 'syncing',
        eligibilityStage: 'checking',
        supportedActions: ['scan'],
        updatedAt: runtime.nowUtc(),
        canRetry: false,
        revision: String(dispatchCount),
      } satisfies Sync
    })

    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)
    runtime.scheduleFault({ command: 'start_sync', kind: 'delay', releaseOnManual: true })

    const first = coordinator.execute(
      'start_sync',
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      {
        actionKey: 'sync:sample-wallet-a:1001',
        conflictKeys: ['scope:sample-wallet-a:1001'],
      },
    )

    // Duplicate click while in flight dispatches zero additional backend writes.
    const duplicateClick = await coordinator.execute(
      'start_sync',
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      {
        actionKey: 'sync:sample-wallet-a:1001',
        conflictKeys: ['scope:sample-wallet-a:1001'],
      },
    )
    expect(duplicateClick.status).toBe('suppressed')

    // Different action sharing the same conflict key is blocked immediately.
    const conflictingAction = await coordinator.execute(
      'update_settings',
      {
        context: { walletId: 'sample-wallet-a' },
        changes: { network: '1001', autoLockSeconds: '300', revision: '0' },
      },
      {
        actionKey: 'settings:sample-wallet-a',
        conflictKeys: ['scope:sample-wallet-a:1001', 'settings:sample-wallet-a'],
      },
    )
    expect(conflictingAction.status).toBe('blocked')

    // Mask on lock clears client state and prevents late replies from surfacing unmasked.
    coordinator.maskOnLock()
    expect(coordinator.listTrackedWrites()).toHaveLength(0)

    runtime.releaseNextDelayed()
    const firstDone = await first
    expect(firstDone.status).toBe('masked')
    expect(dispatchCount).toBe(1)

    // Dropped reply transitions to unresolved with zero automatic retries.
    runtime.scheduleFault({ command: 'start_sync', kind: 'drop' })
    const dropped = await coordinator.execute(
      'start_sync',
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      {
        actionKey: 'sync:sample-wallet-a:1001',
        conflictKeys: ['scope:sample-wallet-a:1001'],
      },
    )
    expect(dropped.status).toBe('unresolved')
    expect(dispatchCount).toBe(1) // no automatic retry occurred
  })
})
