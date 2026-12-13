import { describe, expect, it } from 'vitest'
import {
  DISABLED_GATES,
  createBootstrapController,
  evaluateCapabilityGates,
  runBootstrapCheck,
} from '../../src/app/bootstrap'
import {
  canAcceptPrivateReply,
  createInitialSessionState,
  getActiveScope,
  getSelectedScope,
  sessionReducer,
} from '../../src/session/reducer'
import {
  applyVersionedSnapshot,
  compareRevisions,
  createObservationLifecycle,
  createProgressChannelTracker,
  createQueryGenerationTracker,
} from '../../src/session/records'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createNativeClient } from '../../src/backend/native/client'
import type { Capabilities, Wallet } from '../../src/backend/client'

describe('Bootstrap compatibility and capability gates (T024)', () => {
  it('verifies health, exact contract version, networks, actions, methods, signing, and sample gates', async () => {
    const service = createMockService()
    const client = createMockClient(service)

    const demoState = await runBootstrapCheck(client, { allowSampleInteractions: true })
    expect(demoState.phase).toBe('ready')
    expect(demoState.gates.contractVersion).toBe('0.3.0')
    expect(demoState.gates.canUseNetwork('1001')).toBe(true)
    expect(demoState.gates.canUseNetwork('9999')).toBe(false)
    expect(demoState.gates.canPerformAction('shield')).toBe(true)
    expect(demoState.gates.canUseMethod('broadcaster')).toBe(true)
    expect(demoState.gates.canUseMethod('selfRelay')).toBe(true)
    expect(demoState.gates.canSign()).toBe(true)
    expect(demoState.gates.canPrepareArtifacts()).toBe(true)
    expect(demoState.gates.createSample).toBe(true)
    expect(demoState.gates.importSample).toBe(true)
    expect(demoState.gates.sampleInteractionsAllowed).toBe(true)

    // Native builds reject sample/simulated authority as incompatible with DISABLED_GATES (T138).
    const nativePolicyState = await runBootstrapCheck(client, { allowSampleInteractions: false })
    expect(nativePolicyState.phase).toBe('incompatible')
    expect(nativePolicyState.capabilities).toBeNull()
    expect(nativePolicyState.gates).toBe(DISABLED_GATES)
    expect(nativePolicyState.error).toEqual({
      code: 'incompatible',
      message: 'unavailable',
      retry: 'never',
    })
    expect(nativePolicyState.gates.sampleInteractionsAllowed).toBe(false)
    expect(nativePolicyState.gates.createSample).toBe(false)
    expect(nativePolicyState.gates.importSample).toBe(false)
    expect(nativePolicyState.gates.canSign()).toBe(false)
    expect(nativePolicyState.gates.signing).toBe('unavailable')
  })

  it('rejects every simulated or sample authority capability when allowSampleInteractions is false (T138)', async () => {
    const protectedBaseline: Capabilities = {
      contractVersion: '0.3.0',
      profile: 'railgun',
      networks: ['1001'],
      actions: ['view', 'receive', 'shield', 'transfer', 'unshield'],
      methods: ['broadcaster', 'selfRelay'],
      interactions: 'protected',
      publicSigning: 'protected',
      privateSpending: 'protected',
      userPreparation: false,
      shieldPreparation: false,
      createSample: false,
      importSample: false,
      createProtected: true,
      restoreProtected: true,
    }

    const service = createMockService()
    const client = createMockClient(service)

    // Clean protected desktop service succeeds.
    service.setCapabilities(protectedBaseline)
    const ready = await runBootstrapCheck(client, { allowSampleInteractions: false })
    expect(ready.phase).toBe('ready')
    expect(ready.gates.protectedInteractionsAllowed).toBe(true)
    expect(ready.gates.sampleInteractionsAllowed).toBe(false)
    expect(ready.gates.canSign()).toBe(true)
    expect(ready.gates.canSpendPrivately()).toBe(true)

    const simulatedVariants: readonly { label: string; patch: Partial<Capabilities> }[] = [
      { label: 'profile: "sample"', patch: { profile: 'sample' } },
      { label: 'interactions: "simulated"', patch: { interactions: 'simulated' } },
      { label: 'publicSigning: "simulated"', patch: { publicSigning: 'simulated' } },
      { label: 'privateSpending: "simulated"', patch: { privateSpending: 'simulated' } },
      { label: 'createSample: true', patch: { createSample: true } },
      { label: 'importSample: true', patch: { importSample: true } },
    ]

    for (const variant of simulatedVariants) {
      const candidate: Capabilities = { ...protectedBaseline, ...variant.patch }
      expect(
        evaluateCapabilityGates(candidate, { allowSampleInteractions: false }),
        `evaluateCapabilityGates should reject ${variant.label}`,
      ).toBe(DISABLED_GATES)

      service.setCapabilities(candidate)
      const checked = await runBootstrapCheck(client, { allowSampleInteractions: false })
      expect(checked.phase, `runBootstrapCheck should reject ${variant.label}`).toBe('incompatible')
      expect(checked.capabilities).toBeNull()
      expect(checked.gates).toBe(DISABLED_GATES)
      expect(checked.error).toEqual({
        code: 'incompatible',
        message: 'unavailable',
        retry: 'never',
      })
    }
  })

  it('fails visibly on unavailable, incompatible, and malformed replies without simulated fallback', async () => {
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)

    service.setHealth('unavailable')
    const unavail = await runBootstrapCheck(client, { allowSampleInteractions: false })
    expect(unavail.phase).toBe('unavailable')
    expect(unavail.gates).toBe(DISABLED_GATES)
    expect(unavail.gates.canPerformAction('view')).toBe(false)

    service.setHealth('ready')
    runtime.scheduleFault({
      command: 'get_app_health',
      kind: 'malformed',
      payload: {
        kind: 'success',
        version: '0.1.0',
        command: 'get_app_health',
        requestId: 'r1',
        result: { status: 'ready' },
      },
    })
    const incompat = await runBootstrapCheck(client, { allowSampleInteractions: false })
    expect(incompat.phase).toBe('incompatible')
    expect(incompat.gates).toBe(DISABLED_GATES)

    runtime.scheduleFault({
      command: 'get_app_health',
      kind: 'malformed',
      payload: { invalid: true },
    })
    const malformed = await runBootstrapCheck(client, { allowSampleInteractions: false })
    expect(malformed.phase).toBe('malformed')
    expect(malformed.gates).toBe(DISABLED_GATES)

    // Missing native runtime fails visibly as unavailable.
    const missingRuntimeClient = createNativeClient({
      transport: {
        isAvailable: () => false,
        invoke: async () => ({}),
        createProgressChannel: () => ({ handle: null, dispose: () => {} }),
        listenRefresh: async () => () => {},
      },
    })
    const missing = await runBootstrapCheck(missingRuntimeClient, { allowSampleInteractions: false })
    expect(missing.phase).toBe('unavailable')
    expect(missing.gates).toBe(DISABLED_GATES)
  })

  it('rejects non-matching capability contractVersion and handles overlapping reconnection checks', async () => {
    const badCaps = {
      contractVersion: '0.1.0',
      networks: ['1001'],
      actions: ['view'],
      methods: ['broadcaster'],
      signing: 'simulated',
      userPreparation: true,
      createSample: true,
      importSample: true,
    } as unknown as Capabilities
    expect(evaluateCapabilityGates(badCaps, { allowSampleInteractions: true })).toBe(DISABLED_GATES)

    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const client = createMockClient(service)
    const controller = createBootstrapController(client, { allowSampleInteractions: true })

    runtime.scheduleFault({ command: 'get_app_health', kind: 'delay', releaseOnManual: true })
    const firstCheck = controller.check()
    const secondCheck = controller.check()

    const secondResult = await secondCheck
    expect(secondResult?.phase).toBe('ready')

    runtime.releaseNextDelayed()
    const firstResult = await firstCheck
    expect(firstResult).toBeNull() // superseded by newer reconnection check
    expect(controller.getState().phase).toBe('ready')
  })
})

