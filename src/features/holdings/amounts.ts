import type { Positive, UInt } from '../../backend/client'

export const MIN_SUPPORTED_DECIMALS = 0
export const MAX_SUPPORTED_DECIMALS = 18

const CANONICAL_UINT_PATTERN = /^(0|[1-9][0-9]*)$/
const UNSIGNED_DECIMAL_PATTERN = /^[0-9]+(\.[0-9]+)?$/

export type PrecisionErrorReason = 'missing' | 'malformed' | 'unsupportedPrecision'

export type PrecisionValidationResult =
  | { readonly ok: true; readonly decimals: number }
  | { readonly ok: false; readonly reason: PrecisionErrorReason }

export type AmountParseErrorReason =
  | 'missingPrecision'
  | 'malformedPrecision'
  | 'unsupportedPrecision'
  | 'empty'
  | 'signed'
  | 'exponential'
  | 'invalidFormat'
  | 'excessDecimals'
  | 'zero'

export type AmountParseResult =
  | {
      readonly ok: true
      readonly units: Positive
      readonly normalizedDisplay: string
      readonly decimals: number
    }
  | {
      readonly ok: false
      readonly reason: AmountParseErrorReason
    }

export type AmountFormatErrorReason =
  | 'missingPrecision'
  | 'malformedPrecision'
  | 'unsupportedPrecision'
  | 'invalidUnits'

export type AmountFormatResult =
  | { readonly ok: true; readonly display: string }
  | { readonly ok: false; readonly reason: AmountFormatErrorReason }

export interface FormatExactUnitsOptions {
  readonly trimTrailingZeros?: boolean
}

function mapPrecisionError(
  reason: PrecisionErrorReason,
): 'missingPrecision' | 'malformedPrecision' | 'unsupportedPrecision' {
  if (reason === 'missing') return 'missingPrecision'
  if (reason === 'malformed') return 'malformedPrecision'
  return 'unsupportedPrecision'
}

/**
 * Validates `Asset.decimals` strictly before any scaling or exponentiation.
 * The desktop UI supports canonical unsigned integer strings in [0, 18] inclusive.
 * Oversized decimal strings are rejected by string-length check before parsing.
 */
export function validateAssetDecimals(
  decimals: string | undefined | null,
): PrecisionValidationResult {
  if (decimals === undefined || decimals === null || decimals.length === 0) {
    return { ok: false, reason: 'missing' }
  }
  if (!CANONICAL_UINT_PATTERN.test(decimals)) {
    return { ok: false, reason: 'malformed' }
  }
  // Compare magnitude before any power-of-ten scaling: anything with >2 digits exceeds 18.
  if (decimals.length > 2) {
    return { ok: false, reason: 'unsupportedPrecision' }
  }
  const numeric = Number.parseInt(decimals, 10)
  if (numeric < MIN_SUPPORTED_DECIMALS || numeric > MAX_SUPPORTED_DECIMALS) {
    return { ok: false, reason: 'unsupportedPrecision' }
  }
  return { ok: true, decimals: numeric }
}

/**
 * Formats canonical unsigned integer base units into an exact decimal string
 * using pure string slicing without floating-point or power-of-ten number conversion.
 */
export function formatExactUnits(
  units: UInt,
  decimals: string | undefined | null,
  options?: FormatExactUnitsOptions,
): AmountFormatResult {
  const precision = validateAssetDecimals(decimals)
  if (!precision.ok) {
    return { ok: false, reason: mapPrecisionError(precision.reason) }
  }
  if (typeof units !== 'string' || !CANONICAL_UINT_PATTERN.test(units)) {
    return { ok: false, reason: 'invalidUnits' }
  }

  const dec = precision.decimals
  if (dec === 0) {
    return { ok: true, display: units }
  }

  const padded = units.padStart(dec + 1, '0')
  const splitAt = padded.length - dec
  const whole = padded.slice(0, splitAt)
  let frac = padded.slice(splitAt)

  if (options?.trimTrailingZeros !== false) {
    frac = frac.replace(/0+$/, '')
  }

  const display = frac.length > 0 ? `${whole}.${frac}` : whole
  return { ok: true, display }
}

/**
 * Parses a user-entered positive decimal payment amount into canonical unsigned
 * integer base units using pure integer/string math.
 * Rejects missing/unsupported precision before scaling, zero amounts, signs,
 * exponential notation, whitespace, and excess fractional digits.
 */
export function parseExactPaymentAmount(
  input: string,
  decimals: string | undefined | null,
): AmountParseResult {
  const precision = validateAssetDecimals(decimals)
  if (!precision.ok) {
    return { ok: false, reason: mapPrecisionError(precision.reason) }
  }

  if (typeof input !== 'string' || input.trim().length === 0) {
    return { ok: false, reason: 'empty' }
  }
  if (/^[+-]/.test(input)) {
    return { ok: false, reason: 'signed' }
  }
  if (/[eE]/.test(input)) {
    return { ok: false, reason: 'exponential' }
  }
  if (!UNSIGNED_DECIMAL_PATTERN.test(input)) {
    return { ok: false, reason: 'invalidFormat' }
  }

  const dotIndex = input.indexOf('.')
  const wholePart = dotIndex === -1 ? input : input.slice(0, dotIndex)
  const fracPart = dotIndex === -1 ? '' : input.slice(dotIndex + 1)

  const dec = precision.decimals
  if (fracPart.length > dec) {
    return { ok: false, reason: 'excessDecimals' }
  }

  const scaledDigits = wholePart + fracPart.padEnd(dec, '0')
  const unitsBig = BigInt(scaledDigits)
  if (unitsBig === 0n) {
    return { ok: false, reason: 'zero' }
  }

  const units: Positive = unitsBig.toString()
  const formatted = formatExactUnits(units, decimals)
  const normalizedDisplay = formatted.ok ? formatted.display : units

  return {
    ok: true,
    units,
    normalizedDisplay,
    decimals: dec,
  }
}

/**
 * Sums canonical unsigned base-unit strings using BigInt without floating-point conversion.
 */
export function sumExactUnits(values: readonly UInt[]): UInt {
  let total = 0n
  for (const value of values) {
    if (!CANONICAL_UINT_PATTERN.test(value)) {
      throw new Error('Base units must be canonical unsigned decimal integers.')
    }
    total += BigInt(value)
  }
  return total.toString()
}

/**
 * Compares two canonical unsigned base-unit strings using exact BigInt comparison.
 */
export function compareExactUnits(a: UInt, b: UInt): -1 | 0 | 1 {
  if (!CANONICAL_UINT_PATTERN.test(a) || !CANONICAL_UINT_PATTERN.test(b)) {
    throw new Error('Base units must be canonical unsigned decimal integers.')
  }
  const left = BigInt(a)
  const right = BigInt(b)
  if (left < right) return -1
  if (left > right) return 1
  return 0
}
