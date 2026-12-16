# SPEC — Portfolio rebalance

Single spec for the project. Each section has a **Status**: `Proposed` (waiting for owner review) or `Approved`. Sections are reviewed one by one; a section is `Approved` only after an explicit owner review of that section.
Nothing is implemented until its section is `Approved` (see [CLAUDE.md](CLAUDE.md)).

---

## 0. Decision log

Decisions already reviewed and approved by the owner.

| #   | Decision | Rationale |
|-----|----------|-----------|
| D1  | `rebalance()` returns a list of trades. Each trade has both `shares` and `amountCents`. | The redundancy saves the caller extra computations/calls. |
| D2  | Fractional shares are allowed. **Buys are rounded down and sells are rounded up** (D44), never above the held shares. The plan therefore never sells more than is held and **never spends more than the sells produce**, at any `sharePrecision`, except for a shortfall of less than 1 cent caused by dropping sub-cent sells (D49). Any surplus is reported in `netCashCents`. | Revised during the section 4 review: with whole shares, rounding both sides down could overspend by tens of dollars (e.g. −$40), not just sub-cent dust. |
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
| D14 | The plan does not try to fit buys into the sell proceeds (no budget capping). It is not needed, because D44 already guarantees that the sells cover the buys. | Avoids over-engineering. |
| D15 | Enforce a hard limit: if any internal value exceeds `Number.MAX_SAFE_INTEGER`, throw an error instead of computing an inexact result. Using `bigint` internally is a future improvement. | Monetary inaccuracy is unacceptable, and `bigint` would be over-engineering for now. |
| D16 | Trade order is deterministic: sells first, then buys, each group sorted by symbol. | Easier to test. |
| D17 | No largest remainder method. **Revised during implementation (D55) and again after the final live check (D58):** targets are truncated with `floorClean(T × weight)` to an integer **value unit**. One stock, the absorber, gets `T − Σ others` (D58), so the targets sum to exactly `T`. These are the only approximations in the algorithm. | Simple to explain. A raw float target broke exactness after the subtraction (D55); rounded targets could sum to more than `T` (D58). |
| D18 | No `tsx`: Node ≥ 24 runs TypeScript natively (type stripping). The demo runs with `node examples/demo.ts`. Code must use erasable syntax only (no `enum`, no parameter properties, `.ts` extensions in imports), enforced by `erasableSyntaxOnly`. | One dependency less. |
| D19 | No `vitest.config.ts`: Vitest defaults already discover `tests/**/*.test.ts`. | A config file that configures nothing adds noise. |
| D20 | No build step: `tsconfig.json` uses `noEmit` and is used only for type checking. | The package is not published. |
| D21 | `TradeAction` is a plain string-union type: `'BUY' \| 'SELL'`. An `as const` object is a possible future change if more actions appear. | The case is too simple to justify an object. |
| D23 | Portfolio data is read-only: `Holding`, `AllocationEntry`, `Trade` and `RebalancePlan` have `readonly` fields and `readonly` arrays, and `Portfolio` stores defensive copies of the holdings and the allocation. Read-only applies to the portfolio's own data, **not to `Stock`**, which stays mutable (`updatePrice`) and is shared by reference so that the portfolio always sees the latest price. | Prevents changing the portfolio from outside without blocking price updates. |
| D24 | Holdings are converted to share units by first removing floating-point noise (rounding `shares × 10^p` to 15 significant digits, the real precision of a `number`) and then **truncating** (floor). Decimals beyond `sharePrecision` are dropped; this is less than `10^-p` shares per holding and stays out of the plan, which is negligible. | Never sell more than held (D2); avoids the `0.3 × 10^6 = 299999.99999999994` trap without inspecting decimal places. |
| D25 | `Cents` is a plain `number` alias (not a branded type). | Simplicity; a branded type is a future improvement. |
| D26 | Holdings and allocation are matched by `symbol` (exact, case-sensitive). If a symbol appears on both sides it must be the **same `Stock` instance**; otherwise the `Portfolio` constructor throws. | Prevents two different prices for the same stock. |
| D27 | The safe-range check (D15) runs when computing (`totalValue()`, `rebalance()`), not in the constructor. | Prices can change after construction via `updatePrice()`. |
| D28 | Each `Trade` includes the `priceCents` used to compute it. | The plan is a snapshot; prices may change later. Same useful redundancy as D1. |
| D29 | Allocation weights must sum to 1 within `1e-9`. | Far above floating-point noise (~1e-16) and far below any meaningful weight (0.0000001%). |
| D30 | Allowed edge cases: a holding with `shares = 0`, an allocation weight of `0` (sell everything), and a portfolio with no holdings (value 0, no trades). | They are valid, harmless states. |
| D31 | `allocation.ts` exposes the `AllocationEntry` type and a `validateAllocation(entries)` function; there is no `Allocation` class. | A class would add no behavior. |
| D32 | Public API (`index.ts`): `Stock`, `Portfolio` and the types. `money.ts` helpers stay internal. | Small public surface. |
| D33 | `sharePrecision` must be a non-negative integer, with no arbitrary upper bound. | The safe-range check (D15/D27) already guards against overflow. |
| D34 | Every price, share quantity and weight must be finite (`Number.isFinite`). | `NaN < 0` is `false`, so a `NaN` would pass range checks unnoticed. |
| D35 | `assertSafe` checks **every** intermediate integer, not only the total. | Floating-point approximations mean that a safe `T` does not guarantee that the derived values are safe; the checks are not redundant. |
| D36 | **Revised during implementation (D55):** the divisions that produce share units for buys and sells are **exact integer divisions** (`floorDiv` for buys, `ceilDiv` for sells) of exact integer operands. Noise cleanup (`floorClean`) is used only for converting input shares (D24). | Noise cleanup cannot repair the error amplified by a subtraction; exact integers do not need repairing. |
| D37 | Sell units are capped at the held units: `min(units, heldUnits)`. | An explicit guarantee of D2, even if the noise cleanup rounds up at the edge. |
| D38 | The 1-cent minimum trade is expressed in internal units: a trade is dropped if `value < S` value units. | Removes ambiguity. |
| D39 | Symbols are sorted by code-point comparison (`<`), not `localeCompare`. | The result is the same on any machine. |
| D40 | Output rounding is half away from zero according to the sign, and `-0` is normalized to `0`. | `Math.round(-0.5)` returns `-0`, which does not round away from zero. |
| D41 | `assertCents` is renamed `assertPositiveCents`; its only use is validating prices. | Clearer name. |
| D42 | Tests match only a stable, meaningful fragment of an error message (substring or regex), never the full text. | Rewording a message must not break the tests. |
| D43 | Validation errors are standard `Error`s with descriptive messages. A custom error class is a future improvement. | Simplicity. |
| D44 | Sell units are rounded **up** and buy units **down**, symmetrically: `ceilDiv` / `floorDiv` (D36, D55). Sells are still capped at the held units (D37). | Guarantees that sell proceeds cover the buys at any precision. As a consequence, a sold stock may end up slightly below its target (by less than one share unit). |
| D45 | Test expectations are hand-computed, never recomputed with the algorithm's own formula. | A test that repeats the algorithm cannot catch the algorithm's bugs. |
| D46 | Invariants are checked over a fixed, hand-picked scenario table (`it.each`). Property-based testing is a future improvement. | No extra dependency. |
| D47 | No coverage target or coverage tooling for now; future improvement. | Scope. |
| D48 | Instead of testing internal targets, tests apply the plan to the holdings and check that each stock ends near `T × weight`. | Tests what actually matters (a balanced portfolio) through the public API. |
| D49 | Accepted edge case: dropping a sell worth less than 1 cent (D10) can leave the buys short by less than 1 cent, which may display as `netCashCents = -1`. This is documented, not compensated. | Sub-cent trades cannot be executed, and compensating for them would reintroduce budget capping (D14). Simple and honest. |
| D50 | Implementation is split into four small PRs: money helpers, domain model, rebalance, demo & docs. | Small PRs are easier to review; the numeric foundation is reviewed alone. |
| D51 | Tests first: each PR has a failing-tests commit followed by the implementation commit. | Shows that the tests come from the spec, not from the code. |
| D52 | Definition of done: typecheck and tests pass, comments cite the decisions (`Dxx`), no deviations from the spec. The owner reviews the diff on GitHub. | Traceability between code and spec. |
| D53 | A CI workflow on GitHub Actions runs typecheck and tests on PRs and on `main`. | Reviewers can see that the tests pass without cloning. |
| D54 | The LLM conversation is exported to `docs/llm-conversations/` and linked from the README, after owner review. | Required by the exercise. |
| D55 | **Finding during implementation.** With a raw float target, the noise cleanup was not enough: in business case 4 (70/30), `T × 0.7 = 489999999999.99994`. After subtracting the current value (`10000000000.00006`) and dividing by the price, the result was `200000.0000000012` units. That error survives a 15-significant-digit cleanup, and `ceil` sold `200001` units instead of `200000`. Fix: round the target to an integer value unit (D17), so the difference is an exact integer, and divide with `floorDiv` / `ceilDiv` (D36). See section 3, "Why exact integer division". | A subtraction amplifies the relative error of a float (catastrophic cancellation). The hand-computed test caught it, as intended (D45). |
| D56 | `ceilClean` is removed: after D55 nothing uses it (sells use `ceilDiv`). | No dead code. |
| D57 | **Finding in the final live check.** `toShareUnits` throws if `shares × 10^p >= 10^15`. Beyond that, the 15-significant-digit noise cleanup (D24) can change the integer part. For example, `1,234,567,890.123456` shares at p = 6 became `…460` units instead of `…456` (+4), which could sell more than is held. At p = 6 the limit is 1,000,000,000 shares per holding. | A limit that throws is preferred over a new rule. It is the same principle as D15: refuse rather than compute an inexact result. |
| D58 | **Finding in the final live check.** Rounded targets could sum to more than `T`, so the plan could spend more than it raised. Two cases: (1) with whole shares, holding 1 A at $0.01 under a 50/50 A/B allocation, both targets were `round(0.5) = 1`, and the plan bought 1 cent of B with no sells (`netCashCents = -1`); (2) with weights summing to `1 + 9e-10` (within D29), a $10,000,000,000 portfolio overspent $9. Fix: every target is truncated (`floorClean`), and the **absorber**, the allocated stock with the largest weight (ties broken by code-point symbol), gets `T − Σ others`. The targets then sum to exactly `T`, at any weight sum within D29. Truncation keeps the remainder non-negative; rounding could make the absorber's target negative in tiny portfolios (e.g. `T = 3` units across five 20% weights). | Restores D2 strictly (except D49). One stock absorbs the remainder; this is not a distribution method. |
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

