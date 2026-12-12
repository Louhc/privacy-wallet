import { describe, expect, it } from 'vitest'
import type {
  BackendClient,
  Command,
  Progress,
  Refresh,
  Request,
} from '../../src/backend/client'
import { createMockClient, createMockService } from '../../src/backend/mock/service'
import { createMockRuntime } from '../../src/backend/mock/runtime'
import { createNativeClient, type NativeTransport } from '../../src/backend/native/client'

interface AdapterHarness {
  name: 'mock' | 'native'
  client: BackendClient
  emitProgress: (raw: unknown) => void
  emitRefresh: (raw: unknown) => void
  setNextRawReply: (reply: unknown) => void
  setNextTransportThrow: (err: Error) => void
}

function createNativeHarness(
  handler: (command: Command, request: Request) => Promise<unknown>,
): AdapterHarness {
  let overrideReply: { active: boolean; value: unknown } = { active: false, value: undefined }
  let overrideThrow: Error | null = null
  const progressCallbacks = new Set<(raw: unknown) => void>()
  const refreshCallbacks = new Set<(raw: unknown) => void>()

  const transport: NativeTransport = {
    isAvailable: () => true,
    async invoke(command, payload) {
      if (overrideThrow) {
        const err = overrideThrow
        overrideThrow = null
        throw err
      }
      if (overrideReply.active) {
        const value = overrideReply.value
        overrideReply = { active: false, value: undefined }
        return value
      }
      return handler(command, payload.request)
    },
    createProgressChannel(onMessage) {
      progressCallbacks.add(onMessage)
      return {
        handle: { channel: 'test-native-channel' },
        dispose() {
          progressCallbacks.delete(onMessage)
        },
      }
    },
    async listenRefresh(onMessage) {
      refreshCallbacks.add(onMessage)
      return () => {
        refreshCallbacks.delete(onMessage)
      }
    },
  }

  return {
    name: 'native',
    client: createNativeClient({ transport }),
    emitProgress(raw) {
      for (const cb of [...progressCallbacks]) cb(raw)
    },
    emitRefresh(raw) {
      for (const cb of [...refreshCallbacks]) cb(raw)
    },
    setNextRawReply(reply) {
      overrideReply = { active: true, value: reply }
    },
    setNextTransportThrow(err) {
      overrideThrow = err
    },
  }
}

function createMockHarness(): AdapterHarness {
  const runtime = createMockRuntime()
  const service = createMockService({ runtime })
  const client = createMockClient(service)
  const activeChannels = new Set<string>()

  const originalRegister = runtime.registerChannel.bind(runtime)
  runtime.registerChannel = (channelId, observer) => {
    activeChannels.add(channelId)
    const dispose = originalRegister(channelId, observer)
    return () => {
      activeChannels.delete(channelId)
      dispose()
    }
  }

  return {
    name: 'mock',
    client,
    emitProgress(raw) {
      for (const id of [...activeChannels]) {
        runtime.emitRawChannelFrame(id, raw)
      }
    },
    emitRefresh(raw) {
      runtime.emitRawRefresh(raw)
    },
    setNextRawReply(reply) {
      runtime.scheduleFault({ kind: 'malformed', payload: reply })
    },
    setNextTransportThrow() {
      runtime.scheduleFault({ kind: 'drop' })
    },
  }
}

function makeBothHarnesses(): AdapterHarness[] {
  const referenceService = createMockService()
  return [
    createMockHarness(),
    createNativeHarness((_command, request) => referenceService.handleRawRequest(request)),
  ]
}