describe('Session reducer and monotonic invalidation (T025)', () => {
  const unlockedWalletA: Wallet = {
    kind: 'unlocked',
    walletId: 'w-a',
    walletType: 'full',
    allowed: ['view', 'transfer'],
    addresses: [{ kind: 'private', applicability: 'restricted', chainId: '1001', value: 'sample-priv-a' }],
    revision: '5',
  }

  it('advances generations on switch, lock, disconnect, and resume and rejects stale replies', () => {
    let state = createInitialSessionState()
    expect(state.generation).toBe(1)
    expect(state.masked).toBe(true)
    expect(getSelectedScope(state)).toBeNull()

    state = sessionReducer(state, { type: 'SET_SCOPE', scope: { walletId: 'w-a', chainId: '1001' } })
    const genA1 = state.generation
    expect(genA1).toBe(2)
    expect(getSelectedScope(state)).toEqual({ walletId: 'w-a', chainId: '1001' })
    expect(getActiveScope(state)).toBeNull() // still masked until unlocked snapshot arrives

    state = sessionReducer(state, {
      type: 'WALLET_SNAPSHOT_RECEIVED',
      generation: genA1,
      wallet: unlockedWalletA,
    })
    expect(state.masked).toBe(false)
    expect(state.lockState).toBe('unlocked')
    expect(getActiveScope(state)).toEqual({ walletId: 'w-a', chainId: '1001' })
    expect(canAcceptPrivateReply(state, genA1, { walletId: 'w-a', chainId: '1001' })).toBe(true)
    expect(canAcceptPrivateReply(state, genA1, { walletId: 'w-b', chainId: '1001' })).toBe(false)

    // Switch to w-b and back to w-a: old genA1 reply must STILL be rejected!
    state = sessionReducer(state, { type: 'SELECT_WALLET', walletId: 'w-b' })
    expect(state.masked).toBe(true)
    expect(state.wallet).toBeNull()
    expect(state.generation).toBe(genA1 + 1)

    state = sessionReducer(state, { type: 'SELECT_WALLET', walletId: 'w-a' })
    const genA2 = state.generation
    expect(genA2).toBe(genA1 + 2)
    expect(canAcceptPrivateReply(state, genA1, { walletId: 'w-a', chainId: '1001' })).toBe(false)

    // Stale generation snapshot is ignored.
    const ignored = sessionReducer(state, {
      type: 'WALLET_SNAPSHOT_RECEIVED',
      generation: genA1,
      wallet: unlockedWalletA,
    })
    expect(ignored).toBe(state)

    // Current generation snapshot restores unlocked state.
    state = sessionReducer(state, {
      type: 'WALLET_SNAPSHOT_RECEIVED',
      generation: genA2,
      wallet: unlockedWalletA,
    })
    expect(state.masked).toBe(false)

    // Manual lock masks immediately before reply arrives.
    state = sessionReducer(state, { type: 'LOCK_REQUESTED' })
    expect(state.masked).toBe(true)
    expect(state.wallet).toBeNull()
    expect(state.lockState).toBe('locking')
    expect(state.generation).toBe(genA2 + 1)

    // Disconnect and resume also advance generation and keep state masked.
    const afterLockGen = state.generation
    state = sessionReducer(state, { type: 'DISCONNECTED' })
    expect(state.generation).toBe(afterLockGen + 1)
    expect(state.masked).toBe(true)
    expect(state.invalidationReason).toBe('disconnect')

    state = sessionReducer(state, { type: 'RESUMED' })
    expect(state.generation).toBe(afterLockGen + 2)
    expect(state.masked).toBe(true)
    expect(state.invalidationReason).toBe('resume')
  })
})

