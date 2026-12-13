import type {
  Account,
  Action,
  NetworkStatus,
  Public,
  PublicBalances,
  RequestByCommand,
  SafeError,
  Scope,
  UInt,
} from '../client'
import {
  SAMPLE_SHIELD_SPENDER,
  spenderAllowanceKey,
  type MockPublicBalancesRecord,
  type MockPublicTokenBalanceEntry,
} from './fixtures/holdings'
import type { MockWalletRecord } from './fixtures/wallets'

const CANONICAL_UINT_PATTERN = /^(0|[1-9][0-9]*)$/

export interface PublicBalancesStoreContext {
  readonly publicAccounts: Map<string, Account>
  readonly publicBalances: Map<string, MockPublicBalancesRecord>
  enforceAutoLocks(): void
  getNetworkStatus(chainId: UInt): NetworkStatus | undefined
  emitRefresh(topic: 'balances'): void
  assertWalletAccess(
    callerId: string,
    walletId: string,
    options?: { requireUnlocked?: boolean; requireAction?: Action; chainId?: string },
  ): MockWalletRecord | SafeError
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

export function publicAccountKey(walletId: string, chainId: UInt): string {
  return `${walletId}:${chainId}`
}

export function publicBalancesKey(walletId: string, chainId: UInt, accountId: string): string {
  return `${walletId}:${chainId}:${accountId}`
}

export type LinkedAccount = Extract<Account, { kind: 'linked' }>

export function currentAllowance(token: MockPublicTokenBalanceEntry, spender: Public): UInt {
  const key = spenderAllowanceKey(spender)
  if (token.allowancesBySpender) return token.allowancesBySpender[key] ?? '0'
  return key === spenderAllowanceKey(SAMPLE_SHIELD_SPENDER) ? token.allowance ?? '0' : '0'
}

/**
 * Verifies wallet access, linked public account ownership, chain binding,
 * and optional signer availability for reads and future Shield/Self-Relay writes.
 */
export function assertLinkedPublicAccount(
  store: PublicBalancesStoreContext,
  callerId: string,
  scope: Scope,
  accountId: string,
  options?: { requireSigner?: boolean; requireAction?: Action },
): LinkedAccount | SafeError {
  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: options?.requireAction ?? 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const account = store.publicAccounts.get(publicAccountKey(scope.walletId, scope.chainId))
  if (!account || account.kind !== 'linked' || wallet.accountId === undefined) {
    return { code: 'notFound', message: 'refresh', retry: 'readAgain' }
  }
  if (wallet.accountId !== account.accountId || account.accountId !== accountId) {
    return { code: 'denied', message: 'refresh', retry: 'never' }
  }
  if (account.address.kind !== 'public' || account.address.chainId !== scope.chainId) {
    return { code: 'invalid', message: 'refresh', retry: 'readAgain' }
  }
  if (options?.requireSigner && !account.signerAvailable) {
    return { code: 'unavailable', message: 'unavailable', retry: 'never' }
  }
  return account
}

export function handleGetPublicAccount(
  store: PublicBalancesStoreContext,
  request: RequestByCommand<'get_public_account'>,
  callerId: string,
): Account | SafeError {
  store.enforceAutoLocks()
  const { scope } = request.args

  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const account = store.publicAccounts.get(publicAccountKey(scope.walletId, scope.chainId))
  if (!account || account.kind !== 'linked' || wallet.accountId === undefined) {
    return { kind: 'absent' }
  }
  if (account.accountId !== wallet.accountId || account.address.chainId !== scope.chainId) {
    return { kind: 'absent' }
  }
  return structuredClone(account)
}

export function handleGetPublicBalances(
  store: PublicBalancesStoreContext,
  request: RequestByCommand<'get_public_balances'>,
  callerId: string,
): PublicBalances | SafeError {
  store.enforceAutoLocks()
  const { scope, accountId, spender } = request.args

  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  if (spender !== undefined && (spender.kind !== 'public' || spender.chainId !== scope.chainId)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  const networkStatus = store.getNetworkStatus(scope.chainId)
  if (!networkStatus) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  if (!networkStatus.available) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }
  if (spender !== undefined) {
    if (networkStatus.shieldSpender === undefined) {
      return { code: 'unavailable', message: 'refresh', retry: 'readAgain' }
    }
    if (
      networkStatus.shieldSpender.kind !== 'public' ||
      networkStatus.shieldSpender.chainId !== scope.chainId ||
      networkStatus.shieldSpender.value !== spender.value
    ) {
      return { code: 'changed', message: 'refresh', retry: 'readAgain' }
    }
  }

  const linked = assertLinkedPublicAccount(store, callerId, scope, accountId, {
    requireAction: 'view',
  })
  if (isSafeError(linked)) return linked

  const record = store.publicBalances.get(
    publicBalancesKey(scope.walletId, scope.chainId, linked.accountId),
  )
  if (!record || record.unavailable === true) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const balances = record.tokens.filter(entry => entry.balance.chainId === scope.chainId)
  if (spender === undefined) {
    return {
      scope: structuredClone(scope),
      accountId: linked.accountId,
      gas: structuredClone(record.gas),
      tokens: balances.map(entry => ({ balance: structuredClone(entry.balance) })),
      revision: record.revision.toString(),
    }
  }

  return {
    scope: structuredClone(scope),
    accountId: linked.accountId,
    spender: structuredClone(spender),
    gas: structuredClone(record.gas),
    tokens: balances.map(entry => ({
      balance: structuredClone(entry.balance),
      allowance: currentAllowance(entry, spender),
    })),
    revision: record.revision.toString(),
  }
}

export function setPublicAllowanceInStore(
  store: PublicBalancesStoreContext,
  scope: Scope,
  accountId: string,
  spender: Public,
  assetId: string,
  units: UInt,
  options?: { emitRefresh?: boolean },
): boolean {
  if (!CANONICAL_UINT_PATTERN.test(units)) return false
  if (spender.kind !== 'public' || spender.chainId !== scope.chainId) return false
  const record = store.publicBalances.get(
    publicBalancesKey(scope.walletId, scope.chainId, accountId),
  )
  if (!record) return false
  const token = record.tokens.find(
    entry => entry.balance.chainId === scope.chainId && entry.balance.assetId === assetId,
  )
  if (!token) return false

  if (token.allowancesBySpender === undefined) {
    token.allowancesBySpender = {}
  }
  token.allowancesBySpender[spenderAllowanceKey(spender)] = units
  record.revision += 1n
  if (options?.emitRefresh) {
    store.emitRefresh('balances')
  }
  return true
}
