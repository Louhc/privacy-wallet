import { describe, expect, it } from 'vitest'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
  createDefaultSampleWallets,
} from '../../src/backend/mock/fixtures/wallets'
import { createWalletScopeController } from '../../src/session/wallet-scope'
import { createSensitiveCleanupRegistry } from '../../src/session/privacy'
import { createObservationLifecycle } from '../../src/session/records'
import { createWriteCoordinator } from '../../src/backend/client'

describe('Mock wallet lifecycle and session isolation (T030)', () => {
  it('defines two isolated fictitious full and view-only sample wallets with distinct permissions and optional account link', async () => {
    const fixtures = createDefaultSampleWallets('demo-caller', 0)
    expect(fixtures).toHaveLength(2)

    const full = fixtures.find(w => w.walletId === SAMPLE_FULL_WALLET_ID)
    const viewOnly = fixtures.find(w => w.walletId === SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(full).toBeDefined()
    expect(viewOnly).toBeDefined()

    expect(full!.walletType).toBe('full')
    expect(full!.accountId).toBeDefined()
    expect(full!.allowed).toContain('transfer')
    expect(full!.allowed).toContain('shield')

    expect(viewOnly!.walletType).toBe('viewOnly')
    expect(viewOnly!.accountId).toBeUndefined()
    expect(viewOnly!.allowed).toContain('view')
    expect(viewOnly!.allowed).not.toContain('transfer')
    expect(viewOnly!.allowed).not.toContain('unshield')

    // Isolated private addresses
    expect(full!.addresses[0]?.value).not.toBe(viewOnly!.addresses[0]?.value)
  })

  it('supports sample-only create_wallet and import_wallet with network-bound optional scanOrigin', async () => {
    const runtime = createMockRuntime({ initialUtc: '2026-12-12T12:00:00Z' })
    const service = createMockService({ runtime, seed: { wallets: [] } })
    const client = createMockClient(service)

    const emptyList = await client.listWallets({ page: { limit: 10 } })
    expect(emptyList.ok).toBe(true)
    if (emptyList.ok) {
      expect(emptyList.result.items).toEqual([])
    }

    // Create full sample wallet
    const created = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' } },
      { requestId: 'req-create-1', idempotencyKey: 'idem-create-a' },
    )
    expect(created.ok).toBe(true)
    if (!created.ok || created.result.status !== 'completed') {
      throw new Error('expected completed create_wallet')
    }
    expect(created.result.walletId).toBe(SAMPLE_FULL_WALLET_ID)
    expect(['refresh', 'unlock', 'sync']).toContain(created.result.next)

    // Import view-only sample wallet with valid network-bound scanOrigin
    const imported = await client.importWallet(
      {
        importChoice: { kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' },
        scanOrigin: { chainId: '1001', height: '100' },
      },
      { requestId: 'req-import-1', idempotencyKey: 'idem-import-b' },
    )
    expect(imported.ok).toBe(true)
    if (!imported.ok || imported.result.status !== 'completed') {
      throw new Error('expected completed import_wallet')
    }
    expect(imported.result.walletId).toBe(SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(imported.result.next).toBe('sync')

    // Reject import_wallet with unsupported network in scanOrigin
    const badNetwork = await client.importWallet(
      {
        importChoice: { kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' },
        scanOrigin: { chainId: '9999', height: '10' },
      },
      { requestId: 'req-import-bad-net', idempotencyKey: 'idem-import-bad-net' },
    )
    expect(badNetwork.ok).toBe(false)
    if (!badNetwork.ok) {
      expect(badNetwork.error.code).toBe('unsupported')
    }

    // Reject import_wallet with scanOrigin height exceeding current available network height
    const badHeight = await client.importWallet(
      {
        importChoice: { kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' },
        scanOrigin: { chainId: '1001', height: '999999' },
      },
      { requestId: 'req-import-bad-height', idempotencyKey: 'idem-import-bad-height' },
    )
    expect(badHeight.ok).toBe(false)
    if (!badHeight.ok) {
      expect(badHeight.error.code).toBe('invalid')
    }

    // Reject invalid sampleId (schema validation in both directions)
    const badSample = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'realMnemonic' as 'sampleA', walletType: 'full' } },
      { requestId: 'req-bad-sample', idempotencyKey: 'idem-bad-sample' },
    )
    expect(badSample.ok).toBe(false)
    if (!badSample.ok) {
      expect(badSample.error.code).toBe('invalid')
    }

    // List wallets exposes only WalletSummary without private details
    const list = await client.listWallets({ page: { limit: 10 } })
    expect(list.ok).toBe(true)
    if (list.ok) {
      expect(list.result.items).toHaveLength(2)
      for (const summary of list.result.items) {
        expect(Object.keys(summary).sort()).toEqual(['locked', 'revision', 'walletId'])
      }
    }
  })

  it('enforces locked-response minimization, unlock rejection, and current backend permissions independent of walletType', async () => {
    const runtime = createMockRuntime({ initialUtc: '2026-12-12T12:00:00Z' })
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    // Initial full wallet snapshot
    const beforeLock = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(beforeLock.ok).toBe(true)
    if (!beforeLock.ok || beforeLock.result.kind !== 'unlocked') {
      throw new Error('expected unlocked full wallet')
    }
    const rev0 = BigInt(beforeLock.result.revision)

    // Manual lock increments revision and minimizes locked get_wallet reply
    const lockRes = await client.lockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID },
      { idempotencyKey: 'idem-lock-1' },
    )
    expect(lockRes.ok).toBe(true)
    if (!lockRes.ok) throw new Error('expected lock ok')
    expect(lockRes.result.kind).toBe('locked')
    expect(BigInt(lockRes.result.revision)).toBe(rev0 + 1n)

    const lockedSnapshot = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(lockedSnapshot.ok).toBe(true)
    if (!lockedSnapshot.ok) throw new Error('expected locked get_wallet ok')
    expect(lockedSnapshot.result).toEqual({
      kind: 'locked',
      walletId: SAMPLE_FULL_WALLET_ID,
      revision: (rev0 + 1n).toString(),
    })
    expect(Object.keys(lockedSnapshot.result).sort()).toEqual(['kind', 'revision', 'walletId'])

    // Rejected unlock leaves wallet locked without advancing revision
    service.setUnlockPolicy(SAMPLE_FULL_WALLET_ID, 'decline')
    const declinedUnlock = await client.unlockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID, unlockInteraction: { kind: 'sample' } },
      { idempotencyKey: 'idem-unlock-declined' },
    )
    expect(declinedUnlock.ok).toBe(false)
    if (!declinedUnlock.ok) {
      expect(declinedUnlock.error.code).toBe('declined')
    }
    const stillLocked = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(stillLocked.ok).toBe(true)
    if (stillLocked.ok) {
      expect(stillLocked.result.kind).toBe('locked')
      expect(stillLocked.result.revision).toBe((rev0 + 1n).toString())
    }

    // Backend permission change on view-only wallet (granting shield) and full wallet (revoking transfer)
    service.setWalletPermissions(SAMPLE_VIEW_ONLY_WALLET_ID, ['view', 'shield', 'sync'])
    const viewOnlyWithShield = await client.getWallet({ walletId: SAMPLE_VIEW_ONLY_WALLET_ID })
    expect(viewOnlyWithShield.ok).toBe(true)
    if (viewOnlyWithShield.ok && viewOnlyWithShield.result.kind === 'unlocked') {
      expect(viewOnlyWithShield.result.walletType).toBe('viewOnly')
      expect(viewOnlyWithShield.result.allowed).toContain('shield')
    }

    service.setUnlockPolicy(SAMPLE_FULL_WALLET_ID, 'allow')
    service.setWalletPermissions(SAMPLE_FULL_WALLET_ID, ['view', 'sync'])
    const unlocked = await client.unlockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID, unlockInteraction: { kind: 'sample' } },
      { idempotencyKey: 'idem-unlock-ok' },
    )
    expect(unlocked.ok).toBe(true)
    if (unlocked.ok && unlocked.result.kind === 'unlocked') {
      expect(unlocked.result.walletType).toBe('full')
      expect(unlocked.result.allowed).toEqual(['view', 'sync'])
      expect(unlocked.result.allowed).not.toContain('transfer')
      expect(BigInt(unlocked.result.revision)).toBeGreaterThan(rev0 + 1n)
    }
  })

  it('auto-locks wallets using the service clock and notifies refresh listeners', async () => {
    const runtime = createMockRuntime({ initialUtc: '2026-12-12T12:00:00Z' })
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    service.setWalletAutoLock(SAMPLE_FULL_WALLET_ID, 60)

    const refreshTopics: string[] = []
    const unsub = client.onRefresh(notice => {
      refreshTopics.push(notice.topic)
    })

    // Still unlocked after 59 seconds
    runtime.advanceSeconds(59)
    const beforeExpiry = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(beforeExpiry.ok).toBe(true)
    if (beforeExpiry.ok) {
      expect(beforeExpiry.result.kind).toBe('unlocked')
    }
    expect(refreshTopics).toEqual([])

    // Advancing 1 more second reaches 60s -> auto-locks via service clock
    runtime.advanceSeconds(1)
    expect(refreshTopics).toContain('wallet')

    const afterExpiry = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(afterExpiry.ok).toBe(true)
    if (afterExpiry.ok) {
      expect(afterExpiry.result.kind).toBe('locked')
      expect(Object.keys(afterExpiry.result).sort()).toEqual(['kind', 'revision', 'walletId'])
    }

    // Subsequent unlock resets the service-clock activity timestamp
    const reUnlocked = await client.unlockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID, unlockInteraction: { kind: 'sample' } },
      { idempotencyKey: 'idem-reunlock' },
    )
    expect(reUnlocked.ok).toBe(true)
    if (reUnlocked.ok) {
      expect(reUnlocked.result.kind).toBe('unlocked')
    }

    runtime.advanceSeconds(30)
    const after30 = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(after30.ok).toBe(true)
    if (after30.ok) {
      expect(after30.result.kind).toBe('unlocked')
    }

    unsub()
  })

  it('replays identical create/import/lock/unlock writes with current requestId and rejects changed payloads', async () => {
    const service = createMockService({ seed: { wallets: [] } })
    const client = createMockClient(service)

    const create1 = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' } },
      { requestId: 'req-c1', idempotencyKey: 'idem-create-replay' },
    )
    const create2 = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' } },
      { requestId: 'req-c2', idempotencyKey: 'idem-create-replay' },
    )
    expect(create1.ok).toBe(true)
    expect(create2.ok).toBe(true)
    if (create1.ok && create2.ok) {
      expect(create1.requestId).toBe('req-c1')
      expect(create2.requestId).toBe('req-c2')
      expect(create2.result).toEqual(create1.result)
    }

    // Only one wallet was created
    const wallets = await client.listWallets({ page: { limit: 10 } })
    expect(wallets.ok).toBe(true)
    if (wallets.ok) {
      expect(wallets.result.items).toHaveLength(1)
    }

    // Changed setup on same idempotencyKey yields conflict
    const createConflict = await client.createWallet(
      { setup: { kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' } },
      { requestId: 'req-c3', idempotencyKey: 'idem-create-replay' },
    )
    expect(createConflict.ok).toBe(false)
    if (!createConflict.ok) {
      expect(createConflict.error.code).toBe('conflict')
    }

    // Lock replay returns same logical locked snapshot with current delivery ID
    const lock1 = await client.lockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID },
      { requestId: 'req-l1', idempotencyKey: 'idem-lock-replay' },
    )
    const lock2 = await client.lockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID },
      { requestId: 'req-l2', idempotencyKey: 'idem-lock-replay' },
    )
    expect(lock1.ok).toBe(true)
    expect(lock2.ok).toBe(true)
    if (lock1.ok && lock2.ok) {
      expect(lock2.requestId).toBe('req-l2')
      expect(lock2.result).toEqual(lock1.result)
    }
  })

  it('masks immediately on switch/lock and rejects stale in-flight get_wallet replies in wallet-scope controller', async () => {
    const runtime = createMockRuntime({ initialUtc: '2026-12-12T12:00:00Z' })
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const writeCoordinator = createWriteCoordinator(client)
    const lifecycle = createObservationLifecycle()
    const cleanup = createSensitiveCleanupRegistry()

    let clearedReasons: string[] = []
    cleanup.register(reason => {
      clearedReasons.push(reason)
    })

    const controller = createWalletScopeController({
      client,
      writeCoordinator,
      lifecycle,
      cleanup,
      initialChainId: '1001',
    })

    // Delay the read for wallet A
    runtime.scheduleFault({ command: 'get_wallet', kind: 'delay', releaseOnManual: true })
    const selectAPromise = controller.selectWallet(SAMPLE_FULL_WALLET_ID)

    // Immediately masked while in flight
    expect(controller.getState().session.masked).toBe(true)
    expect(controller.getState().session.selectedWallet).toBe(SAMPLE_FULL_WALLET_ID)

    // Switch to wallet B before wallet A's read finishes
    await controller.selectWallet(SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(controller.getState().session.selectedWallet).toBe(SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(controller.getState().session.wallet?.walletId).toBe(SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(controller.getState().session.masked).toBe(false)

    // Now release the stale in-flight read for wallet A -> must be ignored!
    runtime.releaseNextDelayed()
    await selectAPromise

    expect(controller.getState().session.selectedWallet).toBe(SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(controller.getState().session.wallet?.walletId).toBe(SAMPLE_VIEW_ONLY_WALLET_ID)
    expect(clearedReasons).toContain('switch')

    // Ambiguous lock reply leaves UI masked and requires fresh read
    clearedReasons = []
    runtime.scheduleFault({ command: 'lock_wallet', kind: 'drop', afterAccept: true })
    await controller.lockActiveWallet()

    expect(controller.getState().session.masked).toBe(true)
    expect(controller.getState().session.wallet).toBeNull()
    expect(controller.getState().lockAmbiguous).toBe(true)
    expect(clearedReasons).toContain('lock')

    // Reconcile lock state reads fresh authoritative locked snapshot
    await controller.reconcileLockState()
    expect(controller.getState().lockAmbiguous).toBe(false)
    expect(controller.getState().session.lockState).toBe('locked')
    expect(controller.getState().session.wallet?.kind).toBe('locked')
  })

  it('clears the last onboarding result on lock and disconnect (T146)', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const controller = createWalletScopeController({
      client,
      writeCoordinator: createWriteCoordinator(client),
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })

    const onboarded = await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })
    expect(onboarded?.status).toBe('completed')
    expect(controller.getState().lastOnboarded).not.toBeNull()
    await controller.lockActiveWallet()
    expect(controller.getState().lastOnboarded).toBeNull()

    await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' })
    expect(controller.getState().lastOnboarded).not.toBeNull()
    controller.handleDisconnect()
    expect(controller.getState().lastOnboarded).toBeNull()
  })

  it('defers markReconciled in reconcileLockState until refreshWallets and reloadSelectedWallet confirm lock state (T122)', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const writeCoordinator = createWriteCoordinator(client)
    const lifecycle = createObservationLifecycle()
    const cleanup = createSensitiveCleanupRegistry()

    const controller = createWalletScopeController({
      client,
      writeCoordinator,
      lifecycle,
      cleanup,
      initialChainId: '1001',
    })

    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)
    expect(controller.getState().session.lockState).toBe('unlocked')

    // Trigger an ambiguous lock reply so lock_wallet remains unresolved in the coordinator
    runtime.scheduleFault({ command: 'lock_wallet', kind: 'drop', afterAccept: true })
    await controller.lockActiveWallet()

    expect(controller.getState().lockAmbiguous).toBe(true)
    expect(
      writeCoordinator.listTrackedWrites().some(item => item.command === 'lock_wallet'),
    ).toBe(true)

    // 1. If list_wallets fails during reconciliation, lock_wallet MUST stay unresolved
    runtime.scheduleFault({ command: 'list_wallets', kind: 'drop' })
    await controller.reconcileLockState()
    expect(
      writeCoordinator.listTrackedWrites().some(item => item.command === 'lock_wallet'),
    ).toBe(true)
    expect(controller.getState().lockAmbiguous).toBe(true)

    // 2. If list_wallets succeeds but get_wallet fails, lock_wallet MUST still stay unresolved
    runtime.scheduleFault({ command: 'get_wallet', kind: 'drop' })
    await controller.reconcileLockState()
    expect(
      writeCoordinator.listTrackedWrites().some(item => item.command === 'lock_wallet'),
    ).toBe(true)
    expect(controller.getState().lockAmbiguous).toBe(true)

    // 3. Once both list_wallets and get_wallet confirm authoritative locked state, lock_wallet is marked reconciled
    await controller.reconcileLockState()
    expect(
      writeCoordinator.listTrackedWrites().some(item => item.command === 'lock_wallet'),
    ).toBe(false)
    expect(controller.getState().lockAmbiguous).toBe(false)
    expect(controller.getState().session.lockState).toBe('locked')
  })

  it('bounds equal-revision conflict refetch recursion in reloadSelectedWallet (T123)', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const baseClient = createMockClient(service)
    let getWalletCalls = 0

    // Wrap client so get_wallet returns distinct conflicting payloads at the same numeric revision on every call
    const conflictClient: typeof baseClient = {
      ...baseClient,
      async getWallet(args, options) {
        getWalletCalls += 1
        if (getWalletCalls > 15) {
          return {
            ok: false,
            command: 'get_wallet',
            requestId: 'req-cap',
            error: { code: 'unavailable', message: 'refresh', retry: 'readAgain' },
          }
        }
        const res = await baseClient.getWallet(args, options)
        if (!res.ok || res.result.kind !== 'unlocked') {
          return res
        }
        return {
          ...res,
          result: {
            ...res.result,
            revision: '5',
            accountId: `sample-acct-conflict-${getWalletCalls}`,
          },
        }
      },
    }

    const writeCoordinator = createWriteCoordinator(conflictClient)
    const lifecycle = createObservationLifecycle()
    const cleanup = createSensitiveCleanupRegistry()

    const controller = createWalletScopeController({
      client: conflictClient,
      writeCoordinator,
      lifecycle,
      cleanup,
      initialChainId: '1001',
    })

    // First select loads revision '5' with ['view', 'shield']
    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)
    expect(controller.getState().session.wallet?.revision).toBe('5')

    const callsBeforeReload = getWalletCalls
    // Reload returns conflicting payload at same revision '5' repeatedly — must terminate cleanly with bounded retries
    const result = await controller.reloadSelectedWallet()
    const callsDuringReload = getWalletCalls - callsBeforeReload

    expect(result).toBe(false)
    expect(callsDuringReload).toBeGreaterThan(1)
    expect(callsDuringReload).toBeLessThanOrEqual(4)
    expect(controller.getState().walletLoading).toBe(false)
    expect(controller.getState().walletError?.code).toBe('conflict')
  })
})


