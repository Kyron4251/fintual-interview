/**
 * Tests for the money helpers (SPEC.md section 4, `money.test.ts`).
 *
 * Every expected value is hand-computed (D45); the comments show the
 * arithmetic so a reviewer can check it without running the code.
 */
import { describe, expect, it } from 'vitest';
import {
  assertPositiveCents,
  assertSafe,
  ceilDiv,
  cleanNoise,
  floorClean,
  floorDiv,
  fromShareUnits,
  toShareUnits,
  valueUnitsToCents,
} from '../src/money.ts';

describe('cleanNoise / floorClean (D24)', () => {
  it('cleanNoise removes floating-point noise beyond 15 significant digits', () => {
    // 0.3 * 1e6 is 299999.99999999994 in binary floating point.
    expect(cleanNoise(0.3 * 1e6)).toBe(300000);
    // 0.1 + 0.2 is 0.30000000000000004.
    expect(cleanNoise(0.1 + 0.2)).toBe(0.3);
  });

  it('floorClean does not drop a whole unit because of noise', () => {
    // A plain Math.floor would give 299999 here.
    expect(floorClean(299999.99999999994)).toBe(300000);
  });

  it('genuine fractions are still floored', () => {
    expect(floorClean(2.5)).toBe(2);
  });
});

describe('floorDiv / ceilDiv: exact integer division (D36, D55)', () => {
  it('returns the quotient when the division is exact', () => {
    expect(floorDiv(10, 5)).toBe(2);
    expect(ceilDiv(10, 5)).toBe(2);
  });

  it('rounds down / up when the division is not exact', () => {
    expect(floorDiv(11, 5)).toBe(2);
    expect(ceilDiv(11, 5)).toBe(3);
  });

  it('is exact on business case 4 (the D55 finding)', () => {
    // 10,000,000,000 value units of excess / 50,000 cents = exactly 200,000 units.
    // The raw float pipeline produced 200000.0000000012 and ceil gave 200,001.
    expect(ceilDiv(10_000_000_000, 50_000)).toBe(200_000);
  });

  it('is exact next to Number.MAX_SAFE_INTEGER', () => {
    // b = 94,906,265 and k = 94,906,263; a = k x b = 9,007,198,946,437,695 (safe).
    // Values computed with BigInt and written here as literals.
    const b = 94_906_265;
    expect(floorDiv(9_007_198_946_437_694, b)).toBe(94_906_262); // a - 1
    expect(ceilDiv(9_007_198_946_437_694, b)).toBe(94_906_263);
    expect(floorDiv(9_007_198_946_437_695, b)).toBe(94_906_263); // a
    expect(ceilDiv(9_007_198_946_437_695, b)).toBe(94_906_263);
    expect(floorDiv(9_007_198_946_437_696, b)).toBe(94_906_263); // a + 1
    expect(ceilDiv(9_007_198_946_437_696, b)).toBe(94_906_264);
  });

  it.each([
    ['a non-integer dividend', 10.5, 5],
    ['a non-integer divisor', 10, 2.5],
    ['a zero divisor', 10, 0],
    ['a negative divisor', 10, -5],
    ['an unsafe dividend', Number.MAX_SAFE_INTEGER + 1, 5],
  ])('rejects %s', (_label, a, b) => {
    expect(() => floorDiv(a, b)).toThrow(/safe integer/i);
    expect(() => ceilDiv(a, b)).toThrow(/safe integer/i);
  });
});

describe('toShareUnits (D24)', () => {
  it('converts noisy decimals exactly at p = 6', () => {
    // 0.3 shares = 300,000 units of 0.000001 shares.
    expect(toShareUnits(0.3, 6)).toBe(300000);
    // 1.000001 shares = 1,000,001 units.
    expect(toShareUnits(1.000001, 6)).toBe(1000001);
  });

  it('truncates decimals beyond the precision, never rounding up', () => {
    // 1.2345678 * 1e6 = 1,234,567.8 -> 1,234,567 (the trailing 0.8 unit is dropped).
    expect(toShareUnits(1.2345678, 6)).toBe(1234567);
    // Whole shares only: 2.9 -> 2.
    expect(toShareUnits(2.9, 0)).toBe(2);
  });

  it('converts exactly just below the 10^15 share-unit limit (D57)', () => {
    // 999,999,999.999999 shares x 1e6 = 999,999,999,999,999 units (15 digits).
    expect(toShareUnits(999_999_999.999999, 6)).toBe(999_999_999_999_999);
  });

  it('throws at or above 10^15 share units instead of altering the integer part (D57)', () => {
    // 1e9 shares x 1e6 = 1e15 units: the limit itself.
    expect(() => toShareUnits(1_000_000_000, 6)).toThrow(/reliable precision range/i);
    // The live-check case: the 15-digit cleanup turned ...456 into ...460 (+4 units).
    expect(() => toShareUnits(1_234_567_890.123456, 6)).toThrow(/reliable precision range/i);
    // Also above the safe integer range: 1e10 x 1e6 = 1e16.
    expect(() => toShareUnits(1e10, 6)).toThrow(/reliable precision range/i);
  });
});

describe('fromShareUnits', () => {
  it('converts share units back to shares', () => {
    expect(fromShareUnits(300000, 6)).toBe(0.3);
    expect(fromShareUnits(4400000, 6)).toBe(4.4);
    expect(fromShareUnits(5, 0)).toBe(5);
  });
});

describe('valueUnitsToCents (D40)', () => {
  // At p = 6, 1 cent = 1,000,000 value units.
  it('rounds half away from zero', () => {
    expect(valueUnitsToCents(500000, 6)).toBe(1); // 0.5 cents -> 1
    expect(valueUnitsToCents(-500000, 6)).toBe(-1); // -0.5 cents -> -1
    expect(valueUnitsToCents(1500000, 6)).toBe(2); // 1.5 cents -> 2
  });

  it('rounds to the nearest cent otherwise', () => {
    expect(valueUnitsToCents(1499999, 6)).toBe(1); // 1.499999 cents -> 1
    expect(valueUnitsToCents(220000000000, 6)).toBe(220000); // $2,200.00
  });

  it('normalizes -0 to 0', () => {
    // -0.3 cents rounds to zero, and it must be +0, not -0.
    expect(Object.is(valueUnitsToCents(-300000, 6), 0)).toBe(true);
  });

  it('is the identity at p = 0 (1 value unit = 1 cent)', () => {
    expect(valueUnitsToCents(48000, 0)).toBe(48000);
  });
});

describe('assertSafe (D15, D35)', () => {
  it('accepts values up to Number.MAX_SAFE_INTEGER, positive or negative', () => {
    expect(() => assertSafe(Number.MAX_SAFE_INTEGER)).not.toThrow();
    expect(() => assertSafe(-Number.MAX_SAFE_INTEGER)).not.toThrow();
  });

  it('throws above Number.MAX_SAFE_INTEGER in absolute value', () => {
    expect(() => assertSafe(Number.MAX_SAFE_INTEGER + 1)).toThrow(/safe integer range/i);
    expect(() => assertSafe(-(Number.MAX_SAFE_INTEGER + 1))).toThrow(/safe integer range/i);
  });
});

describe('assertPositiveCents (D41)', () => {
  it('accepts a positive integer number of cents', () => {
    expect(() => assertPositiveCents(1)).not.toThrow();
    expect(() => assertPositiveCents(50000)).not.toThrow();
  });

  it.each([
    ['non-integer', 1.5],
    ['zero', 0],
    ['negative', -100],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('rejects a %s value', (_label, value) => {
    expect(() => assertPositiveCents(value)).toThrow(/positive integer/i);
  });
});
