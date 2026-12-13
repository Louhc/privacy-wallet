import type {
  Action,
  EligibilityEntry,
  NetworkStatus,
  PrivateBalances,
  RequestByCommand,
  SafeError,
  Scope,
  Transaction,
  UInt,
} from '../client'
import type {
  MockPrivateBalancesRecord,
  MockRawPrivateAssetBuckets,
  MockReservationRecord,
  ShieldReceiptBucket,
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
  ineligible: UInt
  eligibility: EligibilityEntry[]
}

/**
 * Normalizes raw asset balance buckets into five strictly mutually exclusive categories:
 * `spendable`, `incoming`, `pendingDeposit`, `reserved`, and `ineligible`.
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
    ineligible: parseUInt(raw.ineligible).toString(),
    eligibility: structuredClone(raw.eligibility ?? []),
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
    eligibilityStatus: record.eligibilityStatus ?? 'ready',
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
  if (!record || record.unavailable === true || record.eligibilityStatus === 'unavailable') {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }
  if (record.eligibilityStatus === 'checking' || record.eligibilityStatus === 'degraded') {
    return { code: 'notReady', message: 'refresh', retry: 'readAgain' }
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

export function shieldAttributionId(operationId: string): string {
  return `attr-shield-${operationId}`
}

const RECEIPT_BUCKET_STAGE_RANK: Record<ShieldReceiptBucket, number> = {
  pendingDeposit: 1,
  incoming: 2,
  ineligible: 2,
  spendable: 3,
}

export function receiptBucketForTransactionState(
  state: Transaction['state'],
): ShieldReceiptBucket | 'reversed' | null {
  switch (state) {
    case 'pending':
      return 'pendingDeposit'
    case 'included':
      return 'incoming'
    case 'confirmed':
      return 'spendable'
    case 'reversed':
      return 'reversed'
    default:
      return null
  }
}

export interface ApplyReceiptAttributionParams {
  attributionId: string
  assetId: string
  units: UInt
  bucket: ShieldReceiptBucket
  revision?: bigint
  reversed?: boolean
  emitRefresh?: boolean
}

export interface ApplyReceiptAttributionOutcome {
  applied: boolean
  deduplicated: boolean
}

/**
 * Applies or updates a wallet-scoped Shield/receive attribution keyed by `attributionId`.
 * Guarantees exact-once accounting across duplicate and reordered local vs scanned receipts:
 * - Same `attributionId` at the same or older stage never adds funds a second time or regresses buckets.
 * - Advancing to a newer stage moves those exact units atomically between disjoint buckets.
 * - An authoritative reversal removes previously attributed units from their current bucket.
 */
export function applyReceiptAttributionInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  params: ApplyReceiptAttributionParams,
): ApplyReceiptAttributionOutcome {
  if (!CANONICAL_UINT_PATTERN.test(params.units) || BigInt(params.units) === 0n) {
    return { applied: false, deduplicated: false }
  }
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record || record.unavailable === true) {
    return { applied: false, deduplicated: false }
  }

  record.attributions ??= {}
  const existing = record.attributions[params.attributionId]
  let rawRow = record.assets.find(entry => entry.assetId === params.assetId)
  if (!rawRow) {
    rawRow = {
      assetId: params.assetId,
      spendable: '0',
      incoming: '0',
      pendingDeposit: '0',
      reserved: '0',
      ineligible: '0',
      eligibility: [],
    }
    record.assets.push(rawRow)
  }

  const nextRank = RECEIPT_BUCKET_STAGE_RANK[params.bucket]
  const incomingRev = params.revision ?? 1n

  const readBucket = (row: MockRawPrivateAssetBuckets, bucket: ShieldReceiptBucket): bigint => {
    if (bucket === 'ineligible') return parseUInt(row.ineligible)
    return parseUInt(row[bucket])
  }
  const writeBucket = (row: MockRawPrivateAssetBuckets, bucket: ShieldReceiptBucket, value: bigint): void => {
    const serialized = (value > 0n ? value : 0n).toString()
    if (bucket === 'ineligible') row.ineligible = serialized
    else row[bucket] = serialized
  }

  if (!existing) {
    if (params.reversed) {
      record.attributions[params.attributionId] = {
        attributionId: params.attributionId,
        assetId: params.assetId,
        units: params.units,
        bucket: params.bucket,
        stageRank: nextRank,
        revision: incomingRev,
        reversed: true,
      }
      return { applied: false, deduplicated: true }
    }
    writeBucket(rawRow, params.bucket, readBucket(rawRow, params.bucket) + BigInt(params.units))
    record.attributions[params.attributionId] = {
      attributionId: params.attributionId,
      assetId: params.assetId,
      units: params.units,
      bucket: params.bucket,
      stageRank: nextRank,
      revision: incomingRev,
    }
    record.revision += 1n
    if (params.emitRefresh) store.emitRefresh('balances')
    return { applied: true, deduplicated: false }
  }

  if (existing.assetId !== params.assetId) {
    return { applied: false, deduplicated: true }
  }

  if (params.reversed) {
    if (existing.reversed || (params.revision !== undefined && incomingRev <= existing.revision)) {
      return { applied: false, deduplicated: true }
    }
    const attributed = BigInt(existing.units)
    writeBucket(rawRow, existing.bucket, readBucket(rawRow, existing.bucket) - attributed)
    existing.reversed = true
    existing.revision = incomingRev > existing.revision ? incomingRev : existing.revision + 1n
    record.revision += 1n
    if (params.emitRefresh) store.emitRefresh('balances')
    return { applied: true, deduplicated: true }
  }

  if (existing.reversed) {
    return { applied: false, deduplicated: true }
  }

  // Ignore duplicate same-bucket deliveries and older/out-of-order stage regressions.
  if (
    nextRank < existing.stageRank ||
    (nextRank === existing.stageRank &&
      (params.bucket === existing.bucket || incomingRev <= existing.revision))
  ) {
    return { applied: false, deduplicated: true }
  }

  // Atomically transfer the attributed units to the newer authoritative bucket.
  const attributed = BigInt(existing.units)
  writeBucket(rawRow, existing.bucket, readBucket(rawRow, existing.bucket) - attributed)
  writeBucket(rawRow, params.bucket, readBucket(rawRow, params.bucket) + attributed)
  existing.bucket = params.bucket
  existing.stageRank = nextRank
  existing.revision = incomingRev > existing.revision ? incomingRev : existing.revision + 1n
  record.revision += 1n
  if (params.emitRefresh) store.emitRefresh('balances')
  return { applied: true, deduplicated: true }
}
