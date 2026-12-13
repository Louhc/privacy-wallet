import type {
  Action,
  Capabilities,
  CommandResult,
  NetworkStatus,
  Onboarded,
  Page,
  RequestByCommand,
  SafeError,
  Sample,
  UInt,
  Wallet,
  WalletSummary,
} from '../client'
import {
  SAMPLE_FULL_WALLET_ID,
  SAMPLE_VIEW_ONLY_WALLET_ID,
  createSampleWalletFromChoice,
  type MockWalletRecord,
} from './fixtures/wallets'

const UINT_PATTERN = /^(0|[1-9][0-9]*)$/
const VALID_SAMPLE_IDS = new Set<Sample['sampleId']>(['sampleA', 'sampleB'])
const VALID_WALLET_TYPES = new Set<Sample['walletType']>(['full', 'viewOnly'])

export type UnlockPolicyMode = 'allow' | 'decline' | 'interrupted'

export interface WalletStoreContext {
  readonly wallets: Map<string, MockWalletRecord>
  readonly unlockPolicies: Map<string, UnlockPolicyMode>
  getCapabilities(): Capabilities
  getNetworkStatus(chainId: UInt): NetworkStatus | undefined
  nowMs(): number
  emitRefresh(topic: 'wallet'): void
  assertWalletAccess(
    callerId: string,
    walletId: string,
    options?: { requireUnlocked?: boolean; requireAction?: Action; chainId?: string },
  ): MockWalletRecord | SafeError
  paginate<T>(
    items: readonly T[],
    page: Page,
    binding: {
      callerId: string
      command: 'list_wallets'
      scopeKey: string
      filterKey: string
      orderKey: string
    },
  ): { items: T[]; nextCursor?: string } | SafeError
}

function isSafeError(value: unknown): value is SafeError {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    Object.keys(record).length === 3 &&
    typeof record['code'] === 'string' &&
    typeof record['message'] === 'string' &&
    typeof record['retry'] === 'string'
  )
}

function isValidSampleChoice(choice: Sample): boolean {
  return (
    choice.kind === 'sample' &&
    VALID_SAMPLE_IDS.has(choice.sampleId) &&
    VALID_WALLET_TYPES.has(choice.walletType)
  )
}

function allocateSampleWalletId(
  wallets: Map<string, MockWalletRecord>,
  sampleId: Sample['sampleId'],
): { walletId: string; suffix: string } {
  const baseId = sampleId === 'sampleA' ? SAMPLE_FULL_WALLET_ID : SAMPLE_VIEW_ONLY_WALLET_ID
  if (!wallets.has(baseId)) {
    return { walletId: baseId, suffix: '' }
  }
  let counter = 2
  while (wallets.has(`${baseId}-${counter}`)) {
    counter += 1
  }
  return { walletId: `${baseId}-${counter}`, suffix: `-${counter}` }
}

function allocateProtectedWalletId(wallets: Map<string, MockWalletRecord>): string {
  let counter = 1
  while (wallets.has(`protected-wallet-${counter}`)) counter += 1
  return `protected-wallet-${counter}`
}

function createProtectedWalletRecord(
  walletType: 'full' | 'viewOnly',
  walletId: string,
  callerId: string,
  nowMs: number,
  scanOrigin?: { chainId: UInt; height: UInt },
): MockWalletRecord {
  return createSampleWalletFromChoice(
    {
      kind: 'sample',
      sampleId: walletType === 'full' ? 'sampleA' : 'sampleB',
      walletType,
    },
    {
      walletId,
      ownerCallerId: callerId,
      locked: false,
      revision: 1n,
      nowMs,
      suffix: `-${walletId}`,
      ...(scanOrigin !== undefined ? { scanOrigin } : {}),
    },
  )
}

/**
 * Produces an authoritative Wallet snapshot.
 * Locked responses strictly minimize fields to { kind, walletId, revision }.
 * Unlocked responses intersect wallet permissions with current service capabilities.
 */
