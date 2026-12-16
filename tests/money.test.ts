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
  ceilClean,
  cleanNoise,
  floorClean,
  fromShareUnits,
  toShareUnits,
  valueUnitsToCents,
} from '../src/money.ts';

describe('cleanNoise / floorClean / ceilClean (D24, D36, D44)', () => {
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

  it('ceilClean does not add a whole unit because of noise (symmetric to floorClean)', () => {
    // A plain Math.ceil would give 4 here.
    expect(ceilClean(3.0000000000000004)).toBe(3);
  });

  it('genuine fractions are still floored or ceiled', () => {
    expect(floorClean(2.5)).toBe(2);
    expect(ceilClean(2.5)).toBe(3);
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

  it('throws when the result leaves the safe integer range (D15)', () => {
    // 1e10 shares * 1e6 = 1e16 > Number.MAX_SAFE_INTEGER (~9.007e15).
    expect(() => toShareUnits(1e10, 6)).toThrow(/safe integer range/i);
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
