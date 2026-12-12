import type {
  Action,
  NetworkStatus,
  PrivateBalances,
  RequestByCommand,
  SafeError,
  Scope,
  UInt,
} from '../client'
import type {
  MockPrivateBalancesRecord,
  MockRawPrivateAssetBuckets,
  MockReservationRecord,
} from './fixtures/holdings'
import type { MockWalletRecord } from './fixtures/wallets'

const CANONICAL_UINT_PATTERN = /^(0|[1-9][0-9]*)$/
const POSITIVE_UINT_PATTERN = /^[1-9][0-9]*$/

export interface PrivateBalancesStoreContext {
  readonly privateBalances: Map<string, MockPrivateBalancesRecord>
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

export function privateBalancesKey(walletId: string, chainId: UInt): string {
  return `${walletId}:${chainId}`
}

function parseUInt(value: UInt | undefined): bigint {
  if (value === undefined || !CANONICAL_UINT_PATTERN.test(value)) return 0n
  return BigInt(value)
}

export interface NormalizedPrivateAssetRow {
  assetId: string
  spendable: UInt
  incoming: UInt
  pendingDeposit: UInt
  reserved: UInt
}

/**
 * Normalizes raw asset balance buckets into four strictly mutually exclusive categories:
 * `spendable`, `incoming`, `pendingDeposit`, and `reserved`.
 * Operation reservation records explain `reserved` and are NEVER added on top of it again.
 */
export function normalizePrivateAssetRow(
  raw: MockRawPrivateAssetBuckets,
  reservationsForAsset: readonly MockReservationRecord[],
): NormalizedPrivateAssetRow {
  let spendable = parseUInt(raw.spendable)
  let incoming = parseUInt(raw.incoming)
  const pendingDeposit = parseUInt(raw.pendingDeposit)
  const rawReserved = parseUInt(raw.reserved)

  if (raw.overlappingReservedInSpendable !== undefined) {
    const overlap = parseUInt(raw.overlappingReservedInSpendable)
    spendable = spendable > overlap ? spendable - overlap : 0n
  }

  if (raw.overlappingPendingInIncoming !== undefined) {
    const overlap = parseUInt(raw.overlappingPendingInIncoming)
    incoming = incoming > overlap ? incoming - overlap : 0n
  }

  let opReservedSum = 0n
  for (const res of reservationsForAsset) {
    opReservedSum += parseUInt(res.units)
  }

  // Reservations explain the reserved bucket; never add opReservedSum on top of rawReserved.
  const reserved = rawReserved >= opReservedSum ? rawReserved : opReservedSum

  return {
    assetId: raw.assetId,
    spendable: spendable.toString(),
    incoming: incoming.toString(),
    pendingDeposit: pendingDeposit.toString(),
    reserved: reserved.toString(),
  }
}

export function handleGetPrivateBalances(
  store: PrivateBalancesStoreContext,
  request: RequestByCommand<'get_private_balances'>,
  callerId: string,
): PrivateBalances | SafeError {
  store.enforceAutoLocks()
  const { scope } = request.args

  const wallet = store.assertWalletAccess(callerId, scope.walletId, {
    requireUnlocked: true,
    requireAction: 'view',
    chainId: scope.chainId,
  })
  if (isSafeError(wallet)) return wallet

  const networkStatus = store.getNetworkStatus(scope.chainId)
  if (!networkStatus) {
    return { code: 'unsupported', message: 'checkInput', retry: 'never' }
  }
  if (!networkStatus.available) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record || record.unavailable === true) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const normalizedAssets = [...record.assets]
    .sort((a, b) => a.assetId.localeCompare(b.assetId))
    .map(raw => {
      const assetReservations = record.reservations.filter(
        res =>
          res.walletId === scope.walletId &&
          res.chainId === scope.chainId &&
          res.assetId === raw.assetId,
      )
      return normalizePrivateAssetRow(raw, assetReservations)
    })

  return {
    scope: structuredClone(scope),
    assets: normalizedAssets,
    revision: record.revision.toString(),
  }
}

/**
 * Atomically removes eligible value from spendable funds and records an operation-scoped
 * reservation. Rejects overspend or unavailable balances without mutating state.
 */