export function toWalletSnapshot(
  wallet: MockWalletRecord,
  capabilities: Capabilities,
): Wallet {
  if (wallet.locked) {
    return {
      kind: 'locked',
      walletId: wallet.walletId,
      revision: wallet.revision.toString(),
    }
  }
  const allowedSet = new Set<Action>(capabilities.actions)
  const effectiveAllowed = wallet.allowed.filter(action => allowedSet.has(action))
  return {
    kind: 'unlocked',
    walletId: wallet.walletId,
    walletType: wallet.walletType,
    allowed: effectiveAllowed,
    addresses: structuredClone(wallet.addresses),
    ...(wallet.accountId !== undefined ? { accountId: wallet.accountId } : {}),
    revision: wallet.revision.toString(),
  }
}

/**
 * Evaluates service-clock auto-lock across all unlocked wallets.
 * Locks expired wallets, advances their authoritative revision, and emits a 'wallet' refresh hint.
 */
export function enforceWalletAutoLocks(store: WalletStoreContext): string[] {
  const now = store.nowMs()
  const lockedIds: string[] = []

  for (const wallet of store.wallets.values()) {
    if (wallet.locked) continue
    const intervalSec = wallet.autoLockSeconds
    const lastActive = wallet.lastActiveMs
    if (intervalSec === undefined || intervalSec <= 0 || lastActive === undefined) {
      continue
    }
    if (now - lastActive >= intervalSec * 1000) {
      wallet.locked = true
      wallet.revision += 1n
      lockedIds.push(wallet.walletId)
    }
  }

  if (lockedIds.length > 0) {
    store.emitRefresh('wallet')
  }

  return lockedIds
}

export function handleListWallets(
  store: WalletStoreContext,
  request: RequestByCommand<'list_wallets'>,
  callerId: string,
): CommandResult<'list_wallets'> | SafeError {
  enforceWalletAutoLocks(store)

  const items: WalletSummary[] = [...store.wallets.values()]
    .filter(wallet => wallet.ownerCallerId === callerId)
    .sort((a, b) => a.walletId.localeCompare(b.walletId))
    .map(wallet => ({
      walletId: wallet.walletId,
      locked: wallet.locked,
      revision: wallet.revision.toString(),
    }))

  return store.paginate(items, request.args.page, {
    callerId,
    command: 'list_wallets',
    scopeKey: callerId,
    filterKey: 'all',
    orderKey: 'walletId:asc',
  })
}

export function handleCreateWallet(
  store: WalletStoreContext,
  request: RequestByCommand<'create_wallet'>,
  callerId: string,
): Onboarded | SafeError {
  enforceWalletAutoLocks(store)

  const caps = store.getCapabilities()
  const { setup } = request.args
  if (setup.kind === 'protected') {
    if (caps.interactions !== 'protected' || !caps.createProtected) {
      return { code: 'unsupported', message: 'unavailable', retry: 'never' }
    }
    const walletId = allocateProtectedWalletId(store.wallets)
    store.wallets.set(
      walletId,
      createProtectedWalletRecord('full', walletId, callerId, store.nowMs()),
    )
    return { status: 'completed', walletId, next: 'refresh' }
  }
  if (caps.interactions !== 'simulated' || !caps.createSample) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }
  if (!isValidSampleChoice(setup)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  const { walletId, suffix } = allocateSampleWalletId(store.wallets, setup.sampleId)
  const record = createSampleWalletFromChoice(setup, {
    walletId,
    ownerCallerId: callerId,
    locked: false,
    revision: 1n,
    nowMs: store.nowMs(),
    suffix,
  })
  store.wallets.set(walletId, record)

  return {
    status: 'completed',
    walletId,
    next: 'refresh',
  }
}

