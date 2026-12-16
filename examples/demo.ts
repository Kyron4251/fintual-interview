/**
 * Runnable example (SPEC.md section 1). Run with `npm run demo`.
 *
 * Shows three situations from the business cases in the tests:
 * 1. the exercise example (40% META / 60% AAPL);
 * 2. the market moves (META +50%) and the same portfolio is rebalanced again;
 * 3. a broker without fractional shares (sharePrecision = 0).
 */
import { Portfolio, Stock, type Cents, type RebalancePlan } from '../src/index.ts';

/**
 * Formats integer cents as dollars using integer arithmetic only, so even
 * the display never goes through a floating-point division.
 */
function formatCents(cents: Cents): string {
  const sign = cents < 0 ? '-' : '';
  const magnitude = Math.abs(cents);
  const dollars = Math.trunc(magnitude / 100).toLocaleString('en-US');
  const remainder = String(magnitude % 100).padStart(2, '0');
  return `${sign}$${dollars}.${remainder}`;
}

function printPlan(title: string, plan: RebalancePlan): void {
  console.log(`\n${title}`);
  console.log(`  Portfolio value: ${formatCents(plan.totalValueCents)}`);
  if (plan.trades.length === 0) {
    console.log('  No trades: the portfolio is already balanced.');
  }
  for (const trade of plan.trades) {
    console.log(
      `  ${trade.action.padEnd(4)} ${trade.symbol.padEnd(5)} ` +
        `${String(trade.shares).padStart(10)} shares @ ${formatCents(trade.priceCents).padStart(9)}` +
        ` = ${formatCents(trade.amountCents).padStart(10)}`,
    );
  }
  console.log(`  Net cash (sells − buys): ${formatCents(plan.netCashCents)}`);
}

// 1. The exercise example: $500 META and $200 AAPL, 10 shares each ($7,000),
//    aiming for 40% META / 60% AAPL.
const meta = new Stock('META', 50000);
const aapl = new Stock('AAPL', 20000);
const portfolio = new Portfolio(
  [
    { stock: meta, shares: 10 },
    { stock: aapl, shares: 10 },
  ],
  [
    { stock: meta, weight: 0.4 },
    { stock: aapl, weight: 0.6 },
  ],
);
printPlan('1. Exercise example: 40% META / 60% AAPL', portfolio.rebalance());

// 2. The market moves. A balanced 40/60 portfolio (4 META + 15 AAPL), then
//    META rises 50%. Stocks are shared by reference, so the portfolio sees
//    the new price without being rebuilt.
const balanced = new Portfolio(
  [
    { stock: meta, shares: 4 },
    { stock: aapl, shares: 15 },
  ],
  [
    { stock: meta, weight: 0.4 },
    { stock: aapl, weight: 0.6 },
  ],
);
printPlan('2a. Balanced portfolio before the market moves', balanced.rebalance());
meta.updatePrice(75000);
printPlan('2b. After META rises 50% ($500 -> $750)', balanced.rebalance());

// 3. Whole shares only: rounding sells up and buys down leaves visible cash,
//    but the plan never spends more than it raises.
const a = new Stock('A', 8000);
const b = new Stock('B', 1000);
const wholeShares = new Portfolio(
  [{ stock: a, shares: 10 }],
  [
    { stock: a, weight: 0.45 },
    { stock: b, weight: 0.55 },
  ],
  { sharePrecision: 0 },
);
printPlan('3. Broker without fractional shares (45% A / 55% B)', wholeShares.rebalance());
