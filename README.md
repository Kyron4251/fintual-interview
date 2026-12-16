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

## Project status

Spec-driven. See [SPEC.md](SPEC.md) for the current stage.

## Usage

_To be completed once the implementation stage is approved._

```bash
npm install
npm test
```

## Development

See [CLAUDE.md](CLAUDE.md) for development rules: language, git workflow and conventions.

## LLM conversations

As requested, the conversations held with LLMs during this project are listed here:

- _TBD: link/export of the Claude Code session(s)._
