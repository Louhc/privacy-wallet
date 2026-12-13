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
  Value,
} from '../client'
import type {
  MockPrivateBalancesRecord,
  MockPrivateInputRecord,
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

    if (rawRow.inputs) {
      for (const input of rawRow.inputs) {
        if (input.reservedByOperationId === operationId) {
          delete input.reservedByOperationId
        }
      }
    }
  }

  record.reservations = remaining
  record.revision += 1n

  if (options?.emitRefresh) {
    store.emitRefresh('balances')
  }
  return matching.length
}

export interface PrivateDebitRequirement {
  assetId: string
  units: bigint
  maxUnits: bigint
}

export interface WholeInputSelectionPreview {
  hasDiscreteInputs: boolean
  estimatedHolds: Value[]
  expectedChange: Value[]
}

export interface WholeInputReservationResult {
  reserved: Value[]
  expectedChange: Value[]
}

interface PlannedAssetHold {
  rawRow: MockRawPrivateAssetBuckets
  normalized: NormalizedPrivateAssetRow
  assetId: string
  heldUnits: bigint
  changeUnits: bigint
  selectedInputs?: MockPrivateInputRecord[]
}

/**
 * Selects complete unreserved, unspent invented eligible inputs to cover `requiredUnits`.
 * Prefers the smallest single input that covers `requiredUnits`, otherwise greedily selects
 * largest available inputs first. Returns `null` if total eligible inputs are insufficient.
 */
function selectWholeInputs(
  inputs: readonly MockPrivateInputRecord[],
  requiredUnits: bigint,
): { selected: MockPrivateInputRecord[]; total: bigint } | null {
  const available = inputs
    .map((input, index) => ({ input, index, units: parseUInt(input.units) }))
    .filter(
      entry =>
        entry.input.reservedByOperationId === undefined &&
        entry.input.spentByOperationId === undefined &&
        entry.units > 0n,
    )

  const totalAvailable = available.reduce((acc, entry) => acc + entry.units, 0n)
  if (totalAvailable < requiredUnits) return null

  // Smallest single input covering requiredUnits minimizes held excess.
  const singleCandidates = available
    .filter(entry => entry.units >= requiredUnits)
    .sort((a, b) => (a.units < b.units ? -1 : a.units > b.units ? 1 : a.index - b.index))
  if (singleCandidates.length > 0) {
    const pick = singleCandidates[0]!
    return { selected: [pick.input], total: pick.units }
  }

  // Otherwise choose largest inputs first until covered.
  const byLargest = [...available].sort((a, b) =>
    a.units > b.units ? -1 : a.units < b.units ? 1 : a.index - b.index,
  )
  const selected: MockPrivateInputRecord[] = []
  let sum = 0n
  for (const entry of byLargest) {
    selected.push(entry.input)
    sum += entry.units
    if (sum >= requiredUnits) {
      return { selected, total: sum }
    }
  }
  return null
}

function planWholeInputHolds(
  record: MockPrivateBalancesRecord,
  scope: Scope,
  debits: readonly PrivateDebitRequirement[],
): { plans: PlannedAssetHold[]; hasDiscreteInputs: boolean } | SafeError {
  if (record.unavailable === true || record.eligibilityStatus === 'unavailable') {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }
  if (record.eligibilityStatus === 'checking' || record.eligibilityStatus === 'degraded') {
    return { code: 'notReady', message: 'refresh', retry: 'readAgain' }
  }

  const plans: PlannedAssetHold[] = []
  let hasDiscreteInputs = false

  for (const debit of debits) {
    if (debit.units <= 0n || debit.maxUnits < debit.units) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
    const rawRow = record.assets.find(entry => entry.assetId === debit.assetId)
    if (!rawRow) {
      return { code: 'insufficient', message: 'checkInput', retry: 'never' }
    }
    const existingForAsset = record.reservations.filter(
      res =>
        res.walletId === scope.walletId &&
        res.chainId === scope.chainId &&
        res.assetId === debit.assetId,
    )
    const normalized = normalizePrivateAssetRow(rawRow, existingForAsset)

    if (rawRow.inputs !== undefined) {
      hasDiscreteInputs = true
      const selection = selectWholeInputs(rawRow.inputs, debit.maxUnits)
      if (!selection) {
        return { code: 'insufficient', message: 'checkInput', retry: 'never' }
      }
      const heldUnits = selection.total
      const changeUnits = heldUnits > debit.units ? heldUnits - debit.units : 0n
      plans.push({
        rawRow,
        normalized,
        assetId: debit.assetId,
        heldUnits,
        changeUnits,
        selectedInputs: selection.selected,
      })
    } else {
      const available = BigInt(normalized.spendable)
      if (available < debit.maxUnits) {
        return { code: 'insufficient', message: 'checkInput', retry: 'never' }
      }
      const heldUnits = debit.maxUnits
      const changeUnits = heldUnits > debit.units ? heldUnits - debit.units : 0n
      plans.push({
        rawRow,
        normalized,
        assetId: debit.assetId,
        heldUnits,
        changeUnits,
      })
    }
  }

  return { plans, hasDiscreteInputs }
}