describe('Wallet-scope unresolved write reconciliation (T149)', () => {
  it('reconciles accepted create/import replies through onboarding pending requests and wallet reads', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const writeCoordinator = createWriteCoordinator(client)
    const controller = createWalletScopeController({
      client,
      writeCoordinator,
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })

    runtime.scheduleFault({ command: 'create_wallet', kind: 'drop', afterAccept: true })
    const created = await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })
    expect(created?.status).toBe('completed')
    expect(writeCoordinator.listTrackedWrites().some(write => write.command === 'create_wallet')).toBe(false)

    runtime.scheduleFault({ command: 'import_wallet', kind: 'drop', afterAccept: true })
    const imported = await controller.importSampleWallet({ kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' })
    expect(imported?.status).toBe('completed')
    expect(writeCoordinator.listTrackedWrites().some(write => write.command === 'import_wallet')).toBe(false)
  })

  it('reconciles account selection and disconnect only after wallet and account reads agree', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const writeCoordinator = createWriteCoordinator(client)
    const controller = createWalletScopeController({
      client,
      writeCoordinator,
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })
    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)

    runtime.scheduleFault({ command: 'select_public_account', kind: 'drop', afterAccept: true })
    expect(await controller.selectPublicAccount({ kind: 'sample', accountId: 'sample-acct-a' })).toBe(true)
    expect(controller.getState().account?.kind).toBe('linked')
    expect(writeCoordinator.listTrackedWrites().some(write => write.command === 'select_public_account')).toBe(false)

    runtime.scheduleFault({ command: 'select_public_account', kind: 'drop', afterAccept: true })
    expect(await controller.selectPublicAccount({ kind: 'disconnect' })).toBe(true)
    expect(controller.getState().account).toEqual({ kind: 'absent' })
    expect(writeCoordinator.listTrackedWrites().some(write => write.command === 'select_public_account')).toBe(false)
  })
})

