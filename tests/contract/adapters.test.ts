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

function createMockHarness(service = createMockService({ runtime: createMockRuntime() })): AdapterHarness {
  const runtime = service.runtime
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

function makeBothHarnesses(
  configure?: (service: ReturnType<typeof createMockService>) => void,
): AdapterHarness[] {
  const mockService = createMockService({ runtime: createMockRuntime() })
  const referenceService = createMockService({ runtime: createMockRuntime() })
  configure?.(mockService)
  configure?.(referenceService)
  return [
    createMockHarness(mockService),
    createNativeHarness((_command, request) => referenceService.handleRawRequest(request)),
  ]
}

const SAMPLE_GAS_ASSET = {
  chainId: '1001',
  assetId: 'asset-sgas',
  symbol: 'SGAS',
  decimals: '18',
}

describe('Mock and Native adapter conformance (IPC 0.3.0)', () => {
  it('returns identical validated 0.3.0 results across both adapters including separate signer scopes and discovery metadata', async () => {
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
      const caps = mockCaps.result as unknown as Record<string, unknown>
      expect(caps['contractVersion']).toBe('0.3.0')
      expect(caps['profile']).toBe('railgun')
      expect(caps['interactions']).toBe('simulated')
      expect(caps['publicSigning']).toBe('simulated')
      expect(caps['privateSpending']).toBe('simulated')
      expect('signing' in caps).toBe(false)
    }

    const mockNets = await mockHarness!.client.listNetworks({ page: { limit: 10 } }, { requestId: 'req-n1' })
    const nativeNets = await nativeHarness!.client.listNetworks({ page: { limit: 10 } }, { requestId: 'req-n1' })
    expect(mockNets).toEqual(nativeNets)

    const mockStatus = await mockHarness!.client.getNetworkStatus({ chainId: '1001' }, { requestId: 'req-ns1' })
    const nativeStatus = await nativeHarness!.client.getNetworkStatus({ chainId: '1001' }, { requestId: 'req-ns1' })
    expect(mockStatus).toEqual(nativeStatus)
    expect(mockStatus.ok).toBe(true)
    if (mockStatus.ok && mockStatus.result.available) {
      const available = mockStatus.result as unknown as Record<string, unknown>
      expect(typeof available['deploymentId']).toBe('string')
      expect(typeof available['protocolVersion']).toBe('string')
      expect(available['gasAsset']).toBeDefined()
    }
  })

  it('rejects invalid outgoing requests, legacy untagged interactions, and secret-bearing fields before dispatch in both adapters', async () => {
    const secretSentinel = 'MNEMONIC_SENTINEL_NEVER_SEND_777'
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

      // Legacy 0.2.0 untagged unlockInteraction: 'sample' must be rejected at schema boundary
      const legacyUnlock = await harness.client.unlockWallet(
        {
          walletId: 'sample-wallet-a',
          unlockInteraction: 'sample' as unknown as never,
        },
        { requestId: 'req-legacy-unlock', idempotencyKey: 'idem-legacy-unlock' },
      )
      expect(legacyUnlock.ok, `${harness.name} must reject untagged 0.2.0 unlockInteraction`).toBe(false)
      if (!legacyUnlock.ok) {
        expect(legacyUnlock.error.code).toBe('invalid')
      }

      // Secret-bearing field on protected onboarding must be rejected before dispatch with zero leak
      const secretCreate = await harness.client.createWallet(
        {
          setup: {
            kind: 'protected',
            purpose: 'createWallet',
            walletType: 'full',
            mnemonic: secretSentinel,
          } as unknown as never,
        },
        { requestId: 'req-secret-create', idempotencyKey: 'idem-secret-create' },
      )
      expect(secretCreate.ok, `${harness.name} must reject secret-bearing setup fields`).toBe(false)
      expect(JSON.stringify(secretCreate)).not.toContain(secretSentinel)
      if (!secretCreate.ok) {
        expect(secretCreate.error.code).toBe('invalid')
      }
    }
  })

  it('supports account selection, public balances without spender, Shield preparation, eligibility, full-input holds, fee terms, scanned receipts, and pre-ID recovery across both adapters', async () => {
    const scope = { walletId: 'sample-wallet-a', chainId: '1001' }
    const harnesses = makeBothHarnesses(service => {
      const caps = service.getCapabilitiesSnapshot() as unknown as Record<string, unknown>
      caps['shieldPreparation'] = true
      service.setCapabilities(caps as unknown as never)

      // Seed scanned receipt without operationId and unresolved pre-ID creation receipt
      service.recordTransaction(
        {
          transactionId: 'tx-scanned-ext-1',
          attributionId: 'attr-ext-1',
          scope,
          role: 'receive',
          source: 'scanned',
          value: { chainId: '1001', assetId: 'asset-susd', units: '1500000' },
          state: 'confirmed',
          revision: '1',
        } as unknown as never,
        { attachToOperation: false },
      )
    })

    for (const harness of harnesses) {
      const dynClient = harness.client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
      expect(typeof dynClient['selectPublicAccount']).toBe('function')
      expect(typeof dynClient['prepareShield']).toBe('function')
      expect(typeof dynClient['listPendingRequests']).toBe('function')

      // Wallet exposes universal and restricted private addresses
      const walletRes = await harness.client.getWallet({ walletId: 'sample-wallet-a' })
      expect(walletRes.ok).toBe(true)
      if (walletRes.ok && walletRes.result.kind === 'unlocked') {
        const addresses = walletRes.result.addresses as unknown as Array<Record<string, unknown>>
        expect(addresses.some(a => a['applicability'] === 'universal' && !('chainId' in a))).toBe(true)
        expect(addresses.some(a => a['applicability'] === 'restricted' && a['chainId'] === '1001')).toBe(true)
      }

      // Public balances read WITHOUT spender returns gas and token balances without allowance
      const noSpenderPub = await harness.client.getPublicBalances({
        scope,
        accountId: 'sample-acct-a',
      } as unknown as never)
      expect(noSpenderPub.ok).toBe(true)
      if (noSpenderPub.ok) {
        const pub = noSpenderPub.result as unknown as Record<string, unknown>
        expect('spender' in pub).toBe(false)
        const tokens = pub['tokens'] as Array<Record<string, unknown>>
        expect(tokens.length).toBeGreaterThan(0)
        expect('allowance' in tokens[0]!).toBe(false)
      }

      // Account selection write (sample mode) and disconnect
      const selectedAcct = (await dynClient['selectPublicAccount']!(
        { scope, interaction: { kind: 'sample', accountId: 'sample-acct-a' } },
        { requestId: 'req-sel-1', idempotencyKey: 'idem-sel-1' },
      )) as { ok: boolean; result?: Record<string, unknown> }
      expect(selectedAcct.ok).toBe(true)
      expect(selectedAcct.result?.['kind']).toBe('linked')

      // Shield preparation write returns status without secret fields
      const prepRes = (await dynClient['prepareShield']!(
        {
          scope,
          accountId: 'sample-acct-a',
          interaction: { kind: 'sample', purpose: 'shieldPreparation' },
        },
        { requestId: 'req-prep-1', idempotencyKey: 'idem-prep-1' },
      )) as { ok: boolean; result?: Record<string, unknown> }
      expect(prepRes.ok).toBe(true)
      expect(prepRes.result?.['purpose']).toBe('shieldPreparation')
      expect(prepRes.result?.['status']).toBe('ready')
      expect('shieldPrivateKey' in (prepRes.result ?? {})).toBe(false)

      // Private balances expose eligibilityStatus, ineligible bucket, and per-reason breakdown
      const privRes = await harness.client.getPrivateBalances({ scope })
      expect(privRes.ok).toBe(true)
      if (privRes.ok) {
        const priv = privRes.result as unknown as Record<string, unknown>
        expect(typeof priv['eligibilityStatus']).toBe('string')
        const firstAsset = (priv['assets'] as Array<Record<string, unknown>>)[0]!
        expect(typeof firstAsset['ineligible']).toBe('string')
        expect(Array.isArray(firstAsset['eligibility'])).toBe(true)
      }

      // Quote exposes deploymentId, amountMode, fee payer/treatment, and per-source debits
      const quoteRes = await harness.client.estimateOperation({
        intent: {
          kind: 'shield',
          scope,
          assetId: 'asset-susd',
          units: '1000000',
          accountId: 'sample-acct-a',
          destination: { kind: 'private', applicability: 'universal', value: 'sample-priv-addr-a' },
          spender: { kind: 'public', chainId: '1001', value: 'sample-spender-1001' },
        } as unknown as never,
      })
      expect(quoteRes.ok).toBe(true)
      if (quoteRes.ok) {
        const quote = quoteRes.result as unknown as Record<string, unknown>
        expect(typeof quote['deploymentId']).toBe('string')
        expect(quote['amountMode']).toBe('fundingTotal')
        expect(Array.isArray(quote['debits'])).toBe(true)
        const fees = quote['fees'] as Array<Record<string, unknown>>
        expect(fees.every(f => typeof f['treatment'] === 'string' && typeof f['payer'] === 'object')).toBe(true)
      }

      // Transactions list includes scanned receipt without operationId
      const txList = await harness.client.listTransactions({ scope, page: { limit: 50 } })
      expect(txList.ok).toBe(true)
      if (txList.ok) {
        const scanned = (txList.result.items as unknown as Array<Record<string, unknown>>).find(
          tx => tx['transactionId'] === 'tx-scanned-ext-1',
        )
        expect(scanned).toBeDefined()
        expect('operationId' in scanned!).toBe(false)
        expect(scanned!['source']).toBe('scanned')
        expect(scanned!['role']).toBe('receive')
      }

      // Pending requests read works for authenticated wallet context
      const pendingRes = (await dynClient['listPendingRequests']!(
        { context: { kind: 'wallet', walletId: scope.walletId, chainId: scope.chainId }, page: { limit: 10 } },
        { requestId: 'req-pend-1' },
      )) as { ok: boolean; result?: { items: unknown[] } }
      expect(pendingRes.ok).toBe(true)
      expect(Array.isArray(pendingRes.result?.items)).toBe(true)
    }
  })

  it('denies cross-mode protected calls against sample services and sample calls against protected services', async () => {
    const scope = { walletId: 'sample-wallet-a', chainId: '1001' }

    // 1. Sample-mode service must deny protected interactions
    for (const harness of makeBothHarnesses()) {
      const protCreate = await harness.client.createWallet(
        {
          setup: { kind: 'protected', purpose: 'createWallet', walletType: 'full' } as unknown as never,
        },
        { requestId: 'req-cross-1', idempotencyKey: 'idem-cross-1' },
      )
      expect(protCreate.ok).toBe(false)
      if (!protCreate.ok) {
        expect(['unsupported', 'denied']).toContain(protCreate.error.code)
      }

      const protUnlock = await harness.client.unlockWallet(
        {
          walletId: scope.walletId,
          unlockInteraction: { kind: 'protected', purpose: 'unlockWallet' } as unknown as never,
        },
        { requestId: 'req-cross-2', idempotencyKey: 'idem-cross-2' },
      )
      expect(protUnlock.ok).toBe(false)
      if (!protUnlock.ok) {
        expect(['unsupported', 'denied']).toContain(protUnlock.error.code)
      }
    }

    // 2. Protected-mode service must deny sample interactions
    const protectedHarnesses = makeBothHarnesses(service => {
      const caps = service.getCapabilitiesSnapshot() as unknown as Record<string, unknown>
      caps['interactions'] = 'protected'
      caps['publicSigning'] = 'protected'
      caps['privateSpending'] = 'protected'
      caps['createSample'] = false
      caps['importSample'] = false
      caps['createProtected'] = true
      caps['restoreProtected'] = true
      caps['shieldPreparation'] = true
      service.setCapabilities(caps as unknown as never)
    })

    for (const harness of protectedHarnesses) {
      const sampleCreate = await harness.client.createWallet(
        {
          setup: { kind: 'sample', sampleId: 'sampleA', walletType: 'full' } as unknown as never,
        },
        { requestId: 'req-cross-3', idempotencyKey: 'idem-cross-3' },
      )
      expect(sampleCreate.ok).toBe(false)
      if (!sampleCreate.ok) {
        expect(['unsupported', 'denied']).toContain(sampleCreate.error.code)
      }

      const sampleUnlock = await harness.client.unlockWallet(
        {
          walletId: scope.walletId,
          unlockInteraction: { kind: 'sample' } as unknown as never,
        },
        { requestId: 'req-cross-4', idempotencyKey: 'idem-cross-4' },
      )
      expect(sampleUnlock.ok).toBe(false)
      if (!sampleUnlock.ok) {
        expect(['unsupported', 'denied']).toContain(sampleUnlock.error.code)
      }
    }
  })

  it('enforces command, requestId, 0.3.0 version, and filter/result correlation and maps malformed replies safely', async () => {
    for (const harness of makeBothHarnesses()) {
      // Superseded 0.2.0 version -> incompatible
      harness.setNextRawReply({
        kind: 'success',
        version: '0.2.0',
        command: 'get_app_health',
        requestId: 'req-v020',
        result: { status: 'ready' },
      })
      const supersededVersion = await harness.client.getAppHealth({ requestId: 'req-v020' })
      expect(supersededVersion.ok).toBe(false)
      if (!supersededVersion.ok) {
        expect(supersededVersion.error.code).toBe('incompatible')
      }

      // Old 0.1.0 version -> incompatible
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
        version: '0.3.0',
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
        version: '0.3.0',
        command: 'get_capabilities',
        requestId: 'req-cmd',
        result: {
          contractVersion: '0.3.0',
          profile: 'railgun',
          networks: [],
          actions: [],
          methods: [],
          interactions: 'unavailable',
          publicSigning: 'unavailable',
          privateSpending: 'unavailable',
          userPreparation: false,
          shieldPreparation: false,
          createSample: false,
          importSample: false,
          createProtected: false,
          restoreProtected: false,
        },
      })
      const wrongCommand = await harness.client.getAppHealth({ requestId: 'req-cmd' })
      expect(wrongCommand.ok).toBe(false)
      if (!wrongCommand.ok) {
        expect(wrongCommand.error.code).toBe('invalid')
      }

      // Filter/result mismatch for list_operations (creationKey & recoveryRef must not accept page)
      for (const filters of [
        { kind: 'creationKey', key: 'k-1' },
        { kind: 'recoveryRef', recoveryRef: 'rec-1' },
      ]) {
        harness.setNextRawReply({
          kind: 'success',
          version: '0.3.0',
          command: 'list_operations',
          requestId: 'req-lookup-mismatch',
          result: { kind: 'page', page: { items: [] } },
        })
        const badLookup = await harness.client.listOperations(
          {
            scope: { walletId: 'sample-wallet-a', chainId: '1001' },
            filters: filters as unknown as never,
            page: { limit: 1 },
          },
          { requestId: 'req-lookup-mismatch' },
        )
        expect(badLookup.ok).toBe(false)
        if (!badLookup.ok) {
          expect(badLookup.error.code).toBe('invalid')
        }
      }

      // Malformed reply on write must map to unknownOutcome + reconcile
      harness.setNextRawReply({
        kind: 'success',
        version: '0.3.0',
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

  it('validates 0.3.0 progress channels and refresh hints and ignores 0.2.0 or malformed frames in both adapters', async () => {
    for (const harness of makeBothHarnesses()) {
      const receivedRefresh: Refresh[] = []
      const unsub = harness.client.onRefresh(notice => {
        receivedRefresh.push(notice)
      })
      await Promise.resolve()

      harness.emitRefresh({ kind: 'refresh', version: '0.3.0', topic: 'wallet' })
      harness.emitRefresh({ kind: 'refresh', version: '0.2.0', topic: 'wallet' })
      harness.emitRefresh({ kind: 'refresh', version: '0.1.0', topic: 'wallet' })
      harness.emitRefresh({ kind: 'refresh', version: '0.3.0', topic: 'wallet', extra: 'leaked' })
      expect(receivedRefresh).toEqual([{ kind: 'refresh', version: '0.3.0' as never, topic: 'wallet' }])

      unsub()
      harness.emitRefresh({ kind: 'refresh', version: '0.3.0', topic: 'balances' })
      expect(receivedRefresh).toHaveLength(1)
    }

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
      progress: { stage: 'syncing', sequence: '2', percent: 50 },
    })
    runtime.emitRawChannelFrame(capturedChannelId!, {
      kind: 'progress',
      version: '0.3.0',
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
    const noopUnsub = unavailableClient.onRefresh(() => {})
    noopUnsub()

    const availableTransport: NativeTransport = {
      isAvailable: () => true,
      invoke: async () => ({
        kind: 'success',
        version: '0.3.0',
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
    const seenPayloads: Array<{ command: Command; keys: string[] }> = []
    const nativeTransport: NativeTransport = {
      isAvailable: () => true,
      async invoke(command, payload) {
        seenPayloads.push({ command, keys: Object.keys(payload).sort() })
        if (command === 'get_app_health') {
          return {
            kind: 'success',
            version: '0.3.0',
            command: 'get_app_health',
            requestId: payload.request.requestId,
            result: { status: 'ready' },
          }
        }
        return {
          kind: 'success',
          version: '0.3.0',
          command: 'start_sync',
          requestId: payload.request.requestId,
          result: {
            scope: { walletId: 'sample-wallet-a', chainId: '1001' },
            origin: '0',
            current: '0',
            target: '10',
            stage: 'syncing',
            eligibilityStage: 'checking',
            supportedActions: [],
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

    const runtime = createMockRuntime({ initialUtc: '2026-12-12T12:00:00Z' })
    const service = createMockService({
      runtime,
      seed: {
        networks: [
          {
            network: { chainId: '1001', label: 'Sample Net 1' },
            status: {
              chainId: '1001',
              available: true,
              deploymentId: 'railgun-deploy-1001-v1',
              protocolVersion: 'railgun-v3',
              gasAsset: SAMPLE_GAS_ASSET,
              proofResources: [],
              methods: ['broadcaster', 'selfRelay'],
              feeAssets: ['a1', 'a2'],
            } as unknown as never,
            assets: [
              {
                chainId: '1001',
                assetId: 'a1',
                contract: { kind: 'public', chainId: '1001', value: 'token-a1' },
                symbol: 'A1',
                decimals: '6',
              },
              {
                chainId: '1001',
                assetId: 'a2',
                contract: { kind: 'public', chainId: '1001', value: 'token-a2' },
                symbol: 'A2',
                decimals: '18',
              },
              {
                chainId: '1001',
                assetId: 'a3',
                contract: { kind: 'public', chainId: '1001', value: 'token-a3' },
                symbol: 'A3',
                decimals: '6',
              },
            ] as unknown as never,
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

    const stolenCursor = await otherCallerClient.listAssets({
      chainId: '1001',
      page: { limit: 2, cursor: page1.result.nextCursor! },
    })
    expect(stolenCursor.ok).toBe(false)
    if (!stolenCursor.ok) expect(stolenCursor.error.code).toBe('invalid')

    const page2 = await client.listAssets({
      chainId: '1001',
      page: { limit: 2, cursor: page1.result.nextCursor! },
    })
    expect(page2.ok).toBe(true)
    if (page2.ok) {
      expect(page2.result.items).toHaveLength(1)
      expect(page2.result.nextCursor).toBeUndefined()
    }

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

    const crossCallerWallet = await otherCallerClient.getWallet({ walletId: 'sample-wallet-a' })
    expect(crossCallerWallet.ok).toBe(false)
    if (!crossCallerWallet.ok) expect(crossCallerWallet.error.code).toBe('denied')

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
