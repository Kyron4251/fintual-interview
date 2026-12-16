/**
 * Allocation: the target distribution of the portfolio (e.g. 40% META /
 * 60% AAPL), expressed as weights in [0, 1] that sum to 1 (D5).
 *
 * Only a type and a validation function: an `Allocation` class would add
 * no behavior (D31).
 */
import type { Stock } from './stock.ts';

export interface AllocationEntry {
  readonly stock: Stock;
  /** Fraction in [0, 1]. `0` is allowed and means "sell everything" (D30). */
  readonly weight: number;
}

/**
 * Tolerance for the sum of weights (D29). It is far above floating-point
 * noise (~1e-16, e.g. 0.1 + 0.2) and far below any meaningful weight
 * (1e-9 = 0.0000001%).
 */
export const WEIGHT_SUM_TOLERANCE = 1e-9;

/** Throws a descriptive `Error` (D43) if the allocation is invalid. */
export function validateAllocation(entries: readonly AllocationEntry[]): void {
  if (entries.length === 0) {
    throw new Error('Allocation must contain at least one entry.');
  }

  const seen = new Set<string>();
  let sum = 0;
  for (const { stock, weight } of entries) {
    // Number.isFinite first: `NaN < 0` is false, so a NaN would pass a range check alone (D34).
    if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
      throw new Error(
        `Allocation weight for ${stock.symbol} must be a finite number between 0 and 1, got ${weight}.`,
      );
    }
    if (seen.has(stock.symbol)) {
      throw new Error(`Allocation contains a duplicate symbol: ${stock.symbol}.`);
    }
    seen.add(stock.symbol);
    sum += weight;
  }

  if (Math.abs(sum - 1) > WEIGHT_SUM_TOLERANCE) {
    throw new Error(`Allocation weights must sum to 1 (±${WEIGHT_SUM_TOLERANCE}), got ${sum}.`);
  }
}