describe('Mock and Native adapter conformance', () => {
  it('returns identical validated results across both adapters for shared discovery fixtures', async () => {
    const [mockHarness, nativeHarness] = makeBothHarnesses()

    const mockHealth = await mockHarness!.client.getAppHealth({ requestId: 'req-h1' })
    const nativeHealth = await nativeHarness!.client.getAppHealth({ requestId: 'req-h1' })
    expect(mockHealth).toEqual(nativeHealth)
    expect(mockHealth).toEqual({
      ok: true,
      command: 'get_app_health',
      requestId: 'req-h1',
      result: { status: 'ready' },
    })

    const mockCaps = await mockHarness!.client.getCapabilities({ requestId: 'req-c1' })
    const nativeCaps = await nativeHarness!.client.getCapabilities({ requestId: 'req-c1' })
    expect(mockCaps).toEqual(nativeCaps)
    expect(mockCaps.ok).toBe(true)
    if (mockCaps.ok) {
      expect(mockCaps.result.contractVersion).toBe('0.2.0')
    }

    const mockNets = await mockHarness!.client.listNetworks({ page: { limit: 10 } }, { requestId: 'req-n1' })
    const nativeNets = await nativeHarness!.client.listNetworks({ page: { limit: 10 } }, { requestId: 'req-n1' })
    expect(mockNets).toEqual(nativeNets)
  })

  it('rejects invalid outgoing requests before accepting them in both adapters', async () => {
    for (const harness of makeBothHarnesses()) {
      const badPage = await harness.client.listNetworks(
        { page: { limit: 51 } },
        { requestId: 'req-bad-limit' },
      )
      expect(badPage.ok, `${harness.name} must reject limit > 50`).toBe(false)
      if (!badPage.ok) {
        expect(badPage.error.code).toBe('invalid')
      }

      const nullCursor = await harness.client.listNetworks(
        { page: { cursor: null as unknown as string, limit: 10 } },
        { requestId: 'req-null-cursor' },
      )
      expect(nullCursor.ok, `${harness.name} must reject null optional cursor`).toBe(false)
      if (!nullCursor.ok) {
        expect(nullCursor.error.code).toBe('invalid')
      }

      const missingKey = await harness.client.lockWallet(
        { walletId: 'sample-wallet-a' },
        { requestId: 'req-no-key', idempotencyKey: '' },
      )
      expect(missingKey.ok, `${harness.name} must reject blank idempotencyKey`).toBe(false)
      if (!missingKey.ok) {
        expect(missingKey.error.code).toBe('invalid')
      }
    }
  })

  it('enforces command, requestId, version, and result correlation and maps malformed replies safely', async () => {
    for (const harness of makeBothHarnesses()) {
      // Wrong version -> incompatible
      harness.setNextRawReply({
        kind: 'success',
        version: '0.1.0',
        command: 'get_app_health',
        requestId: 'req-v1',
        result: { status: 'ready' },
      })
      const wrongVersion = await harness.client.getAppHealth({ requestId: 'req-v1' })
      expect(wrongVersion.ok).toBe(false)
      if (!wrongVersion.ok) {
        expect(wrongVersion.error.code).toBe('incompatible')
      }

      // Mismatched requestId on read
      harness.setNextRawReply({
        kind: 'success',
        version: '0.2.0',
        command: 'get_app_health',
        requestId: 'req-different',
        result: { status: 'ready' },
      })
      const wrongId = await harness.client.getAppHealth({ requestId: 'req-expected' })
      expect(wrongId.ok).toBe(false)
      if (!wrongId.ok) {
        expect(wrongId.error.code).toBe('invalid')
      }

      // Mismatched command on read
      harness.setNextRawReply({
        kind: 'success',
        version: '0.2.0',
        command: 'get_capabilities',
        requestId: 'req-cmd',
        result: {
          contractVersion: '0.2.0',
          networks: [],
          actions: [],
          methods: [],
          signing: 'unavailable',
          userPreparation: false,
          createSample: false,
          importSample: false,
        },
      })
      const wrongCommand = await harness.client.getAppHealth({ requestId: 'req-cmd' })
      expect(wrongCommand.ok).toBe(false)
      if (!wrongCommand.ok) {
        expect(wrongCommand.error.code).toBe('invalid')
      }

      // Filter/result mismatch for list_operations (creationKey must not accept page)
      harness.setNextRawReply({
        kind: 'success',
        version: '0.2.0',
        command: 'list_operations',
        requestId: 'req-lookup-mismatch',
        result: { kind: 'page', page: { items: [] } },
      })
      const badLookup = await harness.client.listOperations(
        {
          scope: { walletId: 'sample-wallet-a', chainId: '1001' },
          filters: { kind: 'creationKey', key: 'k-1' },
          page: { limit: 1 },
        },
        { requestId: 'req-lookup-mismatch' },
      )
      expect(badLookup.ok).toBe(false)
      if (!badLookup.ok) {
        expect(badLookup.error.code).toBe('invalid')
      }

      // Malformed reply on write must map to unknownOutcome + reconcile
      harness.setNextRawReply({
        kind: 'success',
        version: '0.2.0',
        command: 'lock_wallet',
        requestId: 'req-write-malformed',
        result: { kind: 'locked', walletId: 'sample-wallet-a', revision: '00', extra: 'SECRET_SENTINEL_123' },
      })
      const badWrite = await harness.client.lockWallet(
        { walletId: 'sample-wallet-a' },
        { requestId: 'req-write-malformed', idempotencyKey: 'idem-malformed' },
      )
      expect(badWrite.ok).toBe(false)
      if (!badWrite.ok) {
        expect(badWrite.error).toEqual({
          code: 'unknownOutcome',
          message: 'refresh',
          retry: 'reconcile',
        })
        expect(JSON.stringify(badWrite)).not.toContain('SECRET_SENTINEL_123')
      }
    }
  })

  it('excludes raw transport error messages and sentinels from safe errors', async () => {
    const sentinel = 'PRIVATE_SENTINEL_XYZ_987'
    for (const harness of makeBothHarnesses()) {
      harness.setNextTransportThrow(new Error(`transport crashed with ${sentinel}`))
      const readRes = await harness.client.getAppHealth({ requestId: 'req-err-read' })
      expect(readRes.ok).toBe(false)
      expect(JSON.stringify(readRes)).not.toContain(sentinel)
      if (!readRes.ok) {
        expect(readRes.error.code).toBe('unavailable')
      }

      harness.setNextTransportThrow(new Error(`write dropped with ${sentinel}`))
      const writeRes = await harness.client.lockWallet(
        { walletId: 'sample-wallet-a' },
        { requestId: 'req-err-write', idempotencyKey: 'idem-err-write' },
      )
      expect(writeRes.ok).toBe(false)
      expect(JSON.stringify(writeRes)).not.toContain(sentinel)
      if (!writeRes.ok) {
        expect(writeRes.error).toEqual({
          code: 'unknownOutcome',
          message: 'refresh',
          retry: 'reconcile',
        })
      }
    }
  })

  it('validates progress channels and refresh hints and ignores malformed frames in both adapters', async () => {
    for (const harness of makeBothHarnesses()) {
      const receivedRefresh: Refresh[] = []
      const unsub = harness.client.onRefresh(notice => {
        receivedRefresh.push(notice)
      })
      // Allow async listener registration to settle
      await Promise.resolve()

      harness.emitRefresh({ kind: 'refresh', version: '0.2.0', topic: 'wallet' })
      harness.emitRefresh({ kind: 'refresh', version: '0.1.0', topic: 'wallet' })
      harness.emitRefresh({ kind: 'refresh', version: '0.2.0', topic: 'wallet', extra: 'leaked' })
      expect(receivedRefresh).toEqual([{ kind: 'refresh', version: '0.2.0', topic: 'wallet' }])

      unsub()
      harness.emitRefresh({ kind: 'refresh', version: '0.2.0', topic: 'balances' })
      expect(receivedRefresh).toHaveLength(1)
    }

    // Exercise progress channel observation while an operation is in flight
    const runtime = createMockRuntime()
    const service = createMockService({ runtime })
    const mockClient = createMockClient(service)
    runtime.scheduleFault({ command: 'start_sync', kind: 'delay', releaseOnManual: true })

    const mockProgress: Progress[] = []
    let capturedChannelId: string | null = null
    const origRegister = runtime.registerChannel.bind(runtime)
    runtime.registerChannel = (id, cb) => {
      capturedChannelId = id
      return origRegister(id, cb)
    }

    const syncPromise = mockClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      {
        requestId: 'req-sync-prog',
        idempotencyKey: 'idem-sync-prog',
        onProgress: progress => mockProgress.push(progress),
      },
    )

    expect(capturedChannelId).not.toBeNull()
    runtime.emitProgress(capturedChannelId!, { stage: 'syncing', sequence: '1', percent: 25 })
    runtime.emitRawChannelFrame(capturedChannelId!, {
      kind: 'progress',
      version: '0.2.0',
      progress: { stage: 'syncing', sequence: '2', percent: 150 },
    })
    runtime.emitProgress(capturedChannelId!, { stage: 'syncing', sequence: '3' })
    runtime.releaseNextDelayed()
    await syncPromise

    expect(mockProgress).toEqual([
      { stage: 'syncing', sequence: '1', percent: 25 },
      { stage: 'syncing', sequence: '3' },
    ])
  })

  it('fails visibly without mock fallback when native runtime is absent and disposes late listeners', async () => {
    let resolveUnlisten!: () => void
    let unlistenCalled = false
    const lateListenerReady = new Promise<() => void>(resolve => {
      resolveUnlisten = () =>
        resolve(() => {
          unlistenCalled = true
        })
    })

    const missingTransport: NativeTransport = {
      isAvailable: () => false,
      invoke: async () => {
        throw new Error('should not invoke when runtime is unavailable')
      },
      createProgressChannel: () => ({ handle: null, dispose() {} }),
      listenRefresh: () => {
        throw new Error('should not subscribe when runtime is unavailable')
      },
    }

    const unavailableClient = createNativeClient({ transport: missingTransport })
    const health = await unavailableClient.getAppHealth({ requestId: 'req-missing' })
    expect(health).toEqual({
      ok: false,
      command: 'get_app_health',
      requestId: 'req-missing',
      error: {
        code: 'unavailable',
        message: 'unavailable',
        retry: 'never',
      },
    })
    // Safe no-op unsubscribe when runtime is unavailable
    const noopUnsub = unavailableClient.onRefresh(() => {})
    noopUnsub()

    // Test disposal before async listenRefresh resolves when runtime is available
    const availableTransport: NativeTransport = {
      isAvailable: () => true,
      invoke: async () => ({
        kind: 'success',
        version: '0.2.0',
        command: 'get_app_health',
        requestId: 'r1',
        result: { status: 'ready' },
      }),
      createProgressChannel: () => ({ handle: null, dispose() {} }),
      listenRefresh: () => lateListenerReady,
    }
    const nativeClient = createNativeClient({ transport: availableTransport })
    const received: Refresh[] = []
    const dispose = nativeClient.onRefresh(notice => received.push(notice))
    dispose()
    resolveUnlisten()
    await lateListenerReady
    await Promise.resolve()
    expect(unlistenCalled).toBe(true)
    expect(received).toHaveLength(0)
  })

  it('enforces native { request } payload shape, mock pagination, scope/lock/permission checks, clock, and reset', async () => {
    // 1. Native transport receives exact { request } without onProgress when unobserved, and with onProgress when observed
    const seenPayloads: Array<{ command: Command; keys: string[] }> = []
    const nativeTransport: NativeTransport = {
      isAvailable: () => true,
      async invoke(command, payload) {
        seenPayloads.push({ command, keys: Object.keys(payload).sort() })
        if (command === 'get_app_health') {
          return {
            kind: 'success',
            version: '0.2.0',
            command: 'get_app_health',
            requestId: payload.request.requestId,
            result: { status: 'ready' },
          }
        }
        return {
          kind: 'success',
          version: '0.2.0',
          command: 'start_sync',
          requestId: payload.request.requestId,
          result: {
            scope: { walletId: 'sample-wallet-a', chainId: '1001' },
            origin: '0',
            current: '0',
            target: '10',
            stage: 'syncing',
            updatedAt: '2026-12-12T12:00:00Z',
            canRetry: false,
            revision: '1',
          },
        }
      },
      createProgressChannel: () => ({ handle: { id: 1 }, dispose() {} }),
      listenRefresh: async () => () => {},
    }
    const nativeClient = createNativeClient({ transport: nativeTransport })
    await nativeClient.getAppHealth({ requestId: 'r-shape-1' })
    await nativeClient.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { requestId: 'r-shape-2', idempotencyKey: 'k-shape-2', onProgress: () => {} },
    )
    expect(seenPayloads).toEqual([
      { command: 'get_app_health', keys: ['request'] },
      { command: 'start_sync', keys: ['onProgress', 'request'] },
    ])

    // 2. Mock bounded opaque pagination, caller/lock/permission checks, clock-driven delay, and reset
    const runtime = createMockRuntime({ initialUtc: '2026-12-12T12:00:00Z' })
    const service = createMockService({
      runtime,
      seed: {
        networks: [
          {
            network: { chainId: '1001', label: 'Sample Net 1' },
            status: { chainId: '1001', available: true, proofResources: [] },
            assets: [
              { chainId: '1001', assetId: 'a1', symbol: 'A1', decimals: '6' },
              { chainId: '1001', assetId: 'a2', symbol: 'A2', decimals: '18' },
              { chainId: '1001', assetId: 'a3', symbol: 'A3', decimals: '6' },
            ],
          },
        ],
      },
    })
    const client = createMockClient(service)
    const otherCallerClient = createMockClient(service, { callerId: 'other-caller' })

    const page1 = await client.listAssets({ chainId: '1001', page: { limit: 2 } })
    expect(page1.ok).toBe(true)
    if (!page1.ok) throw new Error('expected page1 ok')
    expect(page1.result.items).toHaveLength(2)
    expect(page1.result.nextCursor).toBeDefined()

    // Cursor bound to caller: another caller cannot reuse it
    const stolenCursor = await otherCallerClient.listAssets({
      chainId: '1001',
      page: { limit: 2, cursor: page1.result.nextCursor! },
    })
    expect(stolenCursor.ok).toBe(false)
    if (!stolenCursor.ok) expect(stolenCursor.error.code).toBe('invalid')

    // Valid continuation page
    const page2 = await client.listAssets({
      chainId: '1001',
      page: { limit: 2, cursor: page1.result.nextCursor! },
    })
    expect(page2.ok).toBe(true)
    if (page2.ok) {
      expect(page2.result.items).toHaveLength(1)
      expect(page2.result.nextCursor).toBeUndefined()
    }

    // Lock wallet and verify locked wallet denies start_sync
    const locked = await client.lockWallet(
      { walletId: 'sample-wallet-a' },
      { idempotencyKey: 'k-lock-1' },
    )
    expect(locked.ok).toBe(true)
    const syncWhileLocked = await client.startSync(
      { scope: { walletId: 'sample-wallet-a', chainId: '1001' } },
      { idempotencyKey: 'k-sync-locked' },
    )
    expect(syncWhileLocked.ok).toBe(false)
    if (!syncWhileLocked.ok) expect(syncWhileLocked.error.code).toBe('locked')

    // Other caller cannot read wallet it does not own
    const crossCallerWallet = await otherCallerClient.getWallet({ walletId: 'sample-wallet-a' })
    expect(crossCallerWallet.ok).toBe(false)
    if (!crossCallerWallet.ok) expect(crossCallerWallet.error.code).toBe('denied')

    // Clock-driven delayed reply and reset-only lifetime
    runtime.scheduleFault({ command: 'get_app_health', kind: 'delay', delayMs: 5000 })
    let resolved = false
    const delayedRead = client.getAppHealth().then(res => {
      resolved = true
      return res
    })
    await Promise.resolve()
    expect(resolved).toBe(false)
    runtime.advanceSeconds(5)
    const delayedResult = await delayedRead
    expect(resolved).toBe(true)
    expect(delayedResult.ok).toBe(true)
    expect(runtime.nowUtc()).toBe('2026-12-12T12:00:05.000Z')

    // Reset restores initial clock, unlocked wallet seed, and clears old cursors
    service.reset()
    expect(runtime.nowUtc()).toBe('2026-12-12T12:00:00.000Z')
    const afterResetCursor = await client.listAssets({
      chainId: '1001',
      page: { limit: 2, cursor: page1.result.nextCursor! },
    })
    expect(afterResetCursor.ok).toBe(false)
    const walletAfterReset = await client.getWallet({ walletId: 'sample-wallet-a' })
    expect(walletAfterReset.ok).toBe(true)
    if (walletAfterReset.ok) expect(walletAfterReset.result.kind).toBe('unlocked')
  })
})
