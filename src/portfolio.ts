/**
 * Portfolio: current holdings plus a target allocation (SPEC.md sections 2 and 3).
 *
 * Responsibility: validating its inputs and valuing the holdings exactly.
 * `rebalance()`, which returns a pure, deterministic plan of BUY/SELL trades,
 * is added in feature/rebalance.
 */
import { validateAllocation, type AllocationEntry } from './allocation.ts';
import { assertSafe, toShareUnits, valueUnitsToCents, type Cents } from './money.ts';
import type { Holding, PortfolioOptions } from './types.ts';

/** Default decimals for share quantities (D11). */
export const DEFAULT_SHARE_PRECISION = 6;

export class Portfolio {
  /** Frozen defensive copy (D23). The `Stock` objects inside are shared, not copied. */
  readonly holdings: readonly Holding[];
  /** Frozen defensive copy (D23). The `Stock` objects inside are shared, not copied. */
  readonly allocation: readonly AllocationEntry[];
  readonly #sharePrecision: number;

  constructor(
    holdings: readonly Holding[],
    allocation: readonly AllocationEntry[],
    options: PortfolioOptions = {},
  ) {
    const sharePrecision = options.sharePrecision ?? DEFAULT_SHARE_PRECISION;
    if (!Number.isInteger(sharePrecision) || sharePrecision < 0) {
      throw new Error(`sharePrecision must be a non-negative integer, got ${sharePrecision}.`);
    }

    validateHoldings(holdings);
    validateAllocation(allocation);
    validateSameStockInstances(holdings, allocation);

    this.#sharePrecision = sharePrecision;
    // Copy and freeze the arrays and their entries, but keep the Stock
    // references as they are: they must stay mutable for price updates (D23).
    this.holdings = Object.freeze(
      holdings.map(({ stock, shares }) => Object.freeze({ stock, shares })),
    );
    this.allocation = Object.freeze(
      allocation.map(({ stock, weight }) => Object.freeze({ stock, weight })),
    );
    // No value is computed here: prices can change later, so the safe-range
    // checks run at computation time (D27).
  }

  /** Current portfolio value, computed exactly and rounded to cents for output only (D13). */
  totalValue(): Cents {
    return valueUnitsToCents(this.#totalValueUnits(), this.#sharePrecision);
  }

  /**
   * Exact total value in value units (1 value unit = 10^-sharePrecision cents).
   * Every intermediate integer is checked against the safe range (D35).
   */
  #totalValueUnits(): number {
    let total = 0;
    for (const { stock, shares } of this.holdings) {
      const shareUnits = toShareUnits(shares, this.#sharePrecision); // checked inside
      const valueUnits = shareUnits * stock.currentPrice();
      assertSafe(valueUnits);
      total += valueUnits;
      assertSafe(total);
    }
    return total;
  }
}

/** Shares must be finite and `>= 0` (D34, D30); symbols must be unique. */
function validateHoldings(holdings: readonly Holding[]): void {
  const seen = new Set<string>();
  for (const { stock, shares } of holdings) {
    if (!Number.isFinite(shares) || shares < 0) {
      throw new Error(
        `Holding shares for ${stock.symbol} must be a finite non-negative number, got ${shares}.`,
      );
    }
    if (seen.has(stock.symbol)) {
      throw new Error(`Holdings contain a duplicate symbol: ${stock.symbol}.`);
    }
    seen.add(stock.symbol);
  }
}

/**
 * A symbol present in both holdings and allocation must refer to the same
 * Stock instance; otherwise the same stock could have two prices (D26).
 */
function validateSameStockInstances(
  holdings: readonly Holding[],
  allocation: readonly AllocationEntry[],
): void {
  const heldBySymbol = new Map(holdings.map(({ stock }) => [stock.symbol, stock]));
  for (const { stock } of allocation) {
    const held = heldBySymbol.get(stock.symbol);
    if (held !== undefined && held !== stock) {
      throw new Error(
        `Symbol ${stock.symbol} must refer to the same Stock instance in holdings and allocation.`,
      );
    }
  }
}
