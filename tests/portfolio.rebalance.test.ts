/**
 * Tests for Portfolio (SPEC.md section 4, `portfolio.rebalance.test.ts`).
 *
 * Sections: construction and valuation, rebalance business cases, rules,
 * and invariants. Every expected value is hand-computed (D45); the comments
 * show the arithmetic, in cents unless stated otherwise.
 */
import { describe, expect, it } from 'vitest';
import { Portfolio } from '../src/portfolio.ts';
import { Stock } from '../src/stock.ts';
import type { Holding, RebalancePlan, Trade } from '../src/types.ts';

// Prices in cents: META $500.00, AAPL $200.00.
const makeStocks = () => ({
  meta: new Stock('META', 50000),
  aapl: new Stock('AAPL', 20000),
});

describe('Portfolio construction', () => {
  it('rejects negative or NaN shares (D34)', () => {
    const { meta, aapl } = makeStocks();
    const allocation = [{ stock: aapl, weight: 1 }];
    expect(() => new Portfolio([{ stock: meta, shares: -1 }], allocation)).toThrow(
      /finite non-negative/i,
    );
    expect(() => new Portfolio([{ stock: meta, shares: Number.NaN }], allocation)).toThrow(
      /finite non-negative/i,
    );
  });

  it('rejects duplicate holding symbols', () => {
    const { meta, aapl } = makeStocks();
    expect(
      () =>
        new Portfolio(
          [
            { stock: meta, shares: 1 },
            { stock: meta, shares: 2 },
          ],
          [{ stock: aapl, weight: 1 }],
        ),
    ).toThrow(/duplicate/i);
  });

  it('rejects the same symbol backed by two different Stock instances (D26)', () => {
    const heldMeta = new Stock('META', 50000);
    const allocatedMeta = new Stock('META', 50500); // same symbol, different price
    expect(
      () => new Portfolio([{ stock: heldMeta, shares: 1 }], [{ stock: allocatedMeta, weight: 1 }]),
    ).toThrow(/same Stock instance/i);
  });

  it.each([
    ['negative', -1],
    ['non-integer', 1.5],
  ])('rejects a %s sharePrecision (D33)', (_label, sharePrecision) => {
    const { meta } = makeStocks();
    expect(
      () =>
        new Portfolio([{ stock: meta, shares: 1 }], [{ stock: meta, weight: 1 }], {
          sharePrecision,
        }),
    ).toThrow(/non-negative integer/i);
  });

  it('validates the allocation', () => {
    const { meta, aapl } = makeStocks();
    expect(
      () =>
        new Portfolio(
          [{ stock: meta, shares: 1 }],
          [
            { stock: meta, weight: 0.4 },
            { stock: aapl, weight: 0.5 },
          ],
        ),
    ).toThrow(/sum to 1/i);
  });

  it('accepts shares = 0 and an empty holdings list (D30)', () => {
    const { meta, aapl } = makeStocks();
    const allocation = [{ stock: aapl, weight: 1 }];
    expect(() => new Portfolio([{ stock: meta, shares: 0 }], allocation)).not.toThrow();
    expect(() => new Portfolio([], allocation)).not.toThrow();
  });

  it('is not affected by mutating the original arrays after construction (D23)', () => {
    const { meta, aapl } = makeStocks();
    const holdings: Holding[] = [{ stock: meta, shares: 10 }];
    const allocation = [{ stock: meta, weight: 1 }];
    const portfolio = new Portfolio(holdings, allocation);

    holdings.push({ stock: aapl, shares: 10 });
    holdings[0] = { stock: meta, shares: 999 };
    allocation.length = 0;

    expect(portfolio.holdings).toHaveLength(1);
    expect(portfolio.holdings[0]?.shares).toBe(10);
    expect(portfolio.allocation).toHaveLength(1);
    expect(portfolio.totalValue()).toBe(500000); // 10 x $500.00
  });

  it('exposes frozen copies while keeping the shared Stock reference (D23)', () => {
    const { meta } = makeStocks();
    const portfolio = new Portfolio([{ stock: meta, shares: 10 }], [{ stock: meta, weight: 1 }]);
    expect(Object.isFrozen(portfolio.holdings)).toBe(true);
    expect(Object.isFrozen(portfolio.holdings[0])).toBe(true);
    expect(Object.isFrozen(portfolio.allocation)).toBe(true);
    expect(portfolio.holdings[0]?.stock).toBe(meta);
  });
});

