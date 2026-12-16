/**
 * Portfolio: current holdings plus a target allocation (SPEC.md sections 2 and 3).
 *
 * Responsibility: validating its inputs, valuing the holdings exactly and
 * producing a rebalance plan.
 *
 * Units (see money.ts): with p = sharePrecision and S = 10^p, quantities are
 * handled as integer *share units* (1/S share) and values as integer *value
 * units* (share units x price cents = 1/S cent). Only the output is rounded.
 */
import { validateAllocation, type AllocationEntry } from './allocation.ts';
import {
  assertSafe,
  ceilDiv,
  floorClean,
  floorDiv,
  fromShareUnits,
  toShareUnits,
  valueUnitsToCents,
  type Cents,
} from './money.ts';
import type { Holding, PortfolioOptions, RebalancePlan, Trade, TradeAction } from './types.ts';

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
    return valueUnitsToCents(this.#snapshot().totalValueUnits, this.#sharePrecision);
  }

  /**
   * Computes the trades that move the holdings to the target allocation
   * (SPEC.md section 3). Pure: it returns a plan and never mutates the
   * portfolio (D9). The rebalance is self-financed: sells fund the buys (D3).
   */
  rebalance(): RebalancePlan {
    const precision = this.#sharePrecision;
    const unitsPerCent = 10 ** precision; // S: 1 cent = S value units (D38)
    const { positions, totalValueUnits } = this.#snapshot();
    const targets = computeTargets(positions, totalValueUnits);

    const sells: DraftTrade[] = [];
    const buys: DraftTrade[] = [];
    for (const position of positions) {
      const { priceCents, heldUnits, currentValueUnits } = position;
      const targetValueUnits = targets.get(position.symbol) ?? 0; // step 2, see computeTargets

      let action: TradeAction;
      let units: number;
      if (currentValueUnits > targetValueUnits) {
        // Step 4: sell.
        action = 'SELL';
        if (targetValueUnits === 0) {
          // Not allocated, or weight 0: sell every held unit exactly (D4, D30).
          units = heldUnits;
        } else {
          const excess = currentValueUnits - targetValueUnits;
          assertSafe(excess); // D35
          // Exact division rounded UP, so sell proceeds always cover the buys
          // (D36, D44), but never above what is held (D37).
          units = Math.min(ceilDiv(excess, priceCents), heldUnits);
        }
      } else if (targetValueUnits > currentValueUnits) {
        // Step 5: buy, exact division rounded DOWN (D36). No budget capping is
        // needed (D14): sells round up and buys round down.
        action = 'BUY';
        const shortfall = targetValueUnits - currentValueUnits;
        assertSafe(shortfall); // D35
        units = floorDiv(shortfall, priceCents);
      } else {
        continue; // already on target
      }
      assertSafe(units); // D35

      const valueUnits = units * priceCents; // exact integer
      assertSafe(valueUnits); // D35

      // Step 6: drop trades with 0 shares or worth less than 1 cent (D10, D38).
      // Sub-cent trades cannot be executed; the deviation left is negligible.
      if (units === 0 || valueUnits < unitsPerCent) {
        continue;
      }

      const draft: DraftTrade = { symbol: position.symbol, action, units, priceCents, valueUnits };
      (action === 'SELL' ? sells : buys).push(draft);
    }

    // Step 7: net cash, exact. >= 0 thanks to D44, except a sub-cent shortfall
    // when a sub-cent sell was dropped (D49).
    const sellValueUnits = sumValueUnits(sells);
    const buyValueUnits = sumValueUnits(buys);
    const netCashValueUnits = sellValueUnits - buyValueUnits;
    assertSafe(netCashValueUnits); // D35

    // Step 9: deterministic order, sells first, then buys, by code point (D16, D39).
    sells.sort(bySymbolCodePoint);
    buys.sort(bySymbolCodePoint);

    // Step 10: output conversion, the only rounding step (D13, D40).
    const toTrade = (draft: DraftTrade): Trade => ({
      symbol: draft.symbol,
      action: draft.action,
      shares: fromShareUnits(draft.units, precision),
      priceCents: draft.priceCents, // snapshot of the price used (D28)
      amountCents: valueUnitsToCents(draft.valueUnits, precision),
    });

    return {
      trades: [...sells, ...buys].map(toTrade),
      totalValueCents: valueUnitsToCents(totalValueUnits, precision),
      netCashCents: valueUnitsToCents(netCashValueUnits, precision),
    };
  }

  /**
   * Values every stock that appears in the holdings or in the allocation,
   * reading each price exactly once, so the whole computation uses one
   * consistent set of prices. Every intermediate integer is checked against
   * the safe range at computation time (D27, D35).
   */
  #snapshot(): { positions: Position[]; totalValueUnits: number } {
    const bySymbol = new Map<string, Position>();
    let totalValueUnits = 0;

    for (const { stock, shares } of this.holdings) {
      const priceCents = stock.currentPrice();
      const heldUnits = toShareUnits(shares, this.#sharePrecision); // D24; checked inside
      const currentValueUnits = heldUnits * priceCents;
      assertSafe(currentValueUnits);
      totalValueUnits += currentValueUnits;
      assertSafe(totalValueUnits);
      // Weight 0 until the allocation says otherwise: held but not allocated means sell all (D4).
      bySymbol.set(stock.symbol, {
        symbol: stock.symbol,
        priceCents,
        heldUnits,
        currentValueUnits,
        allocated: false,
        weight: 0,
      });
    }

    for (const { stock, weight } of this.allocation) {
      const held = bySymbol.get(stock.symbol);
      if (held !== undefined) {
        held.allocated = true;
        held.weight = weight; // same Stock instance guaranteed by D26
      } else {
        // Allocated but not held: current value 0, so it is bought (D4).
        bySymbol.set(stock.symbol, {
          symbol: stock.symbol,
          priceCents: stock.currentPrice(),
          heldUnits: 0,
          currentValueUnits: 0,
          allocated: true,
          weight,
        });
      }
    }

    return { positions: [...bySymbol.values()], totalValueUnits };
  }
}

