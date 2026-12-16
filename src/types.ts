/**
 * Shared types (SPEC.md section 2). All data is read-only (D23), except
 * `Stock` itself, which stays mutable and is shared by reference.
 */
import type { Cents } from './money.ts';
import type { Stock } from './stock.ts';

/** A position currently held in the portfolio. */
export interface Holding {
  /** Shared reference: price updates on this Stock reach the portfolio (D23). */
  readonly stock: Stock;
  /** `>= 0`. Decimals beyond `sharePrecision` are truncated (D24). */
  readonly shares: number;
}

export interface PortfolioOptions {
  /** Decimals allowed in share quantities. Non-negative integer, default 6 (D11, D33). */
  readonly sharePrecision?: number;
}

/** A plain string union: the case is too simple to justify an object (D21). */
export type TradeAction = 'BUY' | 'SELL';

export interface Trade {
  readonly symbol: string;
  readonly action: TradeAction;
  /** `> 0`. */
  readonly shares: number;
  /** Price used to compute this trade: the plan is a snapshot (D28). */
  readonly priceCents: Cents;
  /** `>= 1`: trades below 1 cent are not emitted (D10). Rounded for output only. */
  readonly amountCents: Cents;
}

export interface RebalancePlan {
  /** Sells first, then buys; each group sorted by symbol (D16, D39). */
  readonly trades: readonly Trade[];
  /** Portfolio value before rebalancing, rounded for output only. */
  readonly totalValueCents: Cents;
  /** Sell proceeds − buy cost. `>= 0` except a sub-cent shortfall (D2, D44, D49). */
  readonly netCashCents: Cents;
}