/**
 * Read-only preview of whole-input holds and expected change for `estimate_operation`.
 * Mutates zero state and never exposes internal input IDs.
 */
export function previewWholeInputSelectionInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  debits: readonly PrivateDebitRequirement[],
): WholeInputSelectionPreview | SafeError {
  if (debits.length === 0) {
    return { hasDiscreteInputs: false, estimatedHolds: [], expectedChange: [] }
  }
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }
  const planned = planWholeInputHolds(record, scope, debits)
  if ('code' in planned) return planned

  const estimatedHolds: Value[] = planned.plans.map(plan => ({
    chainId: scope.chainId,
    assetId: plan.assetId,
    units: plan.heldUnits.toString(),
  }))
  const expectedChange: Value[] = planned.plans
    .filter(plan => plan.changeUnits > 0n)
    .map(plan => ({
      chainId: scope.chainId,
      assetId: plan.assetId,
      units: plan.changeUnits.toString(),
    }))

  return {
    hasDiscreteInputs: planned.hasDiscreteInputs,
    estimatedHolds,
    expectedChange,
  }
}

/**
 * Atomically reserves complete eligible private inputs across all required debit assets
 * (payment asset and any separate fee asset) for `operationId`. Fails all-or-nothing with
 * zero partial mutations if any asset lacks sufficient eligible inputs.
 */
export function reserveWholePrivateInputsInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  operationId: string,
  debits: readonly PrivateDebitRequirement[],
  options?: { emitRefresh?: boolean },
): WholeInputReservationResult | SafeError {
  if (debits.length === 0) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record) {
    return { code: 'unavailable', message: 'unavailable', retry: 'readAgain' }
  }
  const alreadyReserved = record.reservations.some(
    res =>
      res.operationId === operationId &&
      res.walletId === scope.walletId &&
      res.chainId === scope.chainId,
  )
  if (alreadyReserved) {
    return { code: 'conflict', message: 'refresh', retry: 'reconcile' }
  }

  const planned = planWholeInputHolds(record, scope, debits)
  if ('code' in planned) return planned

  const reserved: Value[] = []
  const expectedChange: Value[] = []

  for (const plan of planned.plans) {
    const currentSpendable = BigInt(plan.normalized.spendable)
    const currentReserved = BigInt(plan.normalized.reserved)
    plan.rawRow.spendable = (
      currentSpendable > plan.heldUnits ? currentSpendable - plan.heldUnits : 0n
    ).toString()
    plan.rawRow.incoming = plan.normalized.incoming
    plan.rawRow.pendingDeposit = plan.normalized.pendingDeposit
    plan.rawRow.reserved = (currentReserved + plan.heldUnits).toString()
    delete plan.rawRow.overlappingReservedInSpendable
    delete plan.rawRow.overlappingPendingInIncoming

    let inputIds: string[] | undefined
    if (plan.selectedInputs) {
      inputIds = []
      for (const input of plan.selectedInputs) {
        input.reservedByOperationId = operationId
        inputIds.push(input.inputId)
      }
    }

    record.reservations.push({
      operationId,
      walletId: scope.walletId,
      chainId: scope.chainId,
      assetId: plan.assetId,
      units: plan.heldUnits.toString(),
      ...(inputIds !== undefined ? { inputIds } : {}),
    })

    reserved.push({
      chainId: scope.chainId,
      assetId: plan.assetId,
      units: plan.heldUnits.toString(),
    })
    if (plan.changeUnits > 0n) {
      expectedChange.push({
        chainId: scope.chainId,
        assetId: plan.assetId,
        units: plan.changeUnits.toString(),
      })
    }
  }

  record.revision += 1n
  if (options?.emitRefresh) {
    store.emitRefresh('balances')
  }
  return { reserved, expectedChange }
}