**Status:** Approved

```ts
/** Integer amount of cents. */
type Cents = number;   // plain alias (D25)

class Stock {
  readonly symbol: string;
  constructor(symbol: string, priceCents: Cents);
  /** Last available price, in cents. */
  currentPrice(): Cents;
  /** Updates the last available price. */
  updatePrice(priceCents: Cents): void;
}

interface Holding {
  readonly stock: Stock;       // shared reference: Stock stays mutable (D23)
  readonly shares: number;     // >= 0; decimals beyond sharePrecision are truncated (D24)
}

interface AllocationEntry {
  readonly stock: Stock;
  readonly weight: number;     // fraction in [0, 1]
}

interface PortfolioOptions {
  sharePrecision?: number;   // default 6
}

type TradeAction = 'BUY' | 'SELL';   // D21

interface Trade {
  readonly symbol: string;
  readonly priceCents: Cents;     // price used for this trade (D28)
  readonly action: TradeAction;
  readonly shares: number;        // > 0
  readonly amountCents: Cents;    // >= 1 (D10)
}

interface RebalancePlan {
  readonly trades: readonly Trade[];             // sells first, then buys; each group sorted by symbol (D16)
  readonly totalValueCents: Cents;      // portfolio value before rebalancing (rounded for output only)
  readonly netCashCents: Cents;         // sell proceeds − buy cost, rounded for output; >= 0 except a sub-cent shortfall (D2, D44, D49)
}

class Portfolio {
  readonly holdings: readonly Holding[];          // defensive copy (D23)
  readonly allocation: readonly AllocationEntry[]; // defensive copy (D23)
  constructor(holdings: readonly Holding[], allocation: readonly AllocationEntry[], options?: PortfolioOptions);
  totalValue(): Cents;
  rebalance(): RebalancePlan;
}
```