describe('Portfolio.totalValue', () => {
  it('returns the hand-computed value of the exercise holdings', () => {
    const { meta, aapl } = makeStocks();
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
    // 10 x 50,000 + 10 x 20,000 = 700,000 cents = $7,000.00
    expect(portfolio.totalValue()).toBe(700000);
  });

  it('values fractional shares exactly', () => {
    const { meta } = makeStocks();
    const portfolio = new Portfolio([{ stock: meta, shares: 4.4 }], [{ stock: meta, weight: 1 }]);
    // 4.4 x 50,000 = 220,000 cents = $2,200.00
    expect(portfolio.totalValue()).toBe(220000);
  });

  it('truncates decimals beyond sharePrecision (D24)', () => {
    const stock = new Stock('XYZ', 10000); // $100.00
    const portfolio = new Portfolio([{ stock, shares: 1.239 }], [{ stock, weight: 1 }], {
      sharePrecision: 2,
    });
    // 1.239 -> 1.23 shares (truncated): 1.23 x 10,000 = 12,300 cents, not 12,390.
    expect(portfolio.totalValue()).toBe(12300);
  });

  it('returns 0 for a portfolio without holdings (D30)', () => {
    const { aapl } = makeStocks();
    expect(new Portfolio([], [{ stock: aapl, weight: 1 }]).totalValue()).toBe(0);
  });

  it('uses the latest price and checks the safe range at computation time (D23, D27)', () => {
    const stock = new Stock('XYZ', 100); // $1.00
    // 1,000,000 shares at p = 6 -> 1e12 share units; x 100 cents = 1e14 value units: safe.
    const portfolio = new Portfolio([{ stock, shares: 1_000_000 }], [{ stock, weight: 1 }]);
    expect(portfolio.totalValue()).toBe(100_000_000); // $1,000,000.00

    // New price $100.00: 1e12 x 10,000 = 1e16 value units > Number.MAX_SAFE_INTEGER.
    stock.updatePrice(10000);
    expect(() => portfolio.totalValue()).toThrow(/safe integer range/i);
  });
});

// ---------------------------------------------------------------------------
// Rebalance
// ---------------------------------------------------------------------------

const sell = (symbol: string, shares: number, priceCents: number, amountCents: number): Trade => ({
  symbol,
  action: 'SELL',
  shares,
  priceCents,
  amountCents,
});

const buy = (symbol: string, shares: number, priceCents: number, amountCents: number): Trade => ({
  symbol,
  action: 'BUY',
  shares,
  priceCents,
  amountCents,
});

interface Scenario {
  name: string;
  /** Precision used by `build` (default 6). The invariants need it to convert shares to units. */
  sharePrecision?: number;
  build: () => Portfolio;
  expected: RebalancePlan;
}

/**
 * The 12 business cases of SPEC.md section 4. Each scenario builds fresh
 * Stock instances, so tests never share mutable state.
 */