describe('Locked wallet state cleanup (T158)', () => {
  it('clears onboarding, account, pending-request state and observations when reload discovers a lock', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const lifecycle = createObservationLifecycle()
    const controller = createWalletScopeController({
      client,
      writeCoordinator: createWriteCoordinator(client),
      lifecycle,
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })

    expect(await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })).toMatchObject({ status: 'completed' })
    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)
    runtime.scheduleFault({ command: 'list_pending_requests', kind: 'drop' })
    await controller.refreshPendingRequests()
    expect(controller.getState().pendingRequestsStatus).toBe('unavailable')
    expect(controller.getState().pendingRequestsError).not.toBeNull()

    await controller.createWallet({
      kind: 'sample',
      sampleId: 'invalid-sample' as 'sampleA',
      walletType: 'full',
    })
    expect(controller.getState().onboardingError).not.toBeNull()

    let detachCount = 0
    lifecycle.register(() => { detachCount += 1 })
    const locked = await client.lockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID },
      { idempotencyKey: 'idem-t158-reload-lock' },
    )
    expect(locked.ok).toBe(true)
    await controller.reloadSelectedWallet()

    const state = controller.getState()
    expect(state.session.wallet?.kind).toBe('locked')
    expect(state.lastOnboarded).toBeNull()
    expect(state.account).toBeNull()
    expect(state.accountError).toBeNull()
    expect(state.pendingRequests).toEqual([])
    expect(state.pendingRequestsStatus).toBe('idle')
    expect(state.pendingRequestsError).toBeNull()
    expect(state.onboardingError).toBeNull()
    expect(detachCount).toBe(1)
  })

  it('clears all locked-wallet state and observations when resume discovers a lock', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const lifecycle = createObservationLifecycle()
    const controller = createWalletScopeController({
      client,
      writeCoordinator: createWriteCoordinator(client),
      lifecycle,
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })

    expect(await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })).toMatchObject({ status: 'completed' })
    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)
    let detachCount = 0
    lifecycle.register(() => { detachCount += 1 })
    const locked = await client.lockWallet(
      { walletId: SAMPLE_FULL_WALLET_ID },
      { idempotencyKey: 'idem-t158-resume-lock' },
    )
    expect(locked.ok).toBe(true)
    const lockedSnapshot = await client.getWallet({ walletId: SAMPLE_FULL_WALLET_ID })
    expect(lockedSnapshot.ok && lockedSnapshot.result.kind).toBe('locked')

    expect(await controller.handleResume(async () => true)).toBe('blockedLockOrScope')
    const state = controller.getState()
    expect(state.session.wallet?.kind).toBe('locked')
    expect(state.lastOnboarded).toBeNull()
    expect(state.account).toBeNull()
    expect(state.accountError).toBeNull()
    expect(state.pendingRequests).toEqual([])
    expect(state.pendingRequestsStatus).toBe('idle')
    expect(state.pendingRequestsError).toBeNull()
    expect(state.onboardingError).toBeNull()
    expect(detachCount).toBe(1)
  })
})