export function handleImportWallet(
  store: WalletStoreContext,
  request: RequestByCommand<'import_wallet'>,
  callerId: string,
): Onboarded | SafeError {
  enforceWalletAutoLocks(store)

  const caps = store.getCapabilities()
  const { importChoice, scanOrigin } = request.args
  if (importChoice.kind === 'protected') {
    if (caps.interactions !== 'protected' || !caps.restoreProtected) {
      return { code: 'unsupported', message: 'unavailable', retry: 'never' }
    }
  } else {
    if (caps.interactions !== 'simulated' || !caps.importSample) {
      return { code: 'unsupported', message: 'unavailable', retry: 'never' }
    }
    if (!isValidSampleChoice(importChoice)) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
  }

  if (scanOrigin !== undefined) {
    if (!caps.networks.includes(scanOrigin.chainId)) {
      return { code: 'unsupported', message: 'checkInput', retry: 'never' }
    }
    const status = store.getNetworkStatus(scanOrigin.chainId)
    if (!status) {
      return { code: 'unsupported', message: 'checkInput', retry: 'never' }
    }
    if (!UINT_PATTERN.test(scanOrigin.height)) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
    if (status.available && status.height !== undefined) {
      if (BigInt(scanOrigin.height) > BigInt(status.height)) {
        return { code: 'invalid', message: 'checkInput', retry: 'never' }
      }
    }
  }

  if (importChoice.kind === 'protected') {
    const walletId = allocateProtectedWalletId(store.wallets)
    store.wallets.set(
      walletId,
      createProtectedWalletRecord(
        importChoice.walletType,
        walletId,
        callerId,
        store.nowMs(),
        scanOrigin,
      ),
    )
    return {
      status: 'completed',
      walletId,
      next: scanOrigin !== undefined ? 'sync' : 'refresh',
    }
  }

  const { walletId, suffix } = allocateSampleWalletId(store.wallets, importChoice.sampleId)
  const record = createSampleWalletFromChoice(importChoice, {
    walletId,
    ownerCallerId: callerId,
    locked: false,
    revision: 1n,
    nowMs: store.nowMs(),
    suffix,
    ...(scanOrigin !== undefined ? { scanOrigin } : {}),
  })
  store.wallets.set(walletId, record)

  return {
    status: 'completed',
    walletId,
    next: scanOrigin !== undefined ? 'sync' : 'refresh',
  }
}

export function handleGetWallet(
  store: WalletStoreContext,
  request: RequestByCommand<'get_wallet'>,
  callerId: string,
): Wallet | SafeError {
  enforceWalletAutoLocks(store)

  const wallet = store.assertWalletAccess(callerId, request.args.walletId)
  if (isSafeError(wallet)) return wallet

  return toWalletSnapshot(wallet, store.getCapabilities())
}

export function handleUnlockWallet(
  store: WalletStoreContext,
  request: RequestByCommand<'unlock_wallet'>,
  callerId: string,
): Wallet | SafeError {
  enforceWalletAutoLocks(store)

  const caps = store.getCapabilities()
  const interactionKind = request.args.unlockInteraction.kind
  if (
    (interactionKind === 'protected' && caps.interactions !== 'protected') ||
    (interactionKind === 'sample' && caps.interactions !== 'simulated')
  ) {
    return { code: 'unsupported', message: 'unavailable', retry: 'never' }
  }

  const wallet = store.assertWalletAccess(callerId, request.args.walletId)
  if (isSafeError(wallet)) return wallet

  const policy = store.unlockPolicies.get(wallet.walletId) ?? 'allow'
  if (policy === 'decline') {
    return { code: 'declined', message: 'unlock', retry: 'never' }
  }
  if (policy === 'interrupted') {
    return { code: 'interrupted', message: 'refresh', retry: 'readAgain' }
  }

  if (wallet.locked) {
    wallet.locked = false
    wallet.revision += 1n
  }
  wallet.lastActiveMs = store.nowMs()

  return toWalletSnapshot(wallet, caps)
}

export function handleLockWallet(
  store: WalletStoreContext,
  request: RequestByCommand<'lock_wallet'>,
  callerId: string,
): CommandResult<'lock_wallet'> | SafeError {
  enforceWalletAutoLocks(store)

  const wallet = store.assertWalletAccess(callerId, request.args.walletId)
  if (isSafeError(wallet)) return wallet

  if (!wallet.locked) {
    wallet.locked = true
    wallet.revision += 1n
  }

  return {
    kind: 'locked',
    walletId: wallet.walletId,
    revision: wallet.revision.toString(),
  }
}