const businessCases: Scenario[] = [
  {
    // 1. Exercise example. META $500 x 10 = 500,000; AAPL $200 x 10 = 200,000; T = 700,000.
    // Targets: META 0.4T = 280,000; AAPL 0.6T = 420,000.
    // Sell META (500,000 - 280,000) / 50,000 = 4.4 shares = 220,000.
    // Buy AAPL (420,000 - 200,000) / 20,000 = 11 shares = 220,000. Net 0.
    name: '1. exercise example (40% META / 60% AAPL)',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      return new Portfolio(
        [
          { stock: meta, shares: 10 },
          { stock: aapl, shares: 10 },
        ],
        [
          { stock: meta, weight: 0.4 },
          { stock: aapl, weight: 0.6 },
        ],
      );
    },
    expected: {
      trades: [sell('META', 4.4, 50000, 220000), buy('AAPL', 11, 20000, 220000)],
      totalValueCents: 700000,
      netCashCents: 0,
    },
  },
  {
    // 2. Already balanced. META 4 x 50,000 = 200,000 (40%); AAPL 15 x 20,000 = 300,000 (60%).
    name: '2. already balanced',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      return new Portfolio(
        [
          { stock: meta, shares: 4 },
          { stock: aapl, shares: 15 },
        ],
        [
          { stock: meta, weight: 0.4 },
          { stock: aapl, weight: 0.6 },
        ],
      );
    },
    expected: { trades: [], totalValueCents: 500000, netCashCents: 0 },
  },
  {
    // 3. The market moved. Case 2, then META rises 50%: $500 -> $750.
    // META 4 x 75,000 = 300,000; AAPL 300,000; T = 600,000. Targets: 240,000 / 360,000.
    // Sell META 60,000 / 75,000 = 0.8 shares = 60,000. Buy AAPL 60,000 / 20,000 = 3 shares.
    name: '3. the market moved (META +50%)',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      const portfolio = new Portfolio(
        [
          { stock: meta, shares: 4 },
          { stock: aapl, shares: 15 },
        ],
        [
          { stock: meta, weight: 0.4 },
          { stock: aapl, weight: 0.6 },
        ],
      );
      meta.updatePrice(75000);
      return portfolio;
    },
    expected: {
      trades: [sell('META', 0.8, 75000, 60000), buy('AAPL', 3, 20000, 60000)],
      totalValueCents: 600000,
      netCashCents: 0,
    },
  },
  {
    // 4. Strategy change: the case 1 holdings move to 70/30. T = 700,000.
    // Targets: META 490,000; AAPL 210,000.
    // Sell META 10,000 / 50,000 = 0.2 shares. Buy AAPL 10,000 / 20,000 = 0.5 shares.
    name: '4. the user changes strategy (40/60 -> 70/30)',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      return new Portfolio(
        [
          { stock: meta, shares: 10 },
          { stock: aapl, shares: 10 },
        ],
        [
          { stock: meta, weight: 0.7 },
          { stock: aapl, weight: 0.3 },
        ],
      );
    },
    expected: {
      trades: [sell('META', 0.2, 50000, 10000), buy('AAPL', 0.5, 20000, 10000)],
      totalValueCents: 700000,
      netCashCents: 0,
    },
  },
  {
    // 5. Exiting a position: MSFT leaves the allocation.
    // META 10 x 50,000 = 500,000; AAPL 10 x 20,000 = 200,000; MSFT 5 x 40,000 = 200,000; T = 900,000.
    // Targets: META 450,000; AAPL 450,000; MSFT 0.
    // Sell all 5 MSFT = 200,000. Sell META 50,000 / 50,000 = 1 share.
    // Buy AAPL 250,000 / 20,000 = 12.5 shares.
    name: '5. exiting a position (MSFT removed)',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      const msft = new Stock('MSFT', 40000);
      return new Portfolio(
        [
          { stock: meta, shares: 10 },
          { stock: aapl, shares: 10 },
          { stock: msft, shares: 5 },
        ],
        [
          { stock: meta, weight: 0.5 },
          { stock: aapl, weight: 0.5 },
        ],
      );
    },
    expected: {
      trades: [
        sell('META', 1, 50000, 50000),
        sell('MSFT', 5, 40000, 200000),
        buy('AAPL', 12.5, 20000, 250000),
      ],
      totalValueCents: 900000,
      netCashCents: 0,
    },
  },
  {
    // 6. Adding a new stock: MSFT ($400) is not held.
    // META 10 x 50,000 = 500,000; AAPL 25 x 20,000 = 500,000; T = 1,000,000.
    // Targets: META 400,000; AAPL 400,000; MSFT 200,000.
    // Sell META 2 shares (100,000); sell AAPL 5 shares (100,000); buy MSFT 5 shares (200,000).
    name: '6. adding a new stock (MSFT)',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      const msft = new Stock('MSFT', 40000);
      return new Portfolio(
        [
          { stock: meta, shares: 10 },
          { stock: aapl, shares: 25 },
        ],
        [
          { stock: meta, weight: 0.4 },
          { stock: aapl, weight: 0.4 },
          { stock: msft, weight: 0.2 },
        ],
      );
    },
    expected: {
      trades: [
        sell('AAPL', 5, 20000, 100000),
        sell('META', 2, 50000, 100000),
        buy('MSFT', 5, 40000, 200000),
      ],
      totalValueCents: 1000000,
      netCashCents: 0,
    },
  },
  {
    // 7. Full rotation: holdings META 2 x 50,000 + AAPL 5 x 20,000; T = 200,000.
    // Allocation: GOOG ($250) 50% and MSFT ($400) 50%, so 100,000 each.
    // Sell everything; buy GOOG 4 shares and MSFT 2.5 shares.
    name: '7. full rotation',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      const goog = new Stock('GOOG', 25000);
      const msft = new Stock('MSFT', 40000);
      return new Portfolio(
        [
          { stock: meta, shares: 2 },
          { stock: aapl, shares: 5 },
        ],
        [
          { stock: msft, weight: 0.5 },
          { stock: goog, weight: 0.5 },
        ],
      );
    },
    expected: {
      trades: [
        sell('AAPL', 5, 20000, 100000),
        sell('META', 2, 50000, 100000),
        buy('GOOG', 4, 25000, 100000),
        buy('MSFT', 2.5, 40000, 100000),
      ],
      totalValueCents: 200000,
      netCashCents: 0,
    },
  },
  {
    // 8. Concentration: 100% AAPL. Sell all 10 META (500,000); buy 500,000 / 20,000 = 25 AAPL.
    name: '8. concentration (100% in one stock)',
    build: () => {
      const meta = new Stock('META', 50000);
      const aapl = new Stock('AAPL', 20000);
      return new Portfolio(
        [
          { stock: meta, shares: 10 },
          { stock: aapl, shares: 10 },
        ],
        [{ stock: aapl, weight: 1 }],
      );
    },
    expected: {
      trades: [sell('META', 10, 50000, 500000), buy('AAPL', 25, 20000, 500000)],
      totalValueCents: 700000,
      netCashCents: 0,
    },
  },
  {
    // 9a. Diversified 35/25/20/15/5, starting with everything in KO: 100 x 10,000 = 1,000,000.
    // Targets: KO 350,000; PEP 250,000; JNJ 200,000; PG 150,000; XOM 50,000.
    // Sell KO 650,000 / 10,000 = 65 shares.
    // Buy JNJ 200,000 / 25,000 = 8; PEP 250,000 / 20,000 = 12.5; PG 150,000 / 50,000 = 3;
    // XOM 50,000 / 12,500 = 4.
    name: '9a. diversified portfolio (35/25/20/15/5)',
    build: () => {
      const ko = new Stock('KO', 10000);
      const pep = new Stock('PEP', 20000);
      const jnj = new Stock('JNJ', 25000);
      const pg = new Stock('PG', 50000);
      const xom = new Stock('XOM', 12500);
      return new Portfolio(
        [{ stock: ko, shares: 100 }],
        [
          { stock: ko, weight: 0.35 },
          { stock: pep, weight: 0.25 },
          { stock: jnj, weight: 0.2 },
          { stock: pg, weight: 0.15 },
          { stock: xom, weight: 0.05 },
        ],
      );
    },
    expected: {
      trades: [
        sell('KO', 65, 10000, 650000),
        buy('JNJ', 8, 25000, 200000),
        buy('PEP', 12.5, 20000, 250000),
        buy('PG', 3, 50000, 150000),
        buy('XOM', 4, 12500, 50000),
      ],
      totalValueCents: 1000000,
      netCashCents: 0,
    },
  },
  {
    // 9b. Three-way 1/3 split. X 30 x 10,000 = 300,000; targets 100,000 each.
    // Sell X 200,000 / 10,000 = 20; buy Y 100,000 / 20,000 = 5; buy Z 100,000 / 50,000 = 2.
    // T x (1/3) is not exact in floating point (e.g. 4.9999999... units of Y): D36's
    // noise cleanup must still yield whole numbers.
    name: '9b. diversified portfolio (1/3 each)',
    build: () => {
      const x = new Stock('X', 10000);
      const y = new Stock('Y', 20000);
      const z = new Stock('Z', 50000);
      return new Portfolio(
        [{ stock: x, shares: 30 }],
        [
          { stock: x, weight: 1 / 3 },
          { stock: y, weight: 1 / 3 },
          { stock: z, weight: 1 / 3 },
        ],
      );
    },
    expected: {
      trades: [sell('X', 20, 10000, 200000), buy('Y', 5, 20000, 100000), buy('Z', 2, 50000, 100000)],
      totalValueCents: 300000,
      netCashCents: 0,
    },
  },
  {
    // 10. Small portfolio, expensive stock: ETF 2 x 5,000 = 10,000 ($100). Allocation: ETF 0%, EXP ($3,000) 100%.
    // Sell all 2 ETF = 10,000. Buy EXP 10,000 / 300,000 = 0.0333333... -> 0.033333 (floor, p = 6).
    // Cost 0.033333 x 300,000 = 9,999.9 cents -> displayed 10,000. Net exact = 0.1 cents -> displayed 0.
    name: '10. small portfolio, expensive stock (fractional buy)',
    build: () => {
      const etf = new Stock('ETF', 5000);
      const exp = new Stock('EXP', 300000);
      return new Portfolio(
        [{ stock: etf, shares: 2 }],
        [
          { stock: etf, weight: 0 },
          { stock: exp, weight: 1 },
        ],
      );
    },
    expected: {
      trades: [sell('ETF', 2, 5000, 10000), buy('EXP', 0.033333, 300000, 10000)],
      totalValueCents: 10000,
      netCashCents: 0,
    },
  },
  {
    // 11. Very expensive stock: BRK $700,000 x 1 = 70,000,000; IVV 1,400 x 50,000 = 70,000,000; T = 140,000,000.
    // Allocation 1/3 BRK, 2/3 IVV. In value units (1 cent = 1e6 vu): T = 1.4e14.
    // BRK: target 4.6666...e13, current 7e13, diff 2.3333...e13 / 7e7 = 333,333.33 units
    //   -> ceil 333,334 units = 0.333334 shares; value 333,334 x 7e7 = 23,333,380 cents.
    // IVV: target 9.3333...e13, current 7e13, diff 2.3333...e13 / 50,000 = 466,666,666.67 units
    //   -> floor 466,666,666 units = 466.666666 shares; value 23,333,333.3 cents -> 23,333,333.
    // Net exact = 23,333,380 - 23,333,333.3 = 46.7 cents -> 47: sells still cover buys (D44).
    name: '11. very expensive stock',
    build: () => {
      const brk = new Stock('BRK', 70_000_000);
      const ivv = new Stock('IVV', 50000);
      return new Portfolio(
        [
          { stock: brk, shares: 1 },
          { stock: ivv, shares: 1400 },
        ],
        [
          { stock: brk, weight: 1 / 3 },
          { stock: ivv, weight: 2 / 3 },
        ],
      );
    },
    expected: {
      trades: [
        sell('BRK', 0.333334, 70_000_000, 23_333_380),
        buy('IVV', 466.666666, 50000, 23_333_333),
      ],
      totalValueCents: 140_000_000,
      netCashCents: 47,
    },
  },
  {
    // 12. Whole shares only (p = 0). A 10 x 8,000 = 80,000; B ($100) not held. Allocation 45/55.
    // Targets: A 36,000; B 44,000.
    // Sell A 44,000 / 8,000 = 5.5 -> ceil 6 shares = 48,000. Buy B 44,000 / 1,000 = 44 shares.
    // Net +4,000 cents ($40): visible leftover cash, never an overspend (D44).
    name: '12. broker without fractional shares (sharePrecision = 0)',
    sharePrecision: 0,
    build: () => {
      const a = new Stock('A', 8000);
      const b = new Stock('B', 1000);
      return new Portfolio(
        [{ stock: a, shares: 10 }],
        [
          { stock: a, weight: 0.45 },
          { stock: b, weight: 0.55 },
        ],
        { sharePrecision: 0 },
      );
    },
    expected: {
      trades: [sell('A', 6, 8000, 48000), buy('B', 44, 1000, 44000)],
      totalValueCents: 80000,
      netCashCents: 4000,
    },
  },
];

