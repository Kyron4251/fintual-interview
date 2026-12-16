# fintual-interview

Portfolio rebalancing module, built as a take-home exercise for Fintual.

## The problem

> You're building a portfolio management module, part of a personal investments and trading app.
> Construct a simple `Portfolio` class that has a collection of Stocks. Assume each Stock has a "Current Price" method that receives the last available price. Also, the Portfolio class has a collection of "allocated" Stocks that represents the distribution of the Stocks the Portfolio is aiming (i.e. 40% META, 60% AAPL).
> Provide a portfolio rebalance method to know which Stocks should be sold and which ones should be bought to have a balanced Portfolio based on the portfolio's allocation.
> Add documentation/comments to understand your thinking process and solution.
> Important: If you use LLMs that's ok, but you must share the conversations.

## Approach (summary)

`Portfolio.rebalance()` returns a **plan**, a list of BUY/SELL trades, that moves the current holdings to the target allocation. It does not execute or mutate anything.

Key assumptions (full reasoning in [SPEC.md](SPEC.md)):

- **Self-financed rebalance.** The money from the sells pays for the buys. There are no deposits or withdrawals, and the portfolio holds no cash.
- **Money in integer cents.** This avoids floating-point errors with currency.
- **Fractional shares** are allowed, with 6 decimals by default (configurable; `0` means whole shares only).
- **Rounding only at the output.** Holdings are valued with exact integers (fractions of a cent and of a share). Target values (`total × weight`) are truncated to the smallest internal unit (10⁻⁶ cents), and one stock (the one with the largest weight) absorbs the remainder so the targets add up to exactly the total. Every step after that is exact integer arithmetic. The design doc explains why (`SPEC.md`, D55 and D58). Values are rounded to whole cents only in the returned plan.
- **Never spend more than raised.** Buy quantities are rounded down and sell quantities are rounded up (never above what is held). Because of this, the sells always cover the buys, at any precision. The one exception: when a sell worth less than 1 cent is dropped (sub-cent trades cannot be executed), the buys may be short by less than 1 cent. Any surplus (or that sub-cent shortfall) is reported as `netCashCents`. With whole shares the surplus can be noticeable (about one share price per trade). A sold stock may end up slightly below its target, by less than one share unit.
- **Minimum trade: 1 cent.** Trades worth less than one cent are not emitted, because they cannot be executed and would only confuse. The resulting deviation from the target allocation is less than one cent per stock, which is negligible.
- **Safe-range limits.** If a portfolio is too large to be computed exactly with `number`, or a holding exceeds 10¹⁵ share units (1,000,000,000 shares with 6 decimals), the code throws an error instead of returning an inexact result. Switching to `bigint` is a future improvement.
- Held stocks that are not in the allocation are sold entirely. Allocated stocks that are not held are bought.
- Each trade carries both `shares` and `amountCents`.

## Usage

Requirements: **Node.js 24 or later**. Node runs the TypeScript sources natively, so there is no build step and no `tsx` (D18, D20). There are no runtime dependencies.

```bash
npm install
npm test            # Vitest: unit tests, 12 business cases and invariants
npm run typecheck   # tsc (strict), type checking only
npm run demo        # runs examples/demo.ts
```

### API

```ts
import { Portfolio, Stock } from './src/index.ts';

// Prices are integer cents: $500.00 and $200.00.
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
  // { sharePrecision: 0 } for a broker without fractional shares (default 6)
);

portfolio.totalValue(); // 700000 ($7,000.00)
portfolio.rebalance();
// {
//   trades: [
//     { symbol: 'META', action: 'SELL', shares: 4.4, priceCents: 50000, amountCents: 220000 },
//     { symbol: 'AAPL', action: 'BUY',  shares: 11,  priceCents: 20000, amountCents: 220000 },
//   ],
//   totalValueCents: 700000,
//   netCashCents: 0,
// }

meta.updatePrice(75000); // Stocks are shared: the next rebalance() uses the new price.
```

- `rebalance()` is pure: it returns a plan and never changes the portfolio.
- Trades come sells first, then buys, each group sorted by symbol.
- Invalid input (negative shares, weights that do not sum to 1, a non-integer price, etc.) throws a descriptive `Error` at construction time.

### Demo output

```
1. Exercise example: 40% META / 60% AAPL
  Portfolio value: $7,000.00
  SELL META         4.4 shares @   $500.00 =  $2,200.00
  BUY  AAPL          11 shares @   $200.00 =  $2,200.00
  Net cash (sells − buys): $0.00
...
3. Broker without fractional shares (45% A / 55% B)
  Portfolio value: $800.00
  SELL A              6 shares @    $80.00 =    $480.00
  BUY  B             44 shares @    $10.00 =    $440.00
  Net cash (sells − buys): $40.00
```

## Project structure

```
src/
  money.ts       Cents, internal units, exact division, output rounding, safe-range checks
  stock.ts       Stock: symbol + last price (mutable, shared by reference)
  allocation.ts  AllocationEntry + validateAllocation
  portfolio.ts   Portfolio: validation, totalValue(), rebalance()
  types.ts       Holding, Trade, RebalancePlan, ...
  index.ts       Public API
tests/           One file per module (Vitest)
examples/        demo.ts
SPEC.md          The spec: decision log (D1–D58), architecture, types, algorithm, tests, plan
CLAUDE.md        Development rules
```

## How it was built

The project was built **spec-driven**. Every decision was proposed, reviewed by the owner and recorded in the [SPEC.md](SPEC.md) decision log before it was coded. The spec was reviewed section by section, each in its own PR.

The implementation followed a **tests-first** workflow: each PR has a commit with the failing tests (expected values computed by hand), followed by the implementation commit.

Findings worth reading in the [SPEC.md](SPEC.md) decision log:

- **D55, "Why exact integer division."** A hand-computed test exposed that a raw floating-point target sold one share unit too many. The design was corrected before merging.
- **D57 and D58, the final live check.** Before closing, a randomized check against an exact `BigInt` oracle and some targeted cases found two more gaps:
  - huge holdings could gain a few share units;
  - rounded targets could sum to more than the total, overspending 1 cent with whole shares, or $9 on a $10B portfolio.

  Both were fixed with failing tests first, and the fixes were re-verified on 50,000 random portfolios.

## Future improvements

Each item below was consciously left out of scope; see the decision log:

- Executing the plan (D9).
- Tolerance bands, such as "rebalance only if drift > 5%" (D10).
- A cash balance in the portfolio (D12).
- `bigint` internally to remove the safe-range limit (D15).
- A branded `Cents` type (D25).
- A `PriceProvider` (D7).
- A custom error class (D43).
- Property-based tests (D46).
- Coverage tooling (D47).
- A linter/formatter (D22).

## Development

See [CLAUDE.md](CLAUDE.md) for development rules: language, git workflow and conventions.

## LLM conversations

As the exercise requests, the conversations held with an LLM (Claude Code) are in [docs/llm-conversations/](docs/llm-conversations/):

- A **readable version**: the owner's messages verbatim, Claude's replies, and one line per action executed.
- The **raw session export**.
