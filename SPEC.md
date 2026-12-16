# SPEC — Portfolio rebalance

Single spec for the project. Each section has a **Status**: `Proposed` (waiting for owner review) or `Approved`. Sections are reviewed one by one; a section is `Approved` only after an explicit owner review of that section.
Nothing is implemented until its section is `Approved` (see [CLAUDE.md](CLAUDE.md)).

---

## 0. Decision log

Decisions already reviewed and approved by the owner.

| #   | Decision | Rationale |
|-----|----------|-----------|
| D1  | `rebalance()` returns a list of trades. Each trade has both `shares` and `amountCents`. | The redundancy saves the caller extra computations/calls. |
| D2  | Fractional shares are allowed. Share quantities are rounded **down**. The plan never sells more than is held, and it never spends more than the sells produce **except for rounding dust of less than one cent**. Settling that dust is the responsibility of whatever executes the trades (D14). | Keeps the plan simple; executing the trades is out of scope. |
| D3  | The rebalance is self-financed: total value is constant, with no deposits or withdrawals. | The sells fund the buys. |
| D4  | Held stocks not in the allocation are sold entirely. Allocated stocks not held are bought. | The allocation therefore references `Stock` objects (which carry a price), not just symbols. |
| D5  | Allocation weights are fractions (`0.4`, `0.6`). | — |
| D6  | **Money is always an integer number of cents** (`number`, integer). | Avoids floating-point issues with currency. |
| D7  | `Stock` stores its last available price and `currentPrice()` returns it. No `PriceProvider`. | Injecting a price provider would be over-engineering for this scope. |
| D8  | Plain `number` is used (no decimal library), together with D6. | — |
| D9  | `rebalance()` is pure: it returns a plan and does not mutate the portfolio. Executing the plan is a future improvement. | — |
| D10 | No tolerance bands (e.g. "rebalance only if drift > 5%"), which are left as a future improvement. Trades whose value is **below 1 cent** (or that have 0 shares) are not emitted. Such a trade cannot be executed and would only confuse. The deviation this leaves is less than one cent per stock, which is negligible. | There is no information to justify any threshold value beyond the minimum money unit. |
| D11 | `sharePrecision` is a parameter with default `6` decimals. | The value is arbitrary but easy to change. |
| D12 | The portfolio holds no cash. The leftover from rounding is only reported in the result. | Holding cash is not requested by the exercise. |
| D13 | **Holdings are valued without rounding.** Holdings are valued exactly with integers: *share units* (`10^-sharePrecision` shares) and *value units* (`share units × price cents`, i.e. `10^-sharePrecision` cents). Target values are `T × weight` computed with plain `number`; their floating-point error is covered by a documented tolerance. Rounding to whole cents happens **only in the output**. | The simplest design that is easy to explain, with a known and bounded error. |
| D14 | The plan does not try to fit buys into the sell proceeds (no budget capping). Settling sub-cent differences is the responsibility of whatever executes the trades. | The plan is not executing trades. Avoids over-engineering. |
| D15 | Enforce a hard limit: if any internal value exceeds `Number.MAX_SAFE_INTEGER`, throw an error instead of computing an inexact result. Using `bigint` internally is a future improvement. | Monetary inaccuracy is unacceptable, and `bigint` would be over-engineering for now. |
| D16 | Trade order is deterministic: sells first, then buys, each group sorted by symbol. | Easier to test. |
| D17 | No largest remainder method: `target = T × weight` uses plain `number`. | Simpler and easier to explain; the floating-point error is far below a cent and the tolerance covers it. |
| D18 | No `tsx`: Node ≥ 24 runs TypeScript natively (type stripping). The demo runs with `node examples/demo.ts`. Code must use erasable syntax only (no `enum`, no parameter properties, `.ts` extensions in imports), enforced by `erasableSyntaxOnly`. | One dependency less. |
| D19 | No `vitest.config.ts`: Vitest defaults already discover `tests/**/*.test.ts`. | A config file that configures nothing adds noise. |
| D20 | No build step: `tsconfig.json` uses `noEmit` and is used only for type checking. | The package is not published. |
| D21 | `TradeAction` is defined as an `as const` object plus a derived string-union type (`TradeAction.Buy` / `TradeAction.Sell`). | Readability, while keeping erasable syntax (no `enum`). |
| D22 | No linter or formatter for now; future improvement. | Not in scope; avoids extra tooling. |

---

