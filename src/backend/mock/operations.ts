import type {
  Id,
  Intent,
  OpState,
  Operation,
  Progress,
  Quote,
  Scope,
  UInt,
  Utc,
  Value,
} from '../client'
import type { MockReservationRecord } from './fixtures/holdings'
import { isCanonicalId, isCanonicalUInt, isValidUtc } from './quotes'

export type OperationNextAction = Operation['allowedNext'][number]
export type OperationAuthorization = Operation['authorization']

export interface MockOperationRecord {
  operationId: Id
  quote: Quote
  state: OpState
  allowedNext: OperationNextAction[]
  authorization: OperationAuthorization
  reserved: Value[]
  expectedChange?: Value[]
  proofCount?: UInt
  transactionIds: Id[]
  progress?: Progress
  updatedAt: Utc
  revision: bigint
  creationKey?: Id
  broadcastAttempted?: boolean
}

export interface CreateOperationRecordParams {
  operationId: Id
  quote: Quote
  nowUtc: Utc
  state?: OpState
  allowedNext?: readonly OperationNextAction[]
  authorization?: OperationAuthorization
  reserved?: readonly Value[]
  expectedChange?: readonly Value[]
  proofCount?: UInt
  transactionIds?: readonly Id[]
  progress?: Progress
  revision?: bigint
  creationKey?: Id
  broadcastAttempted?: boolean
}

export interface UpdateOperationRecordPatch {
  state?: OpState
  allowedNext?: readonly OperationNextAction[]
  authorization?: OperationAuthorization
  reserved?: readonly Value[]
  expectedChange?: readonly Value[]
  clearExpectedChange?: boolean
  proofCount?: UInt
  transactionIds?: readonly Id[]
  progress?: Progress
  clearProgress?: boolean
  broadcastAttempted?: boolean
  revision?: bigint
}

function normalizeAuthorization(auth: OperationAuthorization): OperationAuthorization {
  return {
    privateSpend: auth.privateSpend,
    publicSign: auth.publicSign,
    ...(auth.nextPurpose !== undefined ? { nextPurpose: auth.nextPurpose } : {}),
    ...(auth.interactionRef !== undefined ? { interactionRef: auth.interactionRef } : {}),
  }
}

export function defaultAuthorizationForOperation(
  quote: Quote,
  state: OpState,
): OperationAuthorization {
  const { intent } = quote
  const grantedStates: readonly OpState[] = [
    'ready', 'submitting', 'uncertain', 'pending', 'completed', 'reversed',
  ]
  const invalidatedStates: readonly OpState[] = ['reviewRequired', 'cancelled', 'failed']

  if (intent.kind === 'shield') {
    if (grantedStates.includes(state)) {
      return { privateSpend: 'notRequired', publicSign: 'granted' }
    }
    if (invalidatedStates.includes(state)) {
      return { privateSpend: 'notRequired', publicSign: 'invalidated' }
    }
    if (state === 'awaitingAuthorization') {
      return { privateSpend: 'notRequired', publicSign: 'pending', nextPurpose: 'publicSign' }
    }
    if (state === 'created' && quote.approval === undefined) {
      return { privateSpend: 'notRequired', publicSign: 'none', nextPurpose: 'publicSign' }
    }
    return { privateSpend: 'notRequired', publicSign: 'none' }
  }

  const needsPublicSign = intent.method === 'selfRelay'
  if (grantedStates.includes(state)) {
    return {
      privateSpend: 'granted',
      publicSign: needsPublicSign ? 'granted' : 'notRequired',
    }
  }
  if (invalidatedStates.includes(state)) {
    return {
      privateSpend: 'invalidated',
      publicSign: needsPublicSign ? 'invalidated' : 'notRequired',
    }
  }
  if (state === 'proving') {
    return {
      privateSpend: 'granted',
      publicSign: needsPublicSign ? 'none' : 'notRequired',
    }
  }
  if (state === 'awaitingAuthorization') {
    return {
      privateSpend: 'pending',
      publicSign: needsPublicSign ? 'none' : 'notRequired',
      nextPurpose: 'privateSpend',
    }
  }
  return {
    privateSpend: 'none',
    publicSign: needsPublicSign ? 'none' : 'notRequired',
    nextPurpose: 'privateSpend',
  }
}