describe('Portfolio.rebalance - business cases', () => {
  it.each(businessCases)('$name', ({ build, expected }) => {
    expect(build().rebalance()).toEqual(expected);
  });
});

describe('Portfolio.rebalance - rules', () => {
  it('orders sells before buys, each by code point, so "B" < "a" (D16, D39)', () => {
    const lowerA = new Stock('a', 1000);
    const upperB = new Stock('B', 1000);
    const lowerC = new Stock('c', 1000);
    const upperD = new Stock('D', 1000);
    // Holdings a and B (10,000 each) are fully rotated into c and D (10 shares each).
    const plan = new Portfolio(
      [
        { stock: lowerA, shares: 10 },
        { stock: upperB, shares: 10 },
      ],
      [
        { stock: lowerC, weight: 0.5 },
        { stock: upperD, weight: 0.5 },
      ],
    ).rebalance();
    expect(plan.trades.map((t) => `${t.action} ${t.symbol}`)).toEqual([
      'SELL B',
      'SELL a',
      'BUY D',
      'BUY c',
    ]);
  });

  it('uses the latest price after updatePrice (D23)', () => {
    const meta = new Stock('META', 50000);
    const aapl = new Stock('AAPL', 20000);
    const portfolio = new Portfolio(
      [
        { stock: meta, shares: 4 },
        { stock: aapl, shares: 15 },
      ],
      [
        { stock: meta, weight: 0.4 },
        { stock: aapl, weight: 0.6 },
      ],
    );
    expect(portfolio.rebalance().trades).toEqual([]); // balanced at $500
    meta.updatePrice(75000); // same numbers as business case 3
    expect(portfolio.rebalance().trades).toEqual([
      sell('META', 0.8, 75000, 60000),
      buy('AAPL', 3, 20000, 60000),
    ]);
  });

  it('throws when a price update pushes values over the safe range (D27, D35)', () => {
    const stock = new Stock('XYZ', 100);
    const other = new Stock('ABC', 100);
    const portfolio = new Portfolio(
      [{ stock, shares: 1_000_000 }],
      [
        { stock, weight: 0.5 },
        { stock: other, weight: 0.5 },
      ],
    );
    expect(() => portfolio.rebalance()).not.toThrow();
    // 1e12 share units x 10,000 cents = 1e16 value units > Number.MAX_SAFE_INTEGER.
    stock.updatePrice(10000);
    expect(() => portfolio.rebalance()).toThrow(/safe integer range/i);
  });

  it('produces no trade for a drift worth less than 1 cent (D10, D38)', () => {
    // A 1 x 10,000 and B 1 x 10,001; T = 20,001; 50/50 targets = 10,000.5 each.
    // A is 0.5 cents under its target and B 0.5 cents over: both trades are below 1 cent.
    const a = new Stock('A', 10000);
    const b = new Stock('B', 10001);
    const plan = new Portfolio(
      [
        { stock: a, shares: 1 },
        { stock: b, shares: 1 },
      ],
      [
        { stock: a, weight: 0.5 },
        { stock: b, weight: 0.5 },
      ],
    ).rebalance();
    expect(plan).toEqual({ trades: [], totalValueCents: 20001, netCashCents: 0 });
  });

  it('accepts a sub-cent shortfall when a sub-cent sell is dropped (D49)', () => {
    // Penny stocks ($0.01) so 1 share = 1 cent. A 25.7 + B 30 + C 44.3 = 100 cents.
    // Targets 25 / 25 / 50. A is 0.7 cents over: the sell is below 1 cent and is dropped.
    // Sell B 5 shares (5 cents); buy C 5.7 shares (5.7 cents -> displayed 6).
    // Net exact = 5 - 5.7 = -0.7 cents -> displayed -1.
    const a = new Stock('A', 1);
    const b = new Stock('B', 1);
    const c = new Stock('C', 1);
    const plan = new Portfolio(
      [
        { stock: a, shares: 25.7 },
        { stock: b, shares: 30 },
        { stock: c, shares: 44.3 },
      ],
      [
        { stock: a, weight: 0.25 },
        { stock: b, weight: 0.25 },
        { stock: c, weight: 0.5 },
      ],
    ).rebalance();
    expect(plan).toEqual({
      trades: [sell('B', 5, 1, 5), buy('C', 5.7, 1, 6)],
      totalValueCents: 100,
      netCashCents: -1,
    });
  });

  it('targets sum to exactly T with whole shares: no buy without money (D58)', () => {
    // 1 A at $0.01 (T = 1 cent = 1 unit at p = 0), allocation 50/50 A/B.
    // Absorber: A (tie on weight, 'A' < 'B'). B = floorClean(0.5) = 0; A = 1 - 0 = 1.
    // Both are on target: no trades. Before D58, both targets were round(0.5) = 1
    // and the plan bought 1 cent of B with no sells (netCashCents = -1).
    const a = new Stock('A', 1);
    const b = new Stock('B', 1);
    const plan = new Portfolio(
      [{ stock: a, shares: 1 }],
      [
        { stock: a, weight: 0.5 },
        { stock: b, weight: 0.5 },
      ],
      { sharePrecision: 0 },
    ).rebalance();
    expect(plan).toEqual({ trades: [], totalValueCents: 1, netCashCents: 0 });
  });

  it('the absorber takes the excess when weights sum to 1 + 9e-10 (D29, D58)', () => {
    // X 1e12 shares at $0.01: T = 1e12 cents ($10,000,000,000), p = 0.
    // Weights 0.5 / 0.5 + 9e-10 (within the 1e-9 tolerance). Absorber: Y (largest weight).
    // X target = floorClean(1e12 x 0.5) = 5e11 -> sell 5e11. Y target = 1e12 - 5e11 = 5e11 -> buy 5e11.
    // Before D58, Y's target was 5e11 + 900 and the plan overspent 900 cents ($9).
    const x = new Stock('X', 1);
    const y = new Stock('Y', 1);
    const plan = new Portfolio(
      [{ stock: x, shares: 1_000_000_000_000 }],
      [
        { stock: x, weight: 0.5 },
        { stock: y, weight: 0.5 + 9e-10 },
      ],
      { sharePrecision: 0 },
    ).rebalance();
    expect(plan).toEqual({
      trades: [
        sell('X', 500_000_000_000, 1, 500_000_000_000),
        buy('Y', 500_000_000_000, 1, 500_000_000_000),
      ],
      totalValueCents: 1_000_000_000_000,
      netCashCents: 0,
    });
  });

  it("never gives the absorber a negative target in a tiny portfolio (D58)", () => {
    // 3 A at $0.01 (T = 3 units, p = 0), five stocks at 20%. Absorber: A ('A' first on the tie).
    // Others: floorClean(3 x 0.2) = floorClean(0.6) = 0 each; A = 3 - 0 = 3 = current: no trades.
    // With rounding, the others would be round(0.6) = 1 each and A = 3 - 4 = -1.
    const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map((s) => new Stock(s, 1)) as [
      Stock,
      Stock,
      Stock,
      Stock,
      Stock,
    ];
    const plan = new Portfolio(
      [{ stock: a, shares: 3 }],
      [a, b, c, d, e].map((stock) => ({ stock, weight: 0.2 })),
      { sharePrecision: 0 },
    ).rebalance();
    expect(plan).toEqual({ trades: [], totalValueCents: 3, netCashCents: 0 });
  });

  it('returns an empty plan for a portfolio without holdings', () => {
    const aapl = new Stock('AAPL', 20000);
    expect(new Portfolio([], [{ stock: aapl, weight: 1 }]).rebalance()).toEqual({
      trades: [],
      totalValueCents: 0,
      netCashCents: 0,
    });
  });

  it('does not mutate the portfolio (D9)', () => {
    const portfolio = businessCases[0]!.build();
    const before = portfolio.holdings.map((h) => [h.stock.symbol, h.shares, h.stock.currentPrice()]);
    const first = portfolio.rebalance();
    const second = portfolio.rebalance();
    expect(second).toEqual(first);
    expect(portfolio.holdings.map((h) => [h.stock.symbol, h.shares, h.stock.currentPrice()])).toEqual(
      before,
    );
  });
});

