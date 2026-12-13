import type {
  Approval,
  Id,
  Intent,
  Method,
  NetworkStatus,
  Positive,
  Private,
  ProofRequirement,
  Public,
  Quote,
  Resource,
  SafeError,
  Scope,
  UInt,
  Utc,
  Value,
} from '../client'
import { SAMPLE_GAS_ASSET_ID } from './fixtures/holdings'

const ID_PATTERN = /^\S+$/
const CANONICAL_UINT_PATTERN = /^(0|[1-9][0-9]*)$/
const POSITIVE_UINT_PATTERN = /^[1-9][0-9]*$/
const UTC_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$/

export const DEFAULT_QUOTE_TTL_SECONDS = 300
export const DEFAULT_SHIELD_GAS_FEE_UNITS: UInt = '210000000000000'
export const DEFAULT_APPROVAL_GAS_FEE_UNITS: UInt = '100000000000000'
export const DEFAULT_SELF_RELAY_GAS_FEE_UNITS: UInt = '300000000000000'
export const DEFAULT_BROADCASTER_FEE_CAP_UNITS: UInt = '1000'

export const SAMPLE_TRANSFER_PROOF_RESOURCE: ProofRequirement = Object.freeze({
  resourceId: 'sample-transfer-circuit',
  version: 'v1',
})

export const SAMPLE_UNSHIELD_PROOF_RESOURCE: ProofRequirement = Object.freeze({
  resourceId: 'sample-unshield-circuit',
  version: 'v1',
})

export type QuoteFeeItem = Quote['fees'][number]

export interface MockQuoteRecord {
  assetDecimals?: UInt
  quoteId: Id
  quote: Quote
  createdAtUtc: Utc
  expiresAtMs: number
  configFingerprint?: string
}

export interface CreateQuoteRecordParams {
  quoteId: Id
  intent: Intent
  nowMs: number
  ttlSeconds?: number
  /** Current spender allowance in base units (used for Shield approval terms when approval override is absent) */
  currentAllowance?: UInt
  /** Common network proof requirements from NetworkStatus.proofResources */
  commonProofResources?: readonly ProofRequirement[]
  /** Additional operation-specific proof requirements (defaults to per-kind private-spend resource) */
  additionalProofResources?: readonly ProofRequirement[]
  /** Optional explicit itemized fees override */
  fees?: readonly QuoteFeeItem[]
  /** Optional explicit approval terms override */
  approval?: Approval
  /** Optional explicit gas asset ID override (defaults to SAMPLE_GAS_ASSET_ID) */
  gasAssetId?: Id
  /** Optional network configuration fingerprint captured at quote time */
  configFingerprint?: string
}

export interface QuoteStoreContext {
  readonly quotes: Map<Id, MockQuoteRecord>
}

export function isCanonicalId(value: unknown): value is Id {
  return typeof value === 'string' && value.length > 0 && ID_PATTERN.test(value)
}

export function isCanonicalUInt(value: unknown): value is UInt {
  return typeof value === 'string' && CANONICAL_UINT_PATTERN.test(value)
}

export function isPositiveUInt(value: unknown): value is Positive {
  return typeof value === 'string' && POSITIVE_UINT_PATTERN.test(value)
}

export function isValidUtc(value: unknown): value is Utc {
  return typeof value === 'string' && UTC_PATTERN.test(value) && Number.isFinite(Date.parse(value))
}

function isSupportedMethod(value: unknown): value is Method {
  return value === 'broadcaster' || value === 'selfRelay'
}

export function validatePublicAddress(address: Public, expectedChainId: UInt): SafeError | null {
  if (
    address.kind !== 'public' ||
    !isCanonicalUInt(address.chainId) ||
    !isCanonicalId(address.value) ||
    address.chainId !== expectedChainId
  ) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  return null
}

export function validatePrivateAddress(address: Private, expectedChainId: UInt): SafeError | null {
  if (
    address.kind !== 'private' ||
    !isCanonicalUInt(address.chainId) ||
    !isCanonicalId(address.value) ||
    address.chainId !== expectedChainId
  ) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  return null
}

/**
 * Validates intent structure, canonical positive units, tagged destinations,
 * chain binding, and flow-specific fields (account/spender for Shield, method for Transfer/Unshield).
 */