### Validation rules (constructors throw descriptive errors)

- `Stock`:
  - `symbol` is non-empty.
  - `priceCents` is a positive integer.
- `Holding`:
  - `shares >= 0`. Decimal places are not inspected; extra decimals are truncated (D24). `shares = 0` is allowed (D30).
  - No duplicate symbols.
- `Portfolio`: a symbol present in both holdings and allocation must be the same `Stock` instance (D26). An empty holdings list is allowed (D30).
- Safe range (D15, D27): checked when computing, not at construction. `totalValue()` and `rebalance()` throw if the total value in value units exceeds `Number.MAX_SAFE_INTEGER`. With `sharePrecision = 6` that is about $90,000,000.
- `Allocation`:
  - Non-empty.
  - Each `weight` is in `[0, 1]`; `0` is allowed (D30).
  - No duplicate symbols.
  - Weights sum to `1` within a tolerance of `1e-9` (D29).
- `sharePrecision`: a non-negative integer (`0` means whole shares only), default `6` (D33).

---

## 3. Methods

**Status:** Approved

Errors: every validation failure throws a standard `Error` with a descriptive message (D43).

### Internal units (D13)

Let `p = sharePrecision` and `S = 10^p`.

- **Share units:** `shareUnits = toShareUnits(shares, p)`. This is an exact integer: floating-point noise is removed and extra decimals are truncated (D24).
- **Value units:** `valueUnits = shareUnits × priceCents`. This is an exact integer, where 1 value unit = `1/S` cents, so **1 cent = `S` value units**.
- Holdings are valued in these integers. Targets are truncated to integer value units, and an absorber stock takes the remainder so they sum to exactly `T` (D17, D58). Every later step is exact integer arithmetic. Rounding to whole cents happens only in the output step.