/**
 * Consumes an operation's whole-input reservations once the spend transaction settles on-chain.
 * Spent inputs leave `reserved` without returning to `spendable`. Any expected change stays
 * unavailable in `incoming` or `ineligible` until explicitly promoted as eligible.
 */
export function consumePrivateSpendReservationInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  operationId: string,
  changeValues: readonly Value[],
  options?: {
    changeEligible?: boolean
    changeBucket?: 'incoming' | 'ineligible'
    emitRefresh?: boolean
  },
): boolean {
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record) return false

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

  let mutated = false
  for (const consumed of matching) {
    const rawRow = record.assets.find(entry => entry.assetId === consumed.assetId)
    if (!rawRow) continue
    const existingForAsset = record.reservations.filter(
      res =>
        res.walletId === scope.walletId &&
        res.chainId === scope.chainId &&
        res.assetId === consumed.assetId,
    )
    const normalized = normalizePrivateAssetRow(rawRow, existingForAsset)
    const amount = parseUInt(consumed.units)
    const currentReserved = BigInt(normalized.reserved)
    rawRow.spendable = normalized.spendable
    rawRow.incoming = normalized.incoming
    rawRow.pendingDeposit = normalized.pendingDeposit
    rawRow.reserved = (currentReserved > amount ? currentReserved - amount : 0n).toString()
    delete rawRow.overlappingReservedInSpendable
    delete rawRow.overlappingPendingInIncoming

    if (rawRow.inputs) {
      for (const input of rawRow.inputs) {
        if (input.reservedByOperationId === operationId) {
          delete input.reservedByOperationId
          input.spentByOperationId = operationId
        }
      }
    }
    mutated = true
  }
  record.reservations = remaining
  if (matching.length > 0) {
    record.settledReservations ??= {}
    record.settledReservations[operationId] = structuredClone(matching)
  }

  const bucket = options?.changeBucket ?? 'ineligible'
  const changeEligible = options?.changeEligible === true

  if (matching.length > 0 && changeValues.length > 0) {
    record.pendingChange ??= {}
    const recordedPending: NonNullable<MockPrivateBalancesRecord['pendingChange']>[string] = []
    for (const change of changeValues) {
      if (change.chainId !== scope.chainId) continue
      const changeAmount = parseUInt(change.units)
      if (changeAmount === 0n) continue
      const rawRow = record.assets.find(entry => entry.assetId === change.assetId)
      if (!rawRow) continue
      if (changeEligible) {
        rawRow.spendable = (parseUInt(rawRow.spendable) + changeAmount).toString()
        if (rawRow.inputs) {
          rawRow.inputs.push({
            inputId: `input-change-${operationId}-${change.assetId}`,
            units: change.units,
          })
        }
      } else if (bucket === 'incoming') {
        rawRow.incoming = (parseUInt(rawRow.incoming) + changeAmount).toString()
        recordedPending.push({
          operationId,
          assetId: change.assetId,
          units: change.units,
          bucket: 'incoming',
        })
      } else {
        rawRow.ineligible = (parseUInt(rawRow.ineligible) + changeAmount).toString()
        recordedPending.push({
          operationId,
          assetId: change.assetId,
          units: change.units,
          bucket: 'ineligible',
        })
      }
      mutated = true
    }
    if (recordedPending.length > 0) {
      record.pendingChange[operationId] = recordedPending
    }
  } else if (changeEligible) {
    // If reservations were already consumed earlier (e.g., at `included`), promote pending change now.
    if (promoteChangeToEligibleInStore(store, scope, operationId, { emitRefresh: false })) {
      mutated = true
    }
  }

  if (mutated) {
    record.revision += 1n
    if (options?.emitRefresh) {
      store.emitRefresh('balances')
    }
  }
  return mutated
}

export function reversePrivateSpendSettlementInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  operationId: string,
  options?: { emitRefresh?: boolean },
): boolean {
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  if (!record) return false
  const settled = record.settledReservations?.[operationId] ?? []
  const pending = record.pendingChange?.[operationId] ?? []
  const changePrefix = `input-change-${operationId}-`
  const changeInputs = record.assets.flatMap(row =>
    (row.inputs ?? []).filter(input => input.inputId.startsWith(changePrefix)))
  if (changeInputs.some(input =>
    input.reservedByOperationId !== undefined || input.spentByOperationId !== undefined)) {
    return false
  }
  for (const entry of pending) {
    const row = record.assets.find(asset => asset.assetId === entry.assetId)
    if (!row) return false
    const available = parseUInt(entry.bucket === 'incoming' ? row.incoming : row.ineligible)
    if (available < parseUInt(entry.units)) return false
  }
  for (const row of record.assets) {
    const eligibleChange = (row.inputs ?? [])
      .filter(input => input.inputId.startsWith(changePrefix))
      .reduce((sum, input) => sum + parseUInt(input.units), 0n)
    if (parseUInt(row.spendable) < eligibleChange) return false
  }

  let restored = false
  for (const row of record.assets) {
    if (row.inputs) {
      let originalInputs = 0n
      let eligibleChange = 0n
      const retained: MockPrivateInputRecord[] = []
      for (const input of row.inputs) {
        if (input.inputId.startsWith(changePrefix)) {
          eligibleChange += parseUInt(input.units)
          continue
        }
        if (input.spentByOperationId === operationId) {
          delete input.spentByOperationId
          originalInputs += parseUInt(input.units)
        }
        retained.push(input)
      }
      if (eligibleChange > 0n) {
        row.spendable = (parseUInt(row.spendable) - eligibleChange).toString()
        row.inputs = retained
        restored = true
      }
      if (originalInputs > 0n) {
        row.spendable = (parseUInt(row.spendable) + originalInputs).toString()
        restored = true
      }
    }
  }
  for (const reservation of settled) {
    const row = record.assets.find(asset => asset.assetId === reservation.assetId)
    if (!row || row.inputs) continue
    row.spendable = (parseUInt(row.spendable) + parseUInt(reservation.units)).toString()
    restored = true
  }
  for (const entry of pending) {
    const row = record.assets.find(asset => asset.assetId === entry.assetId)!
    if (entry.bucket === 'incoming') {
      row.incoming = (parseUInt(row.incoming) - parseUInt(entry.units)).toString()
    } else {
      row.ineligible = (parseUInt(row.ineligible) - parseUInt(entry.units)).toString()
    }
    restored = true
  }
  if (record.pendingChange) delete record.pendingChange[operationId]
  if (record.settledReservations) delete record.settledReservations[operationId]
  if (restored) {
    record.revision += 1n
    if (options?.emitRefresh) store.emitRefresh('balances')
  }
  return restored
}

/**
 * Promotes previously unavailable change outputs for `operationId` into `spendable`
 * once the service reports them eligible, adding a new eligible input if discrete inputs are tracked.
 */
export function promoteChangeToEligibleInStore(
  store: PrivateBalancesStoreContext,
  scope: Scope,
  operationId: string,
  options?: { emitRefresh?: boolean },
): boolean {
  const record = store.privateBalances.get(privateBalancesKey(scope.walletId, scope.chainId))
  const entries = record?.pendingChange?.[operationId]
  if (!record || !entries || entries.length === 0) return false

  for (const entry of entries) {
    const rawRow = record.assets.find(row => row.assetId === entry.assetId)
    if (!rawRow) continue
    const amount = parseUInt(entry.units)
    if (entry.bucket === 'incoming') {
      const cur = parseUInt(rawRow.incoming)
      rawRow.incoming = (cur > amount ? cur - amount : 0n).toString()
    } else {
      const cur = parseUInt(rawRow.ineligible)
      rawRow.ineligible = (cur > amount ? cur - amount : 0n).toString()
    }
    rawRow.spendable = (parseUInt(rawRow.spendable) + amount).toString()
    if (rawRow.inputs) {
      rawRow.inputs.push({
        inputId: `input-change-${operationId}-${entry.assetId}`,
        units: entry.units,
      })
    }
  }

  delete record.pendingChange![operationId]
  record.revision += 1n
  if (options?.emitRefresh) {
    store.emitRefresh('balances')
  }
  return true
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
    case 'dropped':
    case 'failed':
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
 * - An authoritative reversal, drop, or failure removes previously attributed units from their current bucket.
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