## 1. Skeleton / architecture

**Status:** Approved

```
fintual-interview/
├── src/
│   ├── money.ts        # Cents type + rounding helpers (cents and shares)
│   ├── stock.ts        # Stock class
│   ├── allocation.ts   # Allocation types + validation
│   ├── portfolio.ts    # Portfolio class + rebalance()
│   ├── types.ts        # Shared types (Holding, Trade, RebalancePlan, ...)
│   └── index.ts        # Public exports
├── tests/
│   ├── money.test.ts
│   ├── stock.test.ts
│   ├── allocation.test.ts
│   └── portfolio.rebalance.test.ts
├── examples/
│   └── demo.ts         # Runnable example (40% META / 60% AAPL)
├── package.json        # scripts: test, typecheck, demo
├── tsconfig.json       # strict, noEmit (type checking only)
├── .gitignore
├── .gitattributes      # eol=lf
├── CLAUDE.md
├── README.md
└── SPEC.md
```

- No runtime dependencies. Dev dependencies: `typescript`, `vitest`, `@types/node`.
- ESM (`"type": "module"`), `engines.node >= 24`, `package-lock.json` committed.
- `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `noEmit`, `module: NodeNext`, `target: ES2022`.
- Scripts: `npm test` (`vitest run`), `npm run typecheck` (`tsc`), `npm run demo` (`node examples/demo.ts`).
- In the skeleton, `src/` files contain only a header comment describing their responsibility. `npm test` uses `--passWithNoTests` until the first tests land in `feature/domain-model`.

---

## 2. Classes & types

**Status:** Proposed

```ts
/** Integer amount of cents. */
type Cents = number;

class Stock {
  readonly symbol: string;
  constructor(symbol: string, priceCents: Cents);
  /** Last available price, in cents. */
  currentPrice(): Cents;
  /** Updates the last available price. */
  updatePrice(priceCents: Cents): void;
}

interface Holding {
  stock: Stock;
  shares: number;        // >= 0, at most `sharePrecision` decimals
}

interface AllocationEntry {
  stock: Stock;
  weight: number;        // fraction in [0, 1]
}

interface PortfolioOptions {
  sharePrecision?: number;   // default 6
}

const TradeAction = { Buy: 'BUY', Sell: 'SELL' } as const;   // D21
type TradeAction = (typeof TradeAction)[keyof typeof TradeAction];   // 'BUY' | 'SELL'

interface Trade {
  symbol: string;
  action: TradeAction;
  shares: number;        // > 0
  amountCents: Cents;    // > 0
}

interface RebalancePlan {
  trades: Trade[];             // sells first, then buys; each group sorted by symbol (D16)
  totalValueCents: Cents;      // portfolio value before rebalancing (rounded for output only)
  netCashCents: Cents;         // sell proceeds − buy cost, rounded for output; may be negative by less than 1 cent (D2)
}