### `new Stock(symbol, priceCents)`
1. `symbol` must be a non-empty string.
2. `priceCents` is validated with `assertPositiveCents`.
3. Stores both values.

### `Stock.updatePrice(priceCents): void`
Validates with `assertPositiveCents`, then replaces the stored price. Because `Stock` is shared by reference (D23), every portfolio holding it sees the new price.

### `Stock.currentPrice(): Cents`
Returns the stored last price.

### `validateAllocation(entries): void`
Throws if any of these fails:
1. The list is non-empty.
2. Every `weight` is finite (`Number.isFinite`) and in `[0, 1]` (D34).
3. There are no duplicate symbols.
4. `|Σ weight − 1| <= 1e-9` (D29).

### `new Portfolio(holdings, allocation, options?)`
1. `sharePrecision = options?.sharePrecision ?? 6`. It must be a non-negative integer (D33).
2. **Holdings:** every `shares` is finite and `>= 0` (D34), and there are no duplicate symbols.
3. **Allocation:** `validateAllocation(allocation)`.
4. **Identity (D26):** every symbol present in both lists must refer to the same `Stock` instance.
5. **Defensive copies (D23):** the arrays and the entry objects are copied and frozen, but the `Stock` references are kept as they are.
6. No value is computed here; the safe-range checks run at computation time (D27).

### `Portfolio.totalValue(): Cents`
1. For each holding, compute `shareUnits` and `valueUnits`.
2. `T = Σ valueUnits`.
3. Every intermediate value is checked with `assertSafe` (D35).
4. Returns `valueUnitsToCents(T)`, which is rounded for output only.

### `Portfolio.rebalance(): RebalancePlan`

1. **Total value** `T = Σ valueUnits_i` (exact), as in `totalValue()`.
2. **Target values** in value units (D17, D55, D58):
   - The **absorber** is the allocated stock with the largest weight, with ties broken by code-point symbol.
   - Every other allocated stock gets `target_i = floorClean(T × weight_i)`; stocks that are held but not allocated get `0`.
   - The absorber gets `T − Σ others`, so `Σ target_i = T` exactly. The remainder is never negative, because the other targets are truncated.
   - A stock held but not allocated has `target = 0`.
   - A stock allocated but not held has `current = 0`.
3. **Current value:** `current_i = valueUnits_i` (exact).
4. **Sells** (where `current_i > target_i`):
   - If `target_i = 0`, sell **all** held share units.
   - Otherwise, `units = ceilDiv(current_i − target_i, price_i)`: an exact integer division rounded **up** (D36, D44). It is capped with `units = min(units, heldUnits)` to guarantee D2 explicitly (D37).
   - `value = units × price_i` (exact integer).
5. **Buys** (where `target_i > current_i`):
   - `units = floorDiv(target_i − current_i, price_i)`: an exact integer division rounded down (D36).
   - `value = units × price_i` (exact integer).
   - There is no budget capping (D14): because sells round up and buys round down, the sells always cover the buys.
