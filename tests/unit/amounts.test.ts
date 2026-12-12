import { describe, expect, it } from 'vitest'
import {
  MAX_SUPPORTED_DECIMALS,
  MIN_SUPPORTED_DECIMALS,
  compareExactUnits,
  formatExactUnits,
  parseExactPaymentAmount,
  sumExactUnits,
  validateAssetDecimals,
} from '../../src/features/holdings/amounts'

describe('Exact integer amounts and decimal precision (T042)', () => {
  it('accepts decimal counts 0 through 18 inclusive and rejects 19 and oversized metadata before scaling', () => {
    expect(MIN_SUPPORTED_DECIMALS).toBe(0)
    expect(MAX_SUPPORTED_DECIMALS).toBe(18)

    expect(validateAssetDecimals('0')).toEqual({ ok: true, decimals: 0 })
    expect(validateAssetDecimals('6')).toEqual({ ok: true, decimals: 6 })
    expect(validateAssetDecimals('18')).toEqual({ ok: true, decimals: 18 })

    expect(validateAssetDecimals('19')).toEqual({ ok: false, reason: 'unsupportedPrecision' })
    // Oversized metadata string must fail immediately before any power-of-ten scaling
    expect(
      validateAssetDecimals('9999999999999999999999999999999999999999999999999999999999'),
    ).toEqual({ ok: false, reason: 'unsupportedPrecision' })

    // Missing and malformed precision metadata
    expect(validateAssetDecimals(undefined)).toEqual({ ok: false, reason: 'missing' })
    expect(validateAssetDecimals(null)).toEqual({ ok: false, reason: 'missing' })
    expect(validateAssetDecimals('')).toEqual({ ok: false, reason: 'missing' })
    expect(validateAssetDecimals('06')).toEqual({ ok: false, reason: 'malformed' })
    expect(validateAssetDecimals('-1')).toEqual({ ok: false, reason: 'malformed' })
    expect(validateAssetDecimals('+6')).toEqual({ ok: false, reason: 'malformed' })
    expect(validateAssetDecimals('6.0')).toEqual({ ok: false, reason: 'malformed' })
    expect(validateAssetDecimals('six')).toEqual({ ok: false, reason: 'malformed' })

    // Parsing and formatting must also reject 19 and oversized strings before scaling
    expect(parseExactPaymentAmount('1', '19')).toEqual({
      ok: false,
      reason: 'unsupportedPrecision',
    })
    expect(
      parseExactPaymentAmount(
        '1',
        '9999999999999999999999999999999999999999999999999999999999',
      ),
    ).toEqual({ ok: false, reason: 'unsupportedPrecision' })
    expect(
      formatExactUnits('1', '9999999999999999999999999999999999999999999999999999999999'),
    ).toEqual({ ok: false, reason: 'unsupportedPrecision' })
  })

  it('preserves one base unit and 9007199254740993 exactly across 0, 6, and 18 decimals without floating point', () => {
    // One base unit for 6-decimal SUSD
    expect(formatExactUnits('1', '6')).toEqual({ ok: true, display: '0.000001' })
    expect(parseExactPaymentAmount('0.000001', '6')).toEqual({
      ok: true,
      units: '1',
      normalizedDisplay: '0.000001',
      decimals: 6,
    })

    // One base unit for 18-decimal SETH
    expect(formatExactUnits('1', '18')).toEqual({ ok: true, display: '0.000000000000000001' })
    expect(parseExactPaymentAmount('0.000000000000000001', '18')).toEqual({
      ok: true,
      units: '1',
      normalizedDisplay: '0.000000000000000001',
      decimals: 18,
    })

    // Number.MAX_SAFE_INTEGER + 2 = 9007199254740993 exact round-trip across 0, 6, and 18 decimals
    const unsafeInt = '9007199254740993'

    expect(formatExactUnits(unsafeInt, '0')).toEqual({ ok: true, display: '9007199254740993' })
    expect(parseExactPaymentAmount('9007199254740993', '0')).toEqual({
      ok: true,
      units: unsafeInt,
      normalizedDisplay: '9007199254740993',
      decimals: 0,
    })

    expect(formatExactUnits(unsafeInt, '6')).toEqual({ ok: true, display: '9007199254.740993' })
    expect(parseExactPaymentAmount('9007199254.740993', '6')).toEqual({
      ok: true,
      units: unsafeInt,
      normalizedDisplay: '9007199254.740993',
      decimals: 6,
    })

    expect(formatExactUnits(unsafeInt, '18')).toEqual({
      ok: true,
      display: '0.009007199254740993',
    })
    expect(parseExactPaymentAmount('0.009007199254740993', '18')).toEqual({
      ok: true,
      units: unsafeInt,
      normalizedDisplay: '0.009007199254740993',
      decimals: 18,
    })

    // Very large 18-decimal balance well beyond 64-bit integer range
    const hugeUnits = '123456789012345678901234567890123456'
    const formattedHuge = formatExactUnits(hugeUnits, '18')
    expect(formattedHuge).toEqual({
      ok: true,
      display: '123456789012345678.901234567890123456',
    })
    if (formattedHuge.ok) {
      expect(parseExactPaymentAmount(formattedHuge.display, '18')).toEqual({
        ok: true,
        units: hugeUnits,
        normalizedDisplay: formattedHuge.display,
        decimals: 18,
      })
    }
  })

  it('rejects zero, signs, exponential notation, excess fractional digits, and produces canonical unsigned serialization', () => {
    // Zero payment amounts rejected
    expect(parseExactPaymentAmount('0', '6')).toEqual({ ok: false, reason: 'zero' })
    expect(parseExactPaymentAmount('0.000000', '6')).toEqual({ ok: false, reason: 'zero' })
    expect(parseExactPaymentAmount('000', '0')).toEqual({ ok: false, reason: 'zero' })

    // Signs rejected
    expect(parseExactPaymentAmount('-1', '6')).toEqual({ ok: false, reason: 'signed' })
    expect(parseExactPaymentAmount('+1', '6')).toEqual({ ok: false, reason: 'signed' })

    // Exponential notation rejected
    expect(parseExactPaymentAmount('1e6', '6')).toEqual({ ok: false, reason: 'exponential' })
    expect(parseExactPaymentAmount('1E-6', '6')).toEqual({ ok: false, reason: 'exponential' })

    // Excess fractional digits rejected without rounding
    expect(parseExactPaymentAmount('1.0000001', '6')).toEqual({
      ok: false,
      reason: 'excessDecimals',
    })
    expect(parseExactPaymentAmount('1.0000000', '6')).toEqual({
      ok: false,
      reason: 'excessDecimals',
    })
    expect(parseExactPaymentAmount('1.0', '0')).toEqual({
      ok: false,
      reason: 'excessDecimals',
    })
    expect(parseExactPaymentAmount('0.0000000000000000001', '18')).toEqual({
      ok: false,
      reason: 'excessDecimals',
    })

    // Empty / whitespace / malformed formats rejected
    expect(parseExactPaymentAmount('', '6')).toEqual({ ok: false, reason: 'empty' })
    expect(parseExactPaymentAmount('   ', '6')).toEqual({ ok: false, reason: 'empty' })
    expect(parseExactPaymentAmount('.5', '6')).toEqual({ ok: false, reason: 'invalidFormat' })
    expect(parseExactPaymentAmount('5.', '6')).toEqual({ ok: false, reason: 'invalidFormat' })
    expect(parseExactPaymentAmount('1,000', '6')).toEqual({ ok: false, reason: 'invalidFormat' })
    expect(parseExactPaymentAmount(' 1 ', '6')).toEqual({ ok: false, reason: 'invalidFormat' })

    // Canonical unsigned serialization strips leading zeros
    expect(parseExactPaymentAmount('0001.500', '6')).toEqual({
      ok: true,
      units: '1500000',
      normalizedDisplay: '1.5',
      decimals: 6,
    })

    // Zero balance formatting is valid for display
    expect(formatExactUnits('0', '6')).toEqual({ ok: true, display: '0' })
    expect(formatExactUnits('0', '6', { trimTrailingZeros: false })).toEqual({
      ok: true,
      display: '0.000000',
    })

    // Exact BigInt helpers
    expect(sumExactUnits(['6000000', '2000000', '1000000', '1000000'])).toBe('10000000')
    expect(compareExactUnits('9007199254740993', '9007199254740992')).toBe(1)
    expect(compareExactUnits('6000000', '7000000')).toBe(-1)
    expect(compareExactUnits('0', '0')).toBe(0)
  })
})