describe('Unresolved onboarding and account-selection reconciliation (T159)', () => {
  it('releases local onboarding holds after dropped-before-accept replies and permits an explicit retry', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)
    const controller = createWalletScopeController({
      client,
      writeCoordinator: coordinator,
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })

    runtime.scheduleFault({ command: 'create_wallet', kind: 'drop' })
    expect(await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })).toBeNull()
    expect(coordinator.listTrackedWrites().some(write => write.command === 'create_wallet')).toBe(false)
    expect(controller.getState().onboardingError).not.toBeNull()
    expect(await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })).toMatchObject({ status: 'completed' })

    runtime.scheduleFault({ command: 'import_wallet', kind: 'drop' })
    expect(await controller.importSampleWallet({ kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' })).toBeNull()
    expect(coordinator.listTrackedWrites().some(write => write.command === 'import_wallet')).toBe(false)
    expect(controller.getState().onboardingError).not.toBeNull()
    expect(await controller.importSampleWallet({ kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' })).toMatchObject({ status: 'completed' })
  })

  it('does not verify an unchanged prior account after a dropped account change and releases the local hold', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const coordinator = createWriteCoordinator(client)
    const controller = createWalletScopeController({
      client,
      writeCoordinator: coordinator,
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })
    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)
    expect(await controller.selectPublicAccount({ kind: 'sample', accountId: 'sample-acct-a' })).toBe(true)
    expect(controller.getState().account).toMatchObject({ kind: 'linked', accountId: 'sample-acct-a' })
    service.setCapabilities({
      ...service.getCapabilitiesSnapshot(),
      interactions: 'protected',
      publicSigning: 'protected',
    })

    runtime.scheduleFault({ command: 'select_public_account', kind: 'drop' })
    expect(await controller.selectPublicAccount({ kind: 'protected', purpose: 'selectAccount' })).toBe(false)
    expect(controller.getState().account).toMatchObject({ kind: 'linked', accountId: 'sample-acct-a' })
    expect(coordinator.listTrackedWrites().some(write => write.command === 'select_public_account')).toBe(false)

    expect(await controller.selectPublicAccount({ kind: 'protected', purpose: 'selectAccount' })).toBe(true)
    expect(controller.getState().account).toMatchObject({ kind: 'linked', accountId: 'sample-acct-a-selected' })
  })

  it('surfaces suppressed onboarding feedback while the original write is in flight', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const controller = createWalletScopeController({
      client,
      writeCoordinator: createWriteCoordinator(client),
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })

    runtime.scheduleFault({ command: 'create_wallet', kind: 'delay', releaseOnManual: true })
    const original = controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleA', walletType: 'full' })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(await controller.createSampleWallet({ kind: 'sample', sampleId: 'sampleB', walletType: 'viewOnly' })).toBeNull()
    expect(controller.getState().onboardingError).not.toBeNull()

    runtime.releaseNextDelayed()
    expect(await original).toBeNull()
    await controller.refreshWallets()
    expect(controller.getState().wallets.length).toBeGreaterThan(0)
  })

  it('completes mock account disconnection before delivering the wallet refresh notice', async () => {
    const service = createMockService()
    const client = createMockClient(service)
    const controller = createWalletScopeController({
      client,
      writeCoordinator: createWriteCoordinator(client),
      lifecycle: createObservationLifecycle(),
      cleanup: createSensitiveCleanupRegistry(),
      initialChainId: '1001',
    })
    await controller.selectWallet(SAMPLE_FULL_WALLET_ID)

    let refresh = Promise.resolve()
    const detach = client.onRefresh(notice => {
      if (notice.topic === 'wallet') refresh = controller.handleWalletRefreshNotice()
    })
    expect(await controller.selectPublicAccount({ kind: 'disconnect' })).toBe(true)
    await new Promise(resolve => setTimeout(resolve, 0))
    await refresh
    detach()

    expect(controller.getState().session.lockState).toBe('unlocked')
    expect(controller.getState().account).toEqual({ kind: 'absent' })
  })
})