export function invalidateOperationAuthorization(quote: Quote): OperationAuthorization {
  const { intent } = quote
  if (intent.kind === 'shield') {
    return { privateSpend: 'notRequired', publicSign: 'invalidated' }
  }
  return {
    privateSpend: 'invalidated',
    publicSign: intent.method === 'selfRelay' ? 'invalidated' : 'notRequired',
  }
}

function deduplicateIds(ids: readonly Id[]): Id[] {
  const seen = new Set<Id>()
  const out: Id[] = []
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

function normalizeProgress(progress: Progress): Progress {
  return progress.percent === undefined
    ? { stage: progress.stage, sequence: progress.sequence }
    : { stage: progress.stage, sequence: progress.sequence, percent: progress.percent }
}

/**
 * Authoritative service mapping from operation kind and state to permitted next actions.
 * The UI may only offer actions present in `allowedNext` intersected with capabilities/permissions.
 */
export function defaultAllowedNextForState(
  kind: Intent['kind'],
  state: OpState,
  options?: { hasApproval?: boolean; broadcastAttempted?: boolean; privateSpendGranted?: boolean },
): OperationNextAction[] {
  switch (state) {
    case 'created':
      if (kind === 'shield') {
        return options?.hasApproval
          ? ['approve', 'cancel', 'refresh']
          : ['authorize', 'cancel', 'refresh']
      }
      return options?.privateSpendGranted
        ? ['prove', 'cancel', 'refresh']
        : ['authorize', 'cancel', 'refresh']

    case 'approvalRequired':
      return ['approve', 'cancel', 'refresh']

    case 'approving':
      return ['cancel', 'refresh']

    case 'proving':
      return ['cancel', 'refresh']

    case 'awaitingAuthorization':
      return ['authorize', 'cancel', 'refresh']

    case 'ready':
      return ['submit', 'cancel', 'refresh']

    case 'submitting':
      return ['refresh']

    case 'uncertain':
      return ['refresh']

    case 'pending':
      return ['refresh']

    case 'completed':
      return ['refresh']

    case 'reviewRequired':
      return options?.broadcastAttempted
        ? ['refresh']
        : ['cancel', 'review', 'refresh']

    case 'cancelling':
      return ['refresh']

    case 'cancelled':
      return ['refresh']

    case 'failed':
      return ['refresh']

    case 'reversed':
      return ['refresh']
  }
}

export function getOperationScope(record: Pick<MockOperationRecord | Operation, 'quote'>): Scope {
  return {
    walletId: record.quote.intent.scope.walletId,
    chainId: record.quote.intent.scope.chainId,
  }
}

export function mapReservationsToValues(
  operationId: Id,
  scope: Scope,
  reservations: readonly MockReservationRecord[],
): Value[] {
  return reservations
    .filter(
      res =>
        res.operationId === operationId &&
        res.walletId === scope.walletId &&
        res.chainId === scope.chainId,
    )
    .map(res => ({
      chainId: scope.chainId,
      assetId: res.assetId,
      units: res.units,
    }))
}

export function createOperationRecord(params: CreateOperationRecordParams): MockOperationRecord {
  const initialState: OpState =
    params.state ??
    (params.quote.intent.kind === 'shield' && params.quote.approval !== undefined
      ? 'approvalRequired'
      : 'created')

  const resolvedAuth = normalizeAuthorization(
    params.authorization ?? defaultAuthorizationForOperation(params.quote, initialState),
  )

  const allowedNext =
    params.allowedNext !== undefined
      ? [...params.allowedNext]
      : defaultAllowedNextForState(params.quote.intent.kind, initialState, {
          hasApproval: params.quote.approval !== undefined,
          privateSpendGranted: resolvedAuth.privateSpend === 'granted',
          ...(params.broadcastAttempted !== undefined
            ? { broadcastAttempted: params.broadcastAttempted }
            : {}),
        })

  return {
    operationId: params.operationId,
    quote: structuredClone(params.quote),
    state: initialState,
    allowedNext,
    authorization: resolvedAuth,
    reserved: params.reserved ? params.reserved.map(val => structuredClone(val)) : [],
    ...(params.expectedChange !== undefined
      ? { expectedChange: params.expectedChange.map(val => structuredClone(val)) }
      : {}),
    ...(params.proofCount !== undefined ? { proofCount: params.proofCount } : {}),
    transactionIds: params.transactionIds ? deduplicateIds(params.transactionIds) : [],
    ...(params.progress !== undefined ? { progress: normalizeProgress(params.progress) } : {}),
    updatedAt: params.nowUtc,
    revision: params.revision ?? 1n,
    ...(params.creationKey !== undefined ? { creationKey: params.creationKey } : {}),
    ...(params.broadcastAttempted !== undefined
      ? { broadcastAttempted: params.broadcastAttempted }
      : {}),
  }
}

export function updateOperationRecord(
  record: MockOperationRecord,
  patch: UpdateOperationRecordPatch,
  nowUtc: Utc,
): MockOperationRecord {
  const nextState = patch.state ?? record.state
  const nextBroadcastAttempted =
    patch.broadcastAttempted !== undefined ? patch.broadcastAttempted : record.broadcastAttempted

  const nextAuth = normalizeAuthorization(patch.authorization ?? record.authorization)

  const nextAllowed =
    patch.allowedNext !== undefined
      ? [...patch.allowedNext]
      : patch.state !== undefined
        ? defaultAllowedNextForState(record.quote.intent.kind, nextState, {
            hasApproval: record.quote.approval !== undefined,
            privateSpendGranted: nextAuth.privateSpend === 'granted',
            ...(nextBroadcastAttempted !== undefined
              ? { broadcastAttempted: nextBroadcastAttempted }
              : {}),
          })
        : [...record.allowedNext]

  const nextRevision =
    patch.revision !== undefined && patch.revision > record.revision
      ? patch.revision
      : record.revision + 1n

  const nextProgress = patch.clearProgress
    ? undefined
    : patch.progress !== undefined
      ? normalizeProgress(patch.progress)
      : record.progress !== undefined
        ? normalizeProgress(record.progress)
        : undefined

  const nextExpectedChange = patch.clearExpectedChange
    ? undefined
    : patch.expectedChange !== undefined
      ? patch.expectedChange.map(val => structuredClone(val))
      : record.expectedChange !== undefined
        ? record.expectedChange.map(val => structuredClone(val))
        : undefined

  const nextProofCount = patch.proofCount ?? record.proofCount

  return {
    operationId: record.operationId,
    quote: structuredClone(record.quote),
    state: nextState,
    allowedNext: nextAllowed,
    authorization: nextAuth,
    reserved:
      patch.reserved !== undefined
        ? patch.reserved.map(val => structuredClone(val))
        : record.reserved.map(val => structuredClone(val)),
    ...(nextExpectedChange !== undefined ? { expectedChange: nextExpectedChange } : {}),
    ...(nextProofCount !== undefined ? { proofCount: nextProofCount } : {}),
    transactionIds:
      patch.transactionIds !== undefined
        ? deduplicateIds(patch.transactionIds)
        : [...record.transactionIds],
    ...(nextProgress !== undefined ? { progress: nextProgress } : {}),
    updatedAt: nowUtc,
    revision: nextRevision,
    ...(record.creationKey !== undefined ? { creationKey: record.creationKey } : {}),
    ...(nextBroadcastAttempted !== undefined ? { broadcastAttempted: nextBroadcastAttempted } : {}),
  }
}

export function attachTransactionToOperation(
  record: MockOperationRecord,
  transactionId: Id,
  nowUtc: Utc,
): MockOperationRecord {
  if (record.transactionIds.includes(transactionId)) {
    return structuredClone(record)
  }
  return updateOperationRecord(
    record,
    { transactionIds: [...record.transactionIds, transactionId] },
    nowUtc,
  )
}

export function toOperationSnapshot(record: MockOperationRecord): Operation {
  return {
    operationId: record.operationId,
    quote: structuredClone(record.quote),
    state: record.state,
    allowedNext: [...record.allowedNext],
    authorization: normalizeAuthorization(record.authorization),
    reserved: record.reserved.map(val => structuredClone(val)),
    ...(record.expectedChange !== undefined
      ? { expectedChange: record.expectedChange.map(val => structuredClone(val)) }
      : {}),
    ...(record.proofCount !== undefined ? { proofCount: record.proofCount } : {}),
    transactionIds: [...record.transactionIds],
    ...(record.progress !== undefined ? { progress: normalizeProgress(record.progress) } : {}),
    updatedAt: record.updatedAt,
    revision: record.revision.toString() as UInt,
  }
}

export function fromOperationSnapshot(
  snapshot: Operation,
  extras?: { creationKey?: Id; broadcastAttempted?: boolean },
): MockOperationRecord {
  if (!isCanonicalUInt(snapshot.revision)) {
    throw new Error('Operation revision must be a canonical unsigned integer string.')
  }
  return {
    operationId: snapshot.operationId,
    quote: structuredClone(snapshot.quote),
    state: snapshot.state,
    allowedNext: [...snapshot.allowedNext],
    authorization: normalizeAuthorization(snapshot.authorization),
    reserved: snapshot.reserved.map(val => structuredClone(val)),
    ...(snapshot.expectedChange !== undefined
      ? { expectedChange: snapshot.expectedChange.map(val => structuredClone(val)) }
      : {}),
    ...(snapshot.proofCount !== undefined ? { proofCount: snapshot.proofCount } : {}),
    transactionIds: deduplicateIds(snapshot.transactionIds),
    ...(snapshot.progress !== undefined ? { progress: normalizeProgress(snapshot.progress) } : {}),
    updatedAt: snapshot.updatedAt,
    revision: BigInt(snapshot.revision),
    ...(extras?.creationKey !== undefined ? { creationKey: extras.creationKey } : {}),
    ...(extras?.broadcastAttempted !== undefined
      ? { broadcastAttempted: extras.broadcastAttempted }
      : {}),
  }
}

export function validateOperationSnapshot(op: Operation): boolean {
  if (
    !isCanonicalId(op.operationId) ||
    !isCanonicalUInt(op.revision) ||
    !isValidUtc(op.updatedAt)
  ) {
    return false
  }
  const expectedChainId = op.quote.intent.scope.chainId
  for (const val of op.reserved) {
    if (
      val.chainId !== expectedChainId ||
      !isCanonicalId(val.assetId) ||
      !isCanonicalUInt(val.units)
    ) {
      return false
    }
  }
  if (op.expectedChange !== undefined) {
    for (const val of op.expectedChange) {
      if (
        val.chainId !== expectedChainId ||
        !isCanonicalId(val.assetId) ||
        !isCanonicalUInt(val.units)
      ) {
        return false
      }
    }
  }
  if (op.proofCount !== undefined && !isCanonicalUInt(op.proofCount)) {
    return false
  }
  if (op.progress !== undefined) {
    if (!isCanonicalUInt(op.progress.sequence)) return false
    if (
      op.progress.percent !== undefined &&
      (!Number.isInteger(op.progress.percent) ||
        op.progress.percent < 0 ||
        op.progress.percent > 100)
    ) {
      return false
    }
  }
  return true
}