6. **Minimum trade (D10, D38):** trades with `units = 0` or with `value < S` (less than 1 cent) are dropped. A position worth less than 1 cent that falls outside the allocation is therefore left as is; this deviation is negligible.
7. **Net cash:** `netCash = Σ sell value − Σ buy value`. It is `>= 0` (D2, D44), except for a shortfall of less than 1 cent when a sub-cent sell was dropped (D49). With whole shares (`p = 0`) the surplus can be up to roughly one share price per trade, and it is reported, not hidden.
8. **Safe range (D35):** `assertSafe` checks every intermediate value: share units, value units, `T`, each target, each difference, each `units`, each `units × price`, and the sums. The checks are not redundant, because the floating-point approximations in the targets and divisions mean that a safe `T` does not guarantee that the derived values are safe.
9. **Order (D16, D39):** sells first, then buys. Each group is sorted by symbol using code-point comparison (`<`), not `localeCompare`, so the result does not depend on the machine's locale.
10. **Output conversion**, the only rounding step:
    - `shares = fromShareUnits(units, p)`.
    - `priceCents` is the price used (D28).
    - `amountCents`, `totalValueCents` and `netCashCents` are computed with `valueUnitsToCents`.
    - Because each figure is rounded independently, displayed amounts may not add up to the displayed total by ±1 cent. The underlying values are exact.

### Helpers (`money.ts`, internal)
- `cleanNoise(x)`: rounds `x` to 15 significant digits, the real precision of a `number`, to remove floating-point noise such as `299999.99999999994 → 300000`.
- `floorClean(x)`: `Math.floor(cleanNoise(x))`. Used only to convert input shares (D24).
- `floorDiv(a, b)` / `ceilDiv(a, b)`: exact integer division rounded down / up. Both operands must be safe integers and `b > 0`; otherwise they throw (D55).

### Why exact integer division (D55)

The first implementation kept the target as a raw float and cleaned the noise after dividing. Business case 4 showed that this is not enough:

```
T × 0.7                   = 489999999999.99994          (float, tiny relative error)
current − target          = 10000000000.00006           (same absolute error, much larger relative error)
÷ price (50,000)          = 200000.0000000012 units     (survives a 15-significant-digit cleanup)
ceil                      = 200001 units                (one unit too many)
```

A subtraction keeps the absolute error but shrinks the number, so the relative error grows. No fixed-digit cleanup can undo that reliably.

The fix keeps one approximation and makes everything after it exact:

1. `target = floorClean(T × weight)`: an integer, with the remainder assigned to the absorber so the targets sum to `T` (D58; the first fix used `Math.round`, see D58 for why it changed).
2. `current − target`: the difference of two integers, which is exact.
3. `floorDiv` / `ceilDiv` (difference, price): an exact integer division.

**Why `Math.floor(a / b)` is exact for safe integers.** `a / b` is correctly rounded. For `floor` to be wrong, a true quotient just below an integer `k` (`k − 1/b`) would have to round up to `k`. That requires `1/b` to be smaller than half the spacing between doubles near `k`, i.e. `b > 2^53 / k`, so `a ≈ k·b > 2^53`. The safe-range checks (D35) forbid that. So `floorDiv` is `Math.floor(a / b)` with its preconditions asserted. `ceilDiv` is `floorDiv` plus one when the division is not exact (`q·b ≠ a`). This was also verified empirically against `BigInt` on ~9 million random safe-integer pairs.
- `toShareUnits(shares, p)`: throws if `shares × 10^p >= 10^15` (D57); otherwise `floorClean(shares × 10^p)`.
- `fromShareUnits(units, p)`: `units / 10^p`, for output.
- `valueUnitsToCents(v, p)`: converts value units to whole cents, rounding half away from zero according to the sign; `-0` is normalized to `0` (D40). This is the only rounding function.
- `assertSafe(n)`: throws if `|n| > Number.MAX_SAFE_INTEGER` (D15, D35).
- `assertPositiveCents(value)`: throws unless `value` is a finite integer `> 0` (D41).

---

## 4. Tests

**Status:** Approved