/**
 * Step 2: target value of each stock in integer value units (D17, D55, D58).
 *
 * - Every allocated stock except the absorber: `floorClean(T × weight)`.
 *   Truncated, never rounded, so these targets can never add up to more than T.
 * - The absorber, the allocated stock with the largest weight (ties broken by
 *   code-point symbol), gets `T − Σ others`. The targets then sum to exactly T,
 *   so the sells can always fund the buys, even if the weights sum to
 *   slightly more or less than 1 within the D29 tolerance. Because the others
 *   are truncated, the remainder is never negative.
 * - Stocks held but not allocated have no entry: their target is 0.
 *
 * These are the only approximations of the algorithm. Everything after them
 * is exact integer arithmetic (see SPEC.md, "Why exact integer division").
 */
function computeTargets(positions: readonly Position[], totalValueUnits: number): Map<string, number> {
  const allocated = positions.filter((p) => p.allocated);
  let absorber = allocated[0]!; // validateAllocation guarantees at least one entry
  for (const p of allocated) {
    if (p.weight > absorber.weight || (p.weight === absorber.weight && p.symbol < absorber.symbol)) {
      absorber = p;
    }
  }

  const targets = new Map<string, number>();
  let assigned = 0;
  for (const p of allocated) {
    if (p === absorber) continue;
    const target = floorClean(totalValueUnits * p.weight);
    assertSafe(target); // D35
    targets.set(p.symbol, target);
    assigned += target;
    assertSafe(assigned); // D35
  }
  targets.set(absorber.symbol, totalValueUnits - assigned);
  return targets;
}

/** Working state for one stock during a rebalance. Internal. */
interface Position {
  readonly symbol: string;
  readonly priceCents: Cents;
  readonly heldUnits: number;
  readonly currentValueUnits: number;
  /** True if the stock is in the allocation (even with weight 0). */
  allocated: boolean;
  weight: number;
}

/** A trade in exact internal units, before the output conversion. Internal. */
interface DraftTrade {
  readonly symbol: string;
  readonly action: TradeAction;
  readonly units: number;
  readonly priceCents: Cents;
  readonly valueUnits: number;
}

function sumValueUnits(drafts: readonly DraftTrade[]): number {
  let sum = 0;
  for (const { valueUnits } of drafts) {
    sum += valueUnits;
    assertSafe(sum); // D35
  }
  return sum;
}

/** Code-point comparison, not localeCompare: same order on every machine (D39). */
function bySymbolCodePoint(a: DraftTrade, b: DraftTrade): number {
  if (a.symbol < b.symbol) return -1;
  if (a.symbol > b.symbol) return 1;
  return 0;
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
