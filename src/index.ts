/**
 * Public entry point of the module (D32): `Stock`, `Portfolio` and the types.
 * The money helpers in `money.ts` stay internal.
 */
export { Stock } from './stock.ts';
export { Portfolio } from './portfolio.ts';
export type { AllocationEntry } from './allocation.ts';
export type { Cents } from './money.ts';
export type { Holding, PortfolioOptions, RebalancePlan, Trade, TradeAction } from './types.ts';