### Conventions
- **Hand-computed expectations (D45).** Expected values are concrete numbers worked out by hand and written into the test. A test never recomputes them with the algorithm's own formula.
- **Fixed scenario table for invariants (D46).** Invariants are checked over a hand-picked table of scenarios using `it.each`. Property-based testing (e.g. `fast-check`) is a future improvement.
- **Error messages** are matched by a stable fragment, never the full text (D42).
- **One test file per module**, following section 1.
- **No coverage target** or coverage tooling for now; this is a future improvement (D47).

### `stock.test.ts`
- `currentPrice()` returns the price.
- `updatePrice()` changes the value that `currentPrice()` returns.
- The constructor rejects:
  - an empty symbol;
  - a price that is non-integer, `0`, negative, `NaN` or `Infinity` (D34, D41).
- `updatePrice()` applies the same validation.

### `allocation.test.ts`
- `validateAllocation` rejects:
  - an empty allocation;
  - a negative weight, a weight `> 1` or a `NaN` weight (D34);
  - duplicate symbols;
  - weights whose sum ≠ 1.
- `validateAllocation` accepts:
  - a sum of `1 ± 1e-10` (D29);
  - a weight of `0` (D30);
  - three weights of `1/3`.

### `money.test.ts`
- `cleanNoise` / `floorClean` (D24):
  - `floorClean(299999.99999999994) = 300000`;
  - genuine fractions are still floored (`2.5 → 2`).
- `floorDiv` / `ceilDiv` (D36, D55):
  - exact quotients: `floorDiv(10, 5) = ceilDiv(10, 5) = 2`;
  - non-exact quotients: `floorDiv(11, 5) = 2`, `ceilDiv(11, 5) = 3`;
  - business case 4's numbers: `ceilDiv(10000000000, 50000) = 200000`;
  - boundary operands near `Number.MAX_SAFE_INTEGER` (e.g. `a = k·b ± 1`) give the exact result;
  - throw on non-integer, unsafe or non-positive divisor operands.
- `toShareUnits`:
  - `0.3` and `1.000001` convert exactly at `p = 6`;
  - extra decimals are truncated, never rounded up (`1.2345678 → 1234567`);
  - `999,999,999.999999` shares at `p = 6` (`10^15 − 1` units) converts exactly; `1,000,000,000` and `1,234,567,890.123456` throw (D57).
- `fromShareUnits` converts units back to shares (`300000 → 0.3` at `p = 6`).
- `valueUnitsToCents` (D40):
  - rounds half away from zero: `0.5 → 1`, `-0.5 → -1`;
  - `-0.3` cents gives `0`, not `-0`.
- `assertSafe` throws above `Number.MAX_SAFE_INTEGER`.
- `assertPositiveCents` rejects non-integer, zero, negative and non-finite values.

### `portfolio.rebalance.test.ts`

**Construction and valuation**
- The constructor rejects:
  - negative or `NaN` shares;
  - duplicate holding symbols;
  - the same symbol backed by two different `Stock` instances (D26);
  - a `sharePrecision` that is negative or non-integer (D33).
- The constructor accepts `shares = 0` and an empty holdings list (D30).
- Mutating the original arrays after construction does not affect the portfolio (D23).
- `totalValue()` returns a known hand-computed value.
- A holding with more decimals than `sharePrecision` is truncated (D24).

**Business cases**
1. **Exercise example (40/60).**
   - Setup: META $500 and AAPL $200; holdings of 10 META + 10 AAPL, for a total of $7,000.
   - Expected: sell 4.4 META ($2,200), buy 11 AAPL ($2,200), `netCash = 0`.
2. **Already balanced.** No trades are produced.
3. **The market moved.** Same holdings, but one stock rose 50%. The plan sells part of the winner and buys the loser.
4. **The user changes strategy.** The same holdings go from 40/60 to 70/30.
5. **Exiting a position.** A stock is removed from the allocation: it is sold entirely and the proceeds go to the others according to their weights.
6. **Adding a new stock.** A stock that is not held is bought, financed by selling part of the others.
7. **Full rotation.** None of the held stocks is in the allocation: sell everything, buy everything new.
8. **Concentration.** A 100% single-stock allocation.
9. **Diversified portfolio.**
   - Five stocks weighted 35/25/20/15/5 end up at their weights.
   - Also a three-way `1/3` split.