class Portfolio {
  constructor(holdings: Holding[], allocation: AllocationEntry[], options?: PortfolioOptions);
  totalValue(): Cents;
  rebalance(): RebalancePlan;
}
```

### Validation rules (constructors throw descriptive errors)

- `Stock`:
  - `symbol` is non-empty.
  - `priceCents` is a positive integer.
- `Holding`:
  - `shares >= 0`.
  - At most `sharePrecision` decimals, so it converts exactly to share units.
  - No duplicate symbols.
- Safe range (D15): throws if the portfolio's total value in value units exceeds `Number.MAX_SAFE_INTEGER`. With `sharePrecision = 6` that is about $90,000,000.
- `Allocation`:
  - Non-empty.
  - Each `weight` is in `[0, 1]`.
  - No duplicate symbols.
  - Weights sum to `1` within a tolerance of `1e-9`.
- `sharePrecision`: an integer in `[0, 9]` (`0` means whole shares only).

---

## 3. Methods

**Status:** Proposed

### `Stock.currentPrice(): Cents`
Returns the stored last price.

### Internal units (D13)

Let `p = sharePrecision` and `S = 10^p`.

- **Share units:** `shareUnits = shares × S`. This is an exact integer, because the input is validated to have at most `p` decimals.
- **Value units:** `valueUnits = shareUnits × priceCents`. This is an exact integer, where 1 value unit = `1/S` cents.
- All the steps below work in these integers. Nothing is rounded until the output step.

### `Portfolio.totalValue(): Cents`
Returns `Σ valueUnits_i`, computed exactly and converted to cents only for output (see "Output conversion").

### `Portfolio.rebalance(): RebalancePlan`

1. **Total value** `T = Σ valueUnits_i` (exact).
2. **Target values** in value units: `target_i = T × weight_i`, computed with plain `number` (D17). The floating-point error is orders of magnitude below one value unit, and therefore far below one cent.
3. **Current value** `current_i = valueUnits_i` (exact). A stock held but not allocated has `target = 0`; a stock allocated but not held has `current = 0`.
4. **Sells** (where `current_i > target_i`):
   - If `target_i = 0`, sell **all** held share units.
   - Otherwise, `units = floor((current_i − target_i) / price_i)`. This is the floor of a `number` division, so the result never exceeds what is held.
   - `value = units × price_i` (exact).
5. **Buys** (where `target_i > current_i`):
   - `units = floor((target_i − current_i) / price_i)`.
   - `value = units × price_i` (exact).
   - There is no budget capping (D14).
6. Trades with `units = 0` or with an exact value **below 1 cent** are dropped (D10). As a result, a position worth less than 1 cent that falls outside the allocation is left as is; this deviation is negligible.
7. `netCash = Σ sell value − Σ buy value`. It may be negative by less than one cent (rounding dust, D2). Bound: each sell loses less than `price × 10^-p` cents to flooring, so the dust stays under 1 cent as long as the summed prices of the sold stocks are below $10,000 (at p=6). The test checks this bound.
8. **Output conversion**, the only rounding step:
   - `shares = units / S`.
   - `amountCents`, `totalValueCents` and `netCashCents` are rounded to the nearest cent, half away from zero.
   - Because each figure is rounded independently, displayed amounts may not add up to the displayed total by ±1 cent. The underlying values are exact.

### Helpers (`money.ts`)
- `toShareUnits(shares, precision)`: converts shares to share units. Throws if `shares` has more than `precision` decimals.
- `fromShareUnits(units, precision)`: converts share units back to shares, for output.
- `valueUnitsToCents(units, precision)`: converts value units to whole cents. This is the only rounding function.
- `assertSafe(n)`: throws if `n > Number.MAX_SAFE_INTEGER` (D15).
- `assertCents(value)`: asserts that the value is an integer number of cents.

---

## 4. Tests

**Status:** Proposed

**Stock**
- Returns the current price.
- `updatePrice` changes the value that `currentPrice` returns.
- Rejects a non-integer, zero or negative price, and an empty symbol.

**Allocation validation**
- Rejects:
  - an empty allocation;
  - a negative weight or a weight > 1;
  - duplicate symbols;
  - weights whose sum ≠ 1.
- Accepts a sum of `1 ± 1e-10`.

**Money helpers**
- `toShareUnits` is exact for floating-point edge cases (e.g. `0.3`, `1.000001`).
- `toShareUnits` throws when there are more decimals than the precision.
- `valueUnitsToCents` rounds half away from zero.
- `assertSafe` throws above `Number.MAX_SAFE_INTEGER`.

**Portfolio / rebalance**
- An already balanced portfolio produces no trades.
- The exercise example: 40% META / 60% AAPL starting from an unbalanced position produces the expected sells and buys.
- A held stock that is not in the allocation is sold entirely.
- An allocated stock that is not held is bought.
- A stock with weight `0` is sold entirely.
- Target values sum to the total within the documented tolerance.
- **Invariants**, checked over several scenarios:
  - never sell more shares than held;
  - buys never exceed sells by 1 cent or more: `Σ buy value − Σ sell value < 1 cent`, compared with tolerance (D2);
  - every `amountCents` is an integer;
  - shares have at most `sharePrecision` decimals.
- `sharePrecision = 0` produces whole shares only.
- An empty portfolio (no holdings) produces no trades.
- No trade has `0` shares or a value below 1 cent.
- A drift worth less than 1 cent produces no trade.
- A portfolio above the safe limit throws (D15).
- `rebalance()` does not mutate the portfolio.

---

## 5. Implementation

**Status:** Pending (after sections 2–4 are reviewed and approved)

Planned branches / PRs:
1. `feature/project-skeleton`: package.json, tsconfig, vitest, empty modules.
2. `feature/domain-model`: `Stock`, types, validation and their tests.
3. `feature/rebalance`: the `rebalance()` algorithm, its tests, the demo, and a README usage update.

---

## Open questions (need owner review)

_None._