// ---------------------------------------------------------------------------
// Invariants (D46): checked over every business case.
// ---------------------------------------------------------------------------

describe('Portfolio.rebalance - invariants', () => {
  it.each(businessCases)('$name', ({ build, sharePrecision = 6 }) => {
    const portfolio = build();
    const S = 10 ** sharePrecision; // share units per share, and value units per cent
    const plan = portfolio.rebalance();
    const toUnits = (shares: number) => Math.round(shares * S);

    // Exact positions in share units, before and after applying the plan.
    const held = new Map(portfolio.holdings.map((h) => [h.stock.symbol, toUnits(h.shares)]));
    const after = new Map(held);
    let sellValue = 0;
    let buyValue = 0;
    for (const trade of plan.trades) {
      const units = toUnits(trade.shares);
      const value = units * trade.priceCents; // value units
      const current = after.get(trade.symbol) ?? 0;
      if (trade.action === 'SELL') {
        // Never sell more shares than held (D2, D37).
        expect(units).toBeLessThanOrEqual(held.get(trade.symbol) ?? 0);
        sellValue += value;
        after.set(trade.symbol, current - units);
      } else {
        buyValue += value;
        after.set(trade.symbol, current + units);
      }
      // Amounts are whole cents, at least 1 (D10).
      expect(Number.isInteger(trade.amountCents)).toBe(true);
      expect(trade.amountCents).toBeGreaterThanOrEqual(1);
      // Shares respect the precision, checked exactly, without counting decimals.
      expect(Math.round(trade.shares * S) / S).toBe(trade.shares);
    }

    // Never spend more than raised (D2, D44): no sub-cent sell is dropped in these cases.
    expect(sellValue - buyValue).toBeGreaterThanOrEqual(0);
    expect(plan.netCashCents).toBeGreaterThanOrEqual(0);
    expect(Object.is(plan.netCashCents, -0)).toBe(false);

    // Balanced result (D48): each stock ends within its target T x weight, with a
    // tolerance of one share unit's price plus 1 cent, all in value units.
    const prices = new Map<string, number>();
    for (const { stock } of [...portfolio.holdings, ...portfolio.allocation]) {
      prices.set(stock.symbol, stock.currentPrice());
    }
    const total = [...held].reduce((sum, [symbol, units]) => sum + units * prices.get(symbol)!, 0);
    for (const [symbol, price] of prices) {
      const weight = portfolio.allocation.find((a) => a.stock.symbol === symbol)?.weight ?? 0;
      const target = total * weight;
      const value = (after.get(symbol) ?? 0) * price;
      expect(Math.abs(value - target)).toBeLessThanOrEqual(price + S);
    }
  });
});