export function validateIntent(intent: Intent): SafeError | null {
  if (
    !isCanonicalId(intent.scope.walletId) ||
    !isCanonicalUInt(intent.scope.chainId) ||
    !isCanonicalId(intent.assetId) ||
    !isPositiveUInt(intent.units)
  ) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  switch (intent.kind) {
    case 'shield': {
      if (!isCanonicalId(intent.accountId)) {
        return { code: 'invalid', message: 'checkInput', retry: 'never' }
      }
      const destErr = validatePrivateAddress(intent.destination, intent.scope.chainId)
      if (destErr) return destErr
      const spenderErr = validatePublicAddress(intent.spender, intent.scope.chainId)
      if (spenderErr) return spenderErr
      return null
    }

    case 'transfer': {
      if (!isSupportedMethod(intent.method)) {
        return { code: 'invalid', message: 'checkInput', retry: 'never' }
      }
      return validatePrivateAddress(intent.destination, intent.scope.chainId)
    }

    case 'unshield': {
      if (!isSupportedMethod(intent.method)) {
        return { code: 'invalid', message: 'checkInput', retry: 'never' }
      }
      return validatePublicAddress(intent.destination, intent.scope.chainId)
    }
  }
}

export function additionalProofResourcesForIntent(intent: Intent): readonly ProofRequirement[] {
  switch (intent.kind) {
    case 'shield':
      return []
    case 'transfer':
      return [SAMPLE_TRANSFER_PROOF_RESOURCE]
    case 'unshield':
      return [SAMPLE_UNSHIELD_PROOF_RESOURCE]
  }
}

/**
 * Binds common network proof requirements and operation-specific requirements
 * to the intent scope with deterministic deduplication.
 */
