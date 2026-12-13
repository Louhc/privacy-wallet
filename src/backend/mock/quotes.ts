import type {
  AmountMode,
  Approval,
  BroadcasterTerms,
  Destination,
  FundingSource,
  GasTerms,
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
  SenderVisibility,
  SourceDebit,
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
export const DEFAULT_SHIELD_GAS_CEILING_UNITS: UInt = '300000000000000'
export const DEFAULT_APPROVAL_GAS_FEE_UNITS: UInt = '100000000000000'
export const DEFAULT_APPROVAL_GAS_CEILING_UNITS: UInt = '150000000000000'
export const DEFAULT_SELF_RELAY_GAS_FEE_UNITS: UInt = '300000000000000'
export const DEFAULT_SELF_RELAY_GAS_CEILING_UNITS: UInt = '450000000000000'
export const DEFAULT_BROADCASTER_FEE_CAP_UNITS: UInt = '1000'
export const DEFAULT_BROADCASTER_MIXED_FEE_UNITS: UInt = '500000000000000'

export const DEFAULT_SAMPLE_BROADCASTER_ID: Id = 'sample-broadcaster-1'
export const DEFAULT_SAMPLE_BROADCASTER_FEE_RECIPIENT: Destination = Object.freeze({
  kind: 'private',
  applicability: 'universal',
  value: 'sample-priv-addr-broadcaster',
})

export const SAMPLE_TRANSFER_PROOF_RESOURCE: ProofRequirement = Object.freeze({
  resourceId: 'sample-transfer-circuit',
  version: 'v1',
})

export const SAMPLE_UNSHIELD_PROOF_RESOURCE: ProofRequirement = Object.freeze({
  resourceId: 'sample-unshield-circuit',
  version: 'v1',
})

export type QuoteFeeItem = Quote['fees'][number]

export interface MockBroadcasterConfig {
  broadcasterId: Id
  feeRecipient: Destination
  feeUnitsByAsset?: Record<Id, UInt>
}

export function defaultBroadcasterConfig(): MockBroadcasterConfig {
  return {
    broadcasterId: DEFAULT_SAMPLE_BROADCASTER_ID,
    feeRecipient: structuredClone(DEFAULT_SAMPLE_BROADCASTER_FEE_RECIPIENT),
  }
}

export interface MockQuoteRecord {
  assetDecimals?: UInt
  assetContract?: Public
  feeAssetDecimals?: UInt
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
  /** Current network deployment bound into the quote */
  deploymentId?: Id
  /** Public account responsible for gas, when the selected method uses one */
  gasAccountId?: Id
  /** Whether the active wallet owns the private beneficiary destination (Shield) */
  beneficiary?: 'self' | 'external'
  /** Explicit sender visibility for Transfer quotes */
  senderVisibility?: SenderVisibility
  /** Explicit broadcaster terms override for Broadcaster quotes */
  broadcaster?: BroadcasterTerms
  /** Active network broadcaster configuration used when building Broadcaster quotes */
  broadcasterConfig?: MockBroadcasterConfig
  /** Optional explicit gas estimate vs ceiling override */
  gasTerms?: GasTerms
  /** Common network proof requirements from NetworkStatus.proofResources */
  commonProofResources?: readonly ProofRequirement[]
  /** Additional operation-specific proof requirements (defaults to per-kind private-spend resource) */
  additionalProofResources?: readonly ProofRequirement[]
  /** Optional explicit itemized fees override */
  fees?: readonly QuoteFeeItem[]
  /** Optional explicit whole-input hold preview */
  estimatedHolds?: readonly Value[]
  /** Optional explicit expected change preview */
  expectedChange?: readonly Value[]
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

export interface AggregatedSourceDebit {
  source: FundingSource
  chainId: UInt
  assetId: Id
  units: bigint
  maxUnits: bigint
  hasCeiling: boolean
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

function isValidAmountMode(value: unknown): value is AmountMode {
  return value === 'fundingTotal' || value === 'recipientNet'
}

function isValidSenderVisibility(value: unknown): value is SenderVisibility {
  return value === 'hidden' || value === 'disclosed'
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
    !isCanonicalId(address.value) ||
    (address.applicability !== 'universal' && address.applicability !== 'restricted') ||
    (address.applicability === 'restricted' &&
      (!isCanonicalUInt(address.chainId) || address.chainId !== expectedChainId))
  ) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  return null
}

export function validateDestination(destination: Destination, expectedChainId: UInt): SafeError | null {
  return destination.kind === 'public'
    ? validatePublicAddress(destination, expectedChainId)
    : validatePrivateAddress(destination, expectedChainId)
}

/**
 * Determines whether a wallet owns a private destination on `chainId`.
 * Ownership compares the canonical private address value across compatible addresses.
 */
export function doesWalletOwnPrivateAddress(
  addresses: readonly Private[],
  destination: Private,
  chainId: UInt,
): boolean {
  if (validatePrivateAddress(destination, chainId) !== null) return false
  return addresses.some(
    addr =>
      addr.value === destination.value &&
      (addr.applicability === 'universal' || addr.chainId === chainId),
  )
}

/**
 * Validates intent structure, canonical positive units, tagged destinations,
 * chain binding, and flow-specific fields (account/spender for Shield, method/fee/visibility for Transfer/Unshield).
 */
export function validateIntent(intent: Intent): SafeError | null {
  if (
    !isCanonicalId(intent.scope.walletId) ||
    !isCanonicalUInt(intent.scope.chainId) ||
    !isCanonicalId(intent.assetId) ||
    !isPositiveUInt(intent.units) ||
    (intent.amountMode !== undefined && !isValidAmountMode(intent.amountMode))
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
      if (
        !isSupportedMethod(intent.method) ||
        (intent.feeAssetId !== undefined && !isCanonicalId(intent.feeAssetId)) ||
        (intent.accountId !== undefined && !isCanonicalId(intent.accountId)) ||
        (intent.senderVisibility !== undefined && !isValidSenderVisibility(intent.senderVisibility))
      ) {
        return { code: 'invalid', message: 'checkInput', retry: 'never' }
      }
      return validatePrivateAddress(intent.destination, intent.scope.chainId)
    }

    case 'unshield': {
      if (
        !isSupportedMethod(intent.method) ||
        (intent.feeAssetId !== undefined && !isCanonicalId(intent.feeAssetId)) ||
        (intent.accountId !== undefined && !isCanonicalId(intent.accountId))
      ) {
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

function defaultCeilingForGas(estimatedUnits: UInt, fallbackCeiling: UInt): UInt {
  const est = BigInt(estimatedUnits)
  const fallback = BigInt(fallbackCeiling)
  if (fallback > est) return fallback.toString()
  if (est === 0n) return '0'
  return (est + (est / 2n > 0n ? est / 2n : 1n)).toString()
}

export function defaultFeesForIntent(
  intent: Intent,
  options: {
    needsApproval: boolean
    gasAssetId?: Id
    gasAccountId?: Id
    broadcaster?: BroadcasterTerms
    broadcasterConfig?: MockBroadcasterConfig
  },
): QuoteFeeItem[] {
  const chainId = intent.scope.chainId
  const gasAssetId = options.gasAssetId ?? SAMPLE_GAS_ASSET_ID
  const gasAccountId = options.gasAccountId ?? (intent.kind === 'shield' ? intent.accountId : intent.accountId)
  const gasPayer: QuoteFeeItem['payer'] = gasAccountId !== undefined
    ? { kind: 'publicAccount', accountId: gasAccountId }
    : { kind: 'privateBalance' }

  if (intent.kind === 'shield') {
    const fees: QuoteFeeItem[] = [
      {
        category: 'gas',
        value: { chainId, assetId: gasAssetId, units: DEFAULT_SHIELD_GAS_FEE_UNITS },
        payer: gasPayer,
        treatment: 'additional',
      },
    ]
    if (options.needsApproval) {
      fees.push({
        category: 'approval',
        value: { chainId, assetId: gasAssetId, units: DEFAULT_APPROVAL_GAS_FEE_UNITS },
        payer: gasPayer,
        treatment: 'additional',
      })
    }
    return fees
  }

  if (intent.method === 'broadcaster') {
    const feeAssetId = options.broadcaster?.feeAssetId ?? intent.feeAssetId ?? intent.assetId
    const recipient = structuredClone(
      options.broadcaster?.feeRecipient ??
        options.broadcasterConfig?.feeRecipient ??
        DEFAULT_SAMPLE_BROADCASTER_FEE_RECIPIENT,
    )
    const amountMode: AmountMode = intent.amountMode ?? 'fundingTotal'
    const configuredUnits = options.broadcasterConfig?.feeUnitsByAsset?.[feeAssetId]

    if (feeAssetId === intent.assetId && amountMode === 'fundingTotal') {
      const amount = BigInt(intent.units)
      const cap = BigInt(configuredUnits ?? DEFAULT_BROADCASTER_FEE_CAP_UNITS)
      const submissionUnits = amount > 1n ? (amount > cap ? cap : amount - 1n) : 0n
      return [
        {
          category: 'submission',
          value: {
            chainId,
            assetId: feeAssetId,
            units: submissionUnits.toString(),
          },
          payer: { kind: 'privateBalance' },
          treatment: 'included',
          recipient,
        },
      ]
    }

    const additionalUnits =
      configuredUnits ??
      (feeAssetId === intent.assetId ? DEFAULT_BROADCASTER_FEE_CAP_UNITS : DEFAULT_BROADCASTER_MIXED_FEE_UNITS)
    return [
      {
        category: 'submission',
        value: {
          chainId,
          assetId: feeAssetId,
          units: additionalUnits,
        },
        payer: { kind: 'privateBalance' },
        treatment: 'additional',
        recipient,
      },
    ]
  }

  return [
    {
      category: 'gas',
      value: { chainId, assetId: gasAssetId, units: DEFAULT_SELF_RELAY_GAS_FEE_UNITS },
      payer: gasPayer,
      treatment: 'additional',
    },
  ]
}

function validateFeeItem(fee: QuoteFeeItem, expectedChainId: UInt): SafeError | null {
  if (
    fee.value.chainId !== expectedChainId ||
    !isCanonicalId(fee.value.assetId) ||
    !isCanonicalUInt(fee.value.units)
  ) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  if (fee.maxValue !== undefined) {
    if (
      fee.maxValue.chainId !== expectedChainId ||
      fee.maxValue.assetId !== fee.value.assetId ||
      !isCanonicalUInt(fee.maxValue.units) ||
      BigInt(fee.maxValue.units) < BigInt(fee.value.units)
    ) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
  }
  if (fee.payer.kind === 'publicAccount' && !isCanonicalId(fee.payer.accountId)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  if (fee.recipient !== undefined) {
    const recipientErr = validateDestination(fee.recipient, expectedChainId)
    if (recipientErr) return recipientErr
  }
  return null
}

/**
 * Computes exact net proceeds in canonical unsigned base units using BigInt arithmetic.
 * Honors `amountMode` (`fundingTotal` vs `recipientNet`) and `fee.treatment` (`included` vs `additional`),
 * never assuming that token equality implies subtraction from net proceeds.
 */
export function computeNetProceeds(intent: Intent, fees: readonly QuoteFeeItem[]): Value | SafeError {
  if (!isPositiveUInt(intent.units)) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }

  const amountMode: AmountMode = intent.amountMode ?? 'fundingTotal'
  let includedFees = 0n

  for (const fee of fees) {
    const feeErr = validateFeeItem(fee, intent.scope.chainId)
    if (feeErr) return feeErr
    if (fee.treatment === 'included') {
      if (fee.value.assetId !== intent.assetId) {
        return { code: 'invalid', message: 'checkInput', retry: 'never' }
      }
      includedFees += BigInt(fee.value.units)
    }
  }

  const requested = BigInt(intent.units)
  if (amountMode === 'recipientNet') {
    return {
      chainId: intent.scope.chainId,
      assetId: intent.assetId,
      units: requested.toString(),
    }
  }

  if (includedFees > requested) {
    return { code: 'insufficient', message: 'checkInput', retry: 'never' }
  }

  return {
    chainId: intent.scope.chainId,
    assetId: intent.assetId,
    units: (requested - includedFees).toString(),
  }
}

function fundingSourceKey(source: FundingSource): string {
  return source.kind === 'privateBalance' ? 'privateBalance' : `publicAccount:${source.accountId}`
}

function defaultGasTermsForQuote(
  intent: Intent,
  fees: readonly QuoteFeeItem[],
  options: { gasAccountId?: Id; hasApproval: boolean },
): GasTerms | undefined {
  const gasFee = fees.find(fee => fee.category === 'gas' && fee.payer.kind === 'publicAccount')
  if (!gasFee || gasFee.payer.kind !== 'publicAccount') return undefined
  const accountId = options.gasAccountId ?? gasFee.payer.accountId
  const approvalFee = options.hasApproval
    ? fees.find(fee => fee.category === 'approval' && fee.payer.kind === 'publicAccount')
    : undefined
  const fallbackMainCeiling =
    intent.kind === 'shield' ? DEFAULT_SHIELD_GAS_CEILING_UNITS : DEFAULT_SELF_RELAY_GAS_CEILING_UNITS
  const maxGasUnits =
    gasFee.maxValue?.units ?? defaultCeilingForGas(gasFee.value.units, fallbackMainCeiling)
  const gasTerms: GasTerms = {
    accountId,
    estimatedGas: structuredClone(gasFee.value),
    maxGasCeiling: {
      chainId: gasFee.value.chainId,
      assetId: gasFee.value.assetId,
      units: maxGasUnits,
    },
  }
  if (approvalFee) {
    const approvalMaxUnits =
      approvalFee.maxValue?.units ??
      defaultCeilingForGas(approvalFee.value.units, DEFAULT_APPROVAL_GAS_CEILING_UNITS)
    gasTerms.approvalEstimatedGas = structuredClone(approvalFee.value)
    gasTerms.approvalMaxGasCeiling = {
      chainId: approvalFee.value.chainId,
      assetId: approvalFee.value.assetId,
      units: approvalMaxUnits,
    }
  }
  return gasTerms
}

function validateGasTerms(gasTerms: GasTerms, expectedChainId: UInt): SafeError | null {
  if (
    !isCanonicalId(gasTerms.accountId) ||
    gasTerms.estimatedGas.chainId !== expectedChainId ||
    gasTerms.maxGasCeiling.chainId !== expectedChainId ||
    gasTerms.estimatedGas.assetId !== gasTerms.maxGasCeiling.assetId ||
    !isCanonicalUInt(gasTerms.estimatedGas.units) ||
    !isCanonicalUInt(gasTerms.maxGasCeiling.units) ||
    BigInt(gasTerms.maxGasCeiling.units) < BigInt(gasTerms.estimatedGas.units)
  ) {
    return { code: 'invalid', message: 'checkInput', retry: 'never' }
  }
  if (gasTerms.approvalEstimatedGas || gasTerms.approvalMaxGasCeiling) {
    if (
      !gasTerms.approvalEstimatedGas ||
      !gasTerms.approvalMaxGasCeiling ||
      gasTerms.approvalEstimatedGas.chainId !== expectedChainId ||
      gasTerms.approvalMaxGasCeiling.chainId !== expectedChainId ||
      gasTerms.approvalEstimatedGas.assetId !== gasTerms.estimatedGas.assetId ||
      gasTerms.approvalMaxGasCeiling.assetId !== gasTerms.estimatedGas.assetId ||
      !isCanonicalUInt(gasTerms.approvalEstimatedGas.units) ||
      !isCanonicalUInt(gasTerms.approvalMaxGasCeiling.units) ||
      BigInt(gasTerms.approvalMaxGasCeiling.units) < BigInt(gasTerms.approvalEstimatedGas.units)
    ) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
  }
  return null
}

/**
 * Computes exact per-source, per-asset debits without double-charging `included` fees
 * and carrying explicit `maxValue` ceilings whenever gas or fee ceilings exceed estimates.
 */
export function computeSourceDebits(
  intent: Intent,
  fees: readonly QuoteFeeItem[],
  gasTerms?: GasTerms,
): SourceDebit[] {
  const amountMode: AmountMode = intent.amountMode ?? 'fundingTotal'
  const chainId = intent.scope.chainId
  const buckets = new Map<string, AggregatedSourceDebit>()

  function addDebit(source: FundingSource, assetId: Id, units: bigint, maxUnits: bigint, hasCeiling: boolean) {
    const key = `${fundingSourceKey(source)}::${chainId}::${assetId}`
    const existing = buckets.get(key)
    if (existing) {
      existing.units += units
      existing.maxUnits += maxUnits
      existing.hasCeiling = existing.hasCeiling || hasCeiling || maxUnits > units
    } else {
      buckets.set(key, {
        source: structuredClone(source),
        chainId,
        assetId,
        units,
        maxUnits,
        hasCeiling: hasCeiling || maxUnits > units,
      })
    }
  }

  let includedFees = 0n
  for (const fee of fees) {
    if (fee.treatment === 'included') {
      includedFees += BigInt(fee.value.units)
    }
  }

  const primarySource: FundingSource =
    intent.kind === 'shield'
      ? { kind: 'publicAccount', accountId: intent.accountId }
      : { kind: 'privateBalance' }
  const principalUnits =
    amountMode === 'recipientNet' ? BigInt(intent.units) + includedFees : BigInt(intent.units)
  addDebit(primarySource, intent.assetId, principalUnits, principalUnits, false)

  for (const fee of fees) {
    if (fee.treatment !== 'additional') continue
    const baseUnits = BigInt(fee.value.units)
    let ceilingUnits = fee.maxValue !== undefined ? BigInt(fee.maxValue.units) : baseUnits
    let hasCeiling = fee.maxValue !== undefined

    if (gasTerms && fee.payer.kind === 'publicAccount' && fee.payer.accountId === gasTerms.accountId) {
      if (fee.category === 'gas' && fee.value.assetId === gasTerms.maxGasCeiling.assetId) {
        const gasMax = BigInt(gasTerms.maxGasCeiling.units)
        if (gasMax > ceilingUnits) ceilingUnits = gasMax
        hasCeiling = true
      } else if (
        fee.category === 'approval' &&
        gasTerms.approvalMaxGasCeiling &&
        fee.value.assetId === gasTerms.approvalMaxGasCeiling.assetId
      ) {
        const approvalMax = BigInt(gasTerms.approvalMaxGasCeiling.units)
        if (approvalMax > ceilingUnits) ceilingUnits = approvalMax
        hasCeiling = true
      }
    }

    addDebit(fee.payer, fee.value.assetId, baseUnits, ceilingUnits, hasCeiling)
  }

  return [...buckets.values()].map(bucket => ({
    source: bucket.source,
    value: {
      chainId: bucket.chainId,
      assetId: bucket.assetId,
      units: bucket.units.toString(),
    },
    ...(bucket.hasCeiling
      ? {
          maxValue: {
            chainId: bucket.chainId,
            assetId: bucket.assetId,
            units: bucket.maxUnits.toString(),
          },
        }
      : {}),
  }))
}

/**
 * Aggregates a quote's `debits` by `(source, chainId, assetId)`.
 * When `excludeApprovalGas` is true (e.g., at Shield deposit submission after approval),
 * subtracts separate approval gas estimates and ceilings so approval gas is never charged twice.
 */
export function aggregateDebitsBySource(
  quote: Quote,
  options?: { excludeApprovalGas?: boolean },
): AggregatedSourceDebit[] {
  const buckets = new Map<string, AggregatedSourceDebit>()
  for (const debit of quote.debits) {
    const key = `${fundingSourceKey(debit.source)}::${debit.value.chainId}::${debit.value.assetId}`
    const units = BigInt(debit.value.units)
    const maxUnits = debit.maxValue !== undefined ? BigInt(debit.maxValue.units) : units
    const existing = buckets.get(key)
    if (existing) {
      existing.units += units
      existing.maxUnits += maxUnits
      existing.hasCeiling = existing.hasCeiling || debit.maxValue !== undefined || maxUnits > units
    } else {
      buckets.set(key, {
        source: structuredClone(debit.source),
        chainId: debit.value.chainId,
        assetId: debit.value.assetId,
        units,
        maxUnits,
        hasCeiling: debit.maxValue !== undefined || maxUnits > units,
      })
    }
  }

  if (options?.excludeApprovalGas) {
    for (const fee of quote.fees) {
      if (fee.category !== 'approval' || fee.treatment !== 'additional') continue
      const key = `${fundingSourceKey(fee.payer)}::${fee.value.chainId}::${fee.value.assetId}`
      const bucket = buckets.get(key)
      if (!bucket) continue
      const est = BigInt(fee.value.units)
      const ceiling =
        fee.maxValue !== undefined
          ? BigInt(fee.maxValue.units)
          : quote.gasTerms?.approvalMaxGasCeiling?.assetId === fee.value.assetId
            ? BigInt(quote.gasTerms.approvalMaxGasCeiling.units)
            : est
      bucket.units = bucket.units > est ? bucket.units - est : 0n
      bucket.maxUnits = bucket.maxUnits > ceiling ? bucket.maxUnits - ceiling : 0n
    }
  }

  return [...buckets.values()].filter(bucket => bucket.units > 0n || bucket.maxUnits > 0n)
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
    deploymentId: status.deploymentId,
    protocolVersion: status.protocolVersion,
    gasAsset: `${status.gasAsset.chainId}:${status.gasAsset.assetId}:${status.gasAsset.decimals}`,
    shieldSpender: status.shieldSpender
      ? `${status.shieldSpender.chainId}:${status.shieldSpender.value}`
      : null,
    proofResources: sortedProofs,
    methods: [...status.methods].sort(),
    feeAssets: [...status.feeAssets].sort(),
    senderVisibility: status.senderVisibility ? [...status.senderVisibility].sort() : null,
    limits: status.limits ?? null,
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

  let broadcaster: BroadcasterTerms | undefined = params.broadcaster
  if (
    broadcaster === undefined &&
    params.intent.kind !== 'shield' &&
    params.intent.method === 'broadcaster'
  ) {
    const config = params.broadcasterConfig ?? defaultBroadcasterConfig()
    broadcaster = {
      broadcasterId: config.broadcasterId,
      feeRecipient: structuredClone(config.feeRecipient),
      feeAssetId: params.intent.feeAssetId ?? params.intent.assetId,
    }
  }
  if (broadcaster !== undefined) {
    if (
      params.intent.kind === 'shield' ||
      params.intent.method !== 'broadcaster' ||
      !isCanonicalId(broadcaster.broadcasterId) ||
      !isCanonicalId(broadcaster.feeAssetId) ||
      validateDestination(broadcaster.feeRecipient, params.intent.scope.chainId) !== null
    ) {
      return { code: 'invalid', message: 'checkInput', retry: 'never' }
    }
  }

  const fees: QuoteFeeItem[] =
    params.fees !== undefined
      ? params.fees.map(fee => structuredClone(fee))
      : defaultFeesForIntent(params.intent, {
          needsApproval: approval !== undefined,
          ...(params.gasAssetId !== undefined ? { gasAssetId: params.gasAssetId } : {}),
          ...(params.gasAccountId !== undefined ? { gasAccountId: params.gasAccountId } : {}),
          ...(broadcaster !== undefined ? { broadcaster } : {}),
          ...(params.broadcasterConfig !== undefined ? { broadcasterConfig: params.broadcasterConfig } : {}),
        })

  const net = computeNetProceeds(params.intent, fees)
  if ('code' in net) {
    return net
  }

  const gasTerms =
    params.gasTerms !== undefined
      ? structuredClone(params.gasTerms)
      : defaultGasTermsForQuote(params.intent, fees, {
          ...(params.gasAccountId !== undefined ? { gasAccountId: params.gasAccountId } : {}),
          hasApproval: approval !== undefined,
        })
  if (gasTerms !== undefined) {
    const gasErr = validateGasTerms(gasTerms, params.intent.scope.chainId)
    if (gasErr) return gasErr
  }

  const resources =
    params.intent.kind === 'shield'
      ? buildScopedResources(params.intent.scope, [], params.additionalProofResources ?? [])
      : buildScopedResources(
          params.intent.scope,
          params.commonProofResources ?? [],
          params.additionalProofResources ?? additionalProofResourcesForIntent(params.intent),
        )

  const debits = computeSourceDebits(params.intent, fees, gasTerms)
  const senderVisibility =
    params.senderVisibility ??
    (params.intent.kind === 'transfer' ? params.intent.senderVisibility : undefined)

  const quote: Quote = {
    quoteId: params.quoteId,
    deploymentId: params.deploymentId ?? 'sample-railgun-deployment-1001',
    intent: structuredClone(params.intent),
    amountMode: params.intent.amountMode ?? 'fundingTotal',
    ...(params.beneficiary !== undefined ? { beneficiary: params.beneficiary } : {}),
    ...(senderVisibility !== undefined ? { senderVisibility } : {}),
    ...(broadcaster !== undefined ? { broadcaster: structuredClone(broadcaster) } : {}),
    ...(gasTerms !== undefined ? { gasTerms } : {}),
    expiresAt,
    fees,
    debits,
    ...(params.expectedChange !== undefined
      ? { expectedChange: params.expectedChange.map(value => structuredClone(value)) }
      : {}),
    ...(params.estimatedHolds !== undefined
      ? { estimatedHolds: params.estimatedHolds.map(value => structuredClone(value)) }
      : {}),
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