export function reservePrivateFundsInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  operationId: string,
  assetId: string,
  units: UInt,
  options?: { emitRefresh?: boolean },
): SafeError | null {
  if (!POSITIVE_UINT_PATTERN.test(units)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record || record.unavailable === true) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }

  const duplicate = record.reservations.some(
    res =>
      res.operationId === operationId &&
      res.walletId === scope.walletId &&
      res.chainId === scope.chainId &&
      res.assetId === assetId,
  )
  if (duplicate) {
    return { code: 'conflict', message: 'refresh', retry: 'reconcile' }
  }

  const rawRow = record.assets.find(entry => entry.assetId === assetId)
  if (!rawRow) {
    return { code: 'insufficient', message: 'checkInput', retry: 'never' }
  }

  const existingReservations = record.reservations.filter(
    res =>
      res.walletId === scope.walletId &&
      res.chainId === scope.chainId &&
      res.assetId === assetId,
  )
  const normalized = normalizePrivateAssetRow(rawRow, existingReservations)
  const available = BigInt(normalized.spendable)
  const requested = BigInt(units)

  if (available < requested) {
    return { code: 'insufficient', message: 'checkInput', retry: 'never' }
  }

  // Persist normalized exclusive buckets with the single atomic deduction/addition.
  rawRow.spendable = (available - requested).toString()
  rawRow.incoming = normalized.incoming
  rawRow.pendingDeposit = normalized.pendingDeposit
  rawRow.reserved = (BigInt(normalized.reserved) + requested).toString()
  delete rawRow.overlappingReservedInSpendable
  delete rawRow.overlappingPendingInIncoming

  record.reservations.push({
    operationId,
    walletId: scope.walletId,
    chainId: scope.chainId,
    assetId,
    units,
  })
  record.revision += 1n

  if (options?.emitRefresh) {
    store.emitRefresh('balances')
  }
  return null
}

/**
 * Releases all reservations belonging to `operationId` under `scope`, returning
 * those exact units from `reserved` back to `spendable`.
 */
export function releasePrivateReservationInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  operationId: string,
  options?: { emitRefresh?: boolean },
): number {
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record) return 0

  const matching: MockReservationRecord[] = []
  const remaining: MockReservationRecord[] = []

  for (const res of record.reservations) {
    if (
      res.operationId === operationId &&
      res.walletId === scope.walletId &&
      res.chainId === scope.chainId
    ) {
      matching.push(res)
    } else {
      remaining.push(res)
    }
  }

  if (matching.length === 0) return 0

  for (const released of matching) {
    const rawRow = record.assets.find(entry => entry.assetId === released.assetId)
    if (!rawRow) continue
    const existingForAsset = record.reservations.filter(
      res =>
        res.walletId === scope.walletId &&
        res.chainId === scope.chainId &&
        res.assetId === released.assetId,
    )
    const normalized = normalizePrivateAssetRow(rawRow, existingForAsset)
    const amount = parseUInt(released.units)
    const currentReserved = BigInt(normalized.reserved)
    const currentSpendable = BigInt(normalized.spendable)

    rawRow.spendable = (currentSpendable + amount).toString()
    rawRow.incoming = normalized.incoming
    rawRow.pendingDeposit = normalized.pendingDeposit
    rawRow.reserved = (currentReserved > amount ? currentReserved - amount : 0n).toString()
    delete rawRow.overlappingReservedInSpendable
    delete rawRow.overlappingPendingInIncoming
  }

  record.reservations = remaining
  record.revision += 1n

  if (options?.emitRefresh) {
    store.emitRefresh('balances')
  }
  return matching.length
}

/**
 * Returns the operation-level reservation breakdown explaining the `reserved` bucket.
 */
export function getPrivateReservationsInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  assetId?: string,
): MockReservationRecord[] {
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record || record.unavailable === true) return []
  return record.reservations
    .filter(
      res =>
        res.walletId === scope.walletId &&
        res.chainId === scope.chainId &&
        (assetId === undefined || res.assetId === assetId),
    )
    .map(res => structuredClone(res))
}