export function buildScopedResources(
  scope: Scope,
  commonRequirements: readonly ProofRequirement[],
  additionalRequirements: readonly ProofRequirement[] = [],
): Resource[] {
  const seen = new Set<string>()
  const out: Resource[] = []

  for (const req of [...commonRequirements, ...additionalRequirements]) {
    const key = `${req.resourceId}::${req.version}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      scope: { walletId: scope.walletId, chainId: scope.chainId },
      resourceId: req.resourceId,
      version: req.version,
    })
  }

  return out
}

/**
 * Computes conditional Shield approval terms only when current allowance
 * for the confirmed account/spender/asset is strictly less than intent.units.
 */
export function buildShieldApprovalTerms(
  intent: Extract<Intent, { kind: 'shield' }>,
  currentAllowance: UInt,
): Approval | undefined {
  if (!isCanonicalUInt(currentAllowance) || !isPositiveUInt(intent.units)) {
    return undefined
  }
  if (BigInt(currentAllowance) >= BigInt(intent.units)) {
    return undefined
  }
  return {
    accountId: intent.accountId,
    spender: {
      kind: 'public',
      chainId: intent.spender.chainId,
      value: intent.spender.value,
    },
    assetId: intent.assetId,
    units: intent.units,
  }
}

export function defaultFeesForIntent(
  intent: Intent,
  options: { needsApproval: boolean; gasAssetId?: Id },
): QuoteFeeItem[] {
  const chainId = intent.scope.chainId
  const gasAssetId = options.gasAssetId ?? SAMPLE_GAS_ASSET_ID

  if (intent.kind === 'shield') {
    const fees: QuoteFeeItem[] = [
      {
        category: 'gas',
        value: { chainId, assetId: gasAssetId, units: DEFAULT_SHIELD_GAS_FEE_UNITS },
      },
    ]
    if (options.needsApproval) {
      fees.push({
        category: 'approval',
        value: { chainId, assetId: gasAssetId, units: DEFAULT_APPROVAL_GAS_FEE_UNITS },
      })
    }
    return fees
  }

  if (intent.method === 'broadcaster') {
    const amount = BigInt(intent.units)
    const cap = BigInt(DEFAULT_BROADCASTER_FEE_CAP_UNITS)
    const submissionUnits = amount > 1n ? (amount > cap ? cap : amount - 1n) : 0n
    return [
      {
        category: 'submission',
        value: {
          chainId,
          assetId: intent.assetId,
          units: submissionUnits.toString(),
        },
      },
    ]
  }

  return [
    {
      category: 'gas',
      value: { chainId, assetId: gasAssetId, units: DEFAULT_SELF_RELAY_GAS_FEE_UNITS },
    },
  ]
}

/**
 * Computes exact net proceeds in canonical unsigned base units using BigInt arithmetic.
 * Same-asset fees reduce net proceeds; distinct fee assets (e.g., gas) are reviewed separately.
 */
export function computeNetProceeds(intent: Intent, fees: readonly QuoteFeeItem[]): Value | SafeError {
  if (!isPositiveUInt(intent.units)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  let sameAssetFees = 0n
  for (const fee of fees) {
    if (
      fee.value.chainId !== intent.scope.chainId ||
      !isCanonicalId(fee.value.assetId) ||
      !isCanonicalUInt(fee.value.units)
    ) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
    if (fee.value.assetId === intent.assetId) {
      sameAssetFees += BigInt(fee.value.units)
    }
  }

  const gross = BigInt(intent.units)
  if (sameAssetFees > gross) {
    return { code: 'insufficient', message: 'checkInput', retry: 'never' }
  }

  return {
    chainId: intent.scope.chainId,
    assetId: intent.assetId,
    units: (gross - sameAssetFees).toString(),
  }
}

export function buildNetworkConfigFingerprint(status: NetworkStatus): string {
  if (!status.available) {
    return JSON.stringify({ chainId: status.chainId, available: false })
  }
  const sortedProofs = [...status.proofResources]
    .map(req => `${req.resourceId}@${req.version}`)
    .sort()
  return JSON.stringify({
    chainId: status.chainId,
    available: true,
    shieldSpender: status.shieldSpender
      ? `${status.shieldSpender.chainId}:${status.shieldSpender.value}`
      : null,
    proofResources: sortedProofs,
  })
}

export function createQuoteRecord(params: CreateQuoteRecordParams): MockQuoteRecord | SafeError {
  if (!isCanonicalId(params.quoteId) || !Number.isFinite(params.nowMs)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  const intentErr = validateIntent(params.intent)
  if (intentErr) return intentErr

  const ttlSeconds = params.ttlSeconds ?? DEFAULT_QUOTE_TTL_SECONDS
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  const createdAtUtc = new Date(params.nowMs).toISOString()
  const expiresAtMs = params.nowMs + Math.round(ttlSeconds * 1000)
  const expiresAt = new Date(expiresAtMs).toISOString()

  let approval: Approval | undefined = params.approval
  if (approval === undefined && params.intent.kind === 'shield' && params.currentAllowance !== undefined) {
    approval = buildShieldApprovalTerms(params.intent, params.currentAllowance)
  }

  if (approval !== undefined) {
    if (
      params.intent.kind !== 'shield' ||
      approval.accountId !== params.intent.accountId ||
      approval.assetId !== params.intent.assetId ||
      approval.spender.kind !== 'public' ||
      approval.spender.chainId !== params.intent.scope.chainId ||
      approval.spender.value !== params.intent.spender.value ||
      !isPositiveUInt(approval.units)
    ) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
  }

  const fees: QuoteFeeItem[] =
    params.fees !== undefined
      ? params.fees.map(fee => ({
          category: fee.category,
          value: {
            chainId: fee.value.chainId,
            assetId: fee.value.assetId,
            units: fee.value.units,
          },
        }))
      : defaultFeesForIntent(params.intent, {
          needsApproval: approval !== undefined,
          ...(params.gasAssetId !== undefined ? { gasAssetId: params.gasAssetId } : {}),
        })

  const net = computeNetProceeds(params.intent, fees)
  if ('code' in net) {
    return net
  }

  const resources =
    params.intent.kind === 'shield'
      ? buildScopedResources(params.intent.scope, [], params.additionalProofResources ?? [])
      : buildScopedResources(
          params.intent.scope,
          params.commonProofResources ?? [],
          params.additionalProofResources ?? additionalProofResourcesForIntent(params.intent),
        )

  const quote: Quote = {
    quoteId: params.quoteId,
    intent: structuredClone(params.intent),
    expiresAt,
    fees,
    net,
    ...(approval !== undefined ? { approval: structuredClone(approval) } : {}),
    resources,
  }

  return {
    quoteId: params.quoteId,
    quote,
    createdAtUtc,
    expiresAtMs,
    ...(params.configFingerprint !== undefined ? { configFingerprint: params.configFingerprint } : {}),
  }
}

export function isQuoteExpired(quote: Quote, nowMs: number): boolean {
  if (!isValidUtc(quote.expiresAt)) return true
  const expiresAtMs = Date.parse(quote.expiresAt)
  return !Number.isFinite(expiresAtMs) || nowMs >= expiresAtMs
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key]
      if (entry !== undefined) {
        out[key] = canonicalize(entry)
      }
    }
    return out
  }
  return value
}

export function areIntentsEqual(a: Intent, b: Intent): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b))
}

export function areQuotesEqual(a: Quote, b: Quote): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b))
}

export function storeQuoteInStore(store: QuoteStoreContext, record: MockQuoteRecord): void {
  store.quotes.set(record.quoteId, structuredClone(record))
}

export function getQuoteFromStore(store: QuoteStoreContext, quoteId: Id): MockQuoteRecord | undefined {
  const found = store.quotes.get(quoteId)
  return found ? structuredClone(found) : undefined
}