10. **Small portfolio, expensive stock.** $100 invested and an allocation that includes a $3,000 stock: a fractional buy of `0.0333…` shares.
11. **Very expensive stock** (e.g. ~$700,000 per share): the plan still never spends more than it raises.
12. **Broker without fractional shares** (`sharePrecision = 0`).
    - Setup: A $80 × 10 shares, B $10 × 0 shares, allocation 45/55.
    - Expected: sell **6** A ($480; 5.5 shares rounded up), buy **44** B ($440), `netCash = +$40`.
    - The leftover cash is visible in the plan.

**Rules**
- **Ordering:** sells come before buys, and each group is sorted by code-point comparison, including a case where `'B' < 'a'` (D16, D39).
- **Price snapshot:** each trade carries the `priceCents` used (D28).
- **Price updates:** an `updatePrice()` is reflected in the next `rebalance()` (D23).
- **Safe range:** an `updatePrice()` that pushes the portfolio over the safe limit makes `totalValue()` and `rebalance()` throw (D27, D35).
- **Minimum trade:** a drift worth less than 1 cent produces no trade, and no trade has `0` shares (D10, D38).
- **Dropped sub-cent sell (D49):** a hand-built case where a sub-cent sell is dropped yields a shortfall of less than 1 cent.
- **Targets sum to exactly `T` (D58):**
  - whole shares, 1 A at $0.01 under a 50/50 A/B allocation: no trades (before the fix, it bought 1 cent of B with no sells);
  - weights summing to `1 + 9e-10` on a $10,000,000,000 portfolio: the absorber takes the excess and `netCashCents = 0` (before the fix, −$9);
  - `T = 3` units across five 20% weights: the absorber's target is never negative.
- **Empty portfolio:** a portfolio with no holdings produces no trades.
- **Purity:** `rebalance()` does not mutate the portfolio (D9).

**Invariants** (checked with `it.each` over the business cases above; D46)
- Never sell more shares than held.
- **Never spend more than raised (D2, D49):** the exact `netCash` is `> −1 cent` (i.e. `> −S` value units, checked from the trades' `shares × priceCents`), and it is `>= 0` whenever no sub-cent sell was dropped.
- **Balanced result (D48):** after applying the plan to the holdings, each stock's value is within its target `T × weight`.
  - Tolerance: one share unit's price (rounding of that stock's trade) plus 1 cent (the minimum trade).
  - With `sharePrecision = 0`, the tolerance is one whole share's price.
- Every `amountCents` is an integer and `>= 1`.
- Shares respect the precision, checked exactly as `Math.round(shares × S) / S === shares`, without counting decimals.
- `netCashCents` is never `-0`.

---

## 5. Implementation

**Status:** Approved

### Branches / PRs (D50)

| # | Branch | Content |
|---|--------|---------|
| 0 | `feature/project-skeleton` | Done (PR #2). |
| 1 | `feature/money-helpers` | `money.ts` + `money.test.ts`: noise cleanup, units, output rounding, safe range. This is the numeric foundation and the riskiest part, so it is reviewed alone. Also adds the CI workflow (D53). |
| 2 | `feature/domain-model` | `types.ts`, `stock.ts`, `allocation.ts`, the `Portfolio` constructor and `totalValue()`, with their tests. Removes `--passWithNoTests`. |
| 3 | `feature/rebalance` | `rebalance()`: the 12 business cases, the rules and the invariants. |
| 4 | `feature/demo-and-docs` | `examples/demo.ts`, the README usage section and the LLM conversations (D54). |

### Workflow per PR
- **Tests first (D51).** Each PR has two commits:
  1. the tests, written from the spec with hand-computed expectations (D45), which fail at this point;
  2. the implementation that makes them pass.
- **Definition of done (D52):**
  - `npm run typecheck` and `npm test` pass (locally and in CI);
  - comments and JSDoc explain the *why* and cite the decision they implement (e.g. `// D44: ...`);
  - there are no deviations from the spec. Anything the spec does not cover is raised with the owner before coding.
- **Review:** the owner reviews the diff on GitHub. The PR is merged only by the owner.

### CI (D53)
A GitHub Actions workflow (`.github/workflows/ci.yml`) runs `npm ci`, `npm run typecheck` and `npm test` on every pull request and on pushes to `main`.

### LLM conversations (D54)
In PR 4, the Claude Code conversation is exported to Markdown under `docs/llm-conversations/` and linked from the README. The owner reviews the export before it is published. The exact format is decided in that PR.

---

## Open questions (need owner review)

_None._
