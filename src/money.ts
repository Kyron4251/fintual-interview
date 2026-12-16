/**
 * Money and share-quantity helpers.
 *
 * Responsibility: the `Cents` type and the conversions between shares,
 * share units, value units and whole cents. This is the only place where
 * output rounding happens (D13).
 *
 * Internal units (SPEC.md section 3), with `p = sharePrecision` and `S = 10^p`:
 * - share unit: 1/S of a share. `shares = 0.3` at p = 6 is 300,000 share units.
 * - value unit: share units × price in cents, i.e. 1/S of a cent.
 *   So 1 cent = S value units.
 *
 * Holdings are valued with these exact integers. Only the final output is
 * rounded to whole cents.
 */

/** An integer amount of cents. A plain alias, not a branded type (D25). */
export type Cents = number;

/**
 * Significant digits kept by `cleanNoise`. A double carries ~15.95 decimal
 * digits, so 15 is the largest count that is always reliable.
 */
const RELIABLE_SIGNIFICANT_DIGITS = 15;

/**
 * Removes floating-point noise by rounding to 15 significant digits.
 *
 * Example: `0.3 * 1e6` is `299999.99999999994` in binary floating point;
 * `cleanNoise` turns it back into `300000`. Without this, a plain
 * `Math.floor` would silently lose a whole unit (D24, D36).
 */
export function cleanNoise(x: number): number {
  return Number(x.toPrecision(RELIABLE_SIGNIFICANT_DIGITS));
}

/**
 * Noise-safe floor. Used to convert input shares to share units (D24), where
 * rounding down never assumes shares we do not have, and to truncate targets
 * (D58).
 */
export function floorClean(x: number): number {
  return Math.floor(cleanNoise(x));
}

/**
 * Exact integer division rounded down: `floor(a / b)` for safe integers
 * `a` and `b > 0` (D36, D55). Used for buy quantities.
 *
 * Why plain `Math.floor(a / b)` is exact here: `a / b` is correctly rounded,
 * so `floor` could only be wrong if a true quotient just below an integer
 * `k` (i.e. `k - 1/b`) rounded up to `k`. That needs `1/b` smaller than half
 * the spacing between doubles near `k`, i.e. `b > 2^53 / k`, so
 * `a ≈ k·b > 2^53`. Requiring safe integers rules that out. See SPEC.md
 * section 3, "Why exact integer division".
 */
export function floorDiv(a: number, b: number): number {
  assertSafeIntegerDivision(a, b);
  return Math.floor(a / b);
}

/**
 * Exact integer division rounded up, symmetric to `floorDiv` (D44, D55).
 * Used for sell quantities, so that sell proceeds always cover the buys.
 */
export function ceilDiv(a: number, b: number): number {
  const quotient = floorDiv(a, b);
  return quotient * b === a ? quotient : quotient + 1;
}

/** Preconditions under which `floorDiv` / `ceilDiv` are exact. */
function assertSafeIntegerDivision(a: number, b: number): void {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b <= 0) {
    throw new Error(
      `Exact division needs a safe integer dividend and a positive safe integer divisor, got ${a} / ${b}.`,
    );
  }
}

/**
 * Throws if `n` is outside the range where `number` represents integers
 * exactly (D15). Called on every intermediate integer, not only on totals:
 * floating-point approximations mean that a safe total does not guarantee
 * that the derived values are safe (D35).
 */
export function assertSafe(n: number): void {
  if (Math.abs(n) > Number.MAX_SAFE_INTEGER) {
    throw new Error(
      `Value ${n} exceeds the safe integer range (±${Number.MAX_SAFE_INTEGER}); ` +
        'refusing to compute an inexact monetary result.',
    );
  }
}

/**
 * Largest share-unit count `toShareUnits` accepts, exclusive (D57). The
 * 15-significant-digit cleanup is only reliable while the number has fewer
 * than 16 integer digits; beyond that it can change the integer part.
 */
export const MAX_SHARE_UNITS = 10 ** RELIABLE_SIGNIFICANT_DIGITS;

/**
 * Converts a share quantity to share units (D24).
 *
 * Decimal places are not inspected. Noise is removed first, then the value
 * is truncated, so decimals beyond `precision` are dropped and the result
 * never exceeds the real holding.
 *
 * Throws at or above 10^15 share units (1,000,000,000 shares at p = 6):
 * there the cleanup could alter the integer part, e.g. +4 units on
 * 1,234,567,890.123456 shares (D57). A limit is preferred over an inexact result.
 */
export function toShareUnits(shares: number, precision: number): number {
  const rawUnits = shares * 10 ** precision;
  if (!(Math.abs(rawUnits) < MAX_SHARE_UNITS)) {
    throw new Error(
      `Holding of ${shares} shares is ${rawUnits} share units, outside the reliable precision ` +
        `range (< ${MAX_SHARE_UNITS} share units at sharePrecision ${precision}).`,
    );
  }
  // Below 10^15 the result is also inside the safe integer range (D15).
  return floorClean(rawUnits);
}

/** Converts share units back to a share quantity, for output only. */
export function fromShareUnits(units: number, precision: number): number {
  return units / 10 ** precision;
}

/**
 * Converts value units to whole cents. This is the only rounding to cents
 * in the module, and it runs only when producing output (D13).
 *
 * Rounds half away from zero according to the sign, and returns `0` rather
 * than `-0` (D40). Uses integer arithmetic only: quotient and remainder by
 * `S = 10^precision`, so there is no floating-point division to approximate.
 */
export function valueUnitsToCents(valueUnits: number, precision: number): Cents {
  const unitsPerCent = 10 ** precision;
  const magnitude = Math.abs(valueUnits);
  const remainder = magnitude % unitsPerCent;
  const wholeCents = (magnitude - remainder) / unitsPerCent;
  // Half or more of a cent rounds away from zero.
  const roundedMagnitude = 2 * remainder >= unitsPerCent ? wholeCents + 1 : wholeCents;
  if (roundedMagnitude === 0) {
    return 0; // never -0 (D40)
  }
  return valueUnits < 0 ? -roundedMagnitude : roundedMagnitude;
}

/**
 * Asserts that `value` is a finite integer greater than zero (D34, D41).
 * Used to validate stock prices.
 */
export function assertPositiveCents(value: number): void {
  // Number.isInteger is false for NaN and ±Infinity, so it also covers D34.
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Expected a positive integer number of cents, got ${value}.`);
  }
}