describe('Record ordering, query generations, progress ordering, and return refresh (T026)', () => {
  it('compares revisions numerically beyond Number.MAX_SAFE_INTEGER and handles duplicate/stale/conflict snapshots', () => {
    expect(compareRevisions('9', '10')).toBe(-1)
    expect(compareRevisions('9007199254740993', '9007199254740992')).toBe(1)
    expect(compareRevisions('42', '42')).toBe(0)

    const initial = applyVersionedSnapshot(null, {
      sessionGeneration: 2,
      currentGeneration: 2,
      revision: '10',
      value: { balance: '100' },
    })
    expect(initial.outcome).toBe('accepted')
    expect(initial.shouldRefetch).toBe(false)

    // Older numeric revision is rejected as stale.
    const stale = applyVersionedSnapshot(initial.record, {
      sessionGeneration: 2,
      currentGeneration: 2,
      revision: '9',
      value: { balance: '50' },
    })
    expect(stale.outcome).toBe('stale')
    expect(stale.record).toBe(initial.record)

    // Identical revision + identical value is ignored as duplicate.
    const dup = applyVersionedSnapshot(initial.record, {
      sessionGeneration: 2,
      currentGeneration: 2,
      revision: '10',
      value: { balance: '100' },
    })
    expect(dup.outcome).toBe('duplicate')
    expect(dup.shouldRefetch).toBe(false)

    // Identical revision + DIFFERENT value triggers conflict refetch.
    const conflict = applyVersionedSnapshot(initial.record, {
      sessionGeneration: 2,
      currentGeneration: 2,
      revision: '10',
      value: { balance: '999' },
    })
    expect(conflict.outcome).toBe('conflictRefetch')
    expect(conflict.shouldRefetch).toBe(true)
    expect(conflict.record?.needsRefetch).toBe(true)

    // Newer numeric revision clears needsRefetch.
    const newer = applyVersionedSnapshot(conflict.record, {
      sessionGeneration: 2,
      currentGeneration: 2,
      revision: '11',
      value: { balance: '999' },
    })
    expect(newer.outcome).toBe('accepted')
    expect(newer.record?.needsRefetch).toBe(false)

    // Older session generation is rejected.
    const oldGen = applyVersionedSnapshot(newer.record, {
      sessionGeneration: 1,
      currentGeneration: 2,
      revision: '99',
      value: { balance: '0' },
    })
    expect(oldGen.outcome).toBe('staleGeneration')
  })

  it('tracks per-query generations and orders progress strictly within the active channel', () => {
    const queries = createQueryGenerationTracker()
    const t1 = queries.begin('list_networks')
    const t2 = queries.begin('list_networks')
    expect(queries.isCurrent('list_networks', t1)).toBe(false)
    expect(queries.isCurrent('list_networks', t2)).toBe(true)
    queries.invalidate()
    expect(queries.isCurrent('list_networks', t2)).toBe(false)

    const progress = createProgressChannelTracker()
    const first = progress.accept({ stage: 'proving', sequence: '2' })
    expect(first.accepted).toBe(true)
    expect(first.display).toEqual({
      stage: 'proving',
      sequence: '2',
      hasMeasuredPercent: false,
    })

    // Duplicate or older sequence within same channel rejected.
    expect(progress.accept({ stage: 'proving', sequence: '2', percent: 50 }).accepted).toBe(false)
    expect(progress.accept({ stage: 'proving', sequence: '1', percent: 10 }).accepted).toBe(false)

    // Invalid percent rejected.
    expect(progress.accept({ stage: 'proving', sequence: '3', percent: 101 }).accepted).toBe(false)
    expect(progress.accept({ stage: 'proving', sequence: '3', percent: 12.5 }).accepted).toBe(false)

    // Higher sequence with valid integer percent accepted.
    const next = progress.accept({ stage: 'proving', sequence: '10', percent: 75 })
    expect(next.accepted).toBe(true)
    expect(next.display?.percent).toBe(75)

    // Resetting channel allows sequence numbers to restart cleanly for a new subscription.
    progress.reset()
    expect(progress.latest()).toBeNull()
    expect(progress.accept({ stage: 'queued', sequence: '0' }).accepted).toBe(true)
  })

  it('detaches observers on suspend without cancelling work and refreshes in order on return', async () => {
    const lifecycle = createObservationLifecycle()
    let detached = 0
    let lateDetached = 0

    lifecycle.register(() => {
      detached += 1
    })

    let resolveLate!: (fn: () => void) => void
    const latePromise = new Promise<() => void>(resolve => {
      resolveLate = resolve
    })
    lifecycle.registerAsync(latePromise)

    lifecycle.suspend()
    expect(detached).toBe(1)
    expect(lifecycle.isSuspended()).toBe(true)

    // Late registration finishing after suspend is disposed immediately.
    resolveLate(() => {
      lateDetached += 1
    })
    await Promise.resolve()
    expect(lateDetached).toBe(1)

    // Return checks compatibility -> lock/scope -> refresh in strict order.
    const callOrder: string[] = []
    const outcome = await lifecycle.resumeAndRefresh({
      checkCompatibility: async () => {
        callOrder.push('compatibility')
        return true
      },
      checkLockAndScope: async () => {
        callOrder.push('lockAndScope')
        return true
      },
      refreshScopedRecords: async () => {
        callOrder.push('refresh')
      },
    })
    expect(outcome).toBe('refreshed')
    expect(callOrder).toEqual(['compatibility', 'lockAndScope', 'refresh'])

    // If compatibility fails on return, scope and refresh do not run.
    const blockedOrder: string[] = []
    const blocked = await lifecycle.resumeAndRefresh({
      checkCompatibility: async () => {
        blockedOrder.push('compatibility')
        return false
      },
      checkLockAndScope: async () => {
        blockedOrder.push('lockAndScope')
        return true
      },
      refreshScopedRecords: async () => {
        blockedOrder.push('refresh')
      },
    })
    expect(blocked).toBe('blockedCompatibility')
    expect(blockedOrder).toEqual(['compatibility'])
  })
})
