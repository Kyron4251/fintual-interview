/**
 * Tests for Portfolio (SPEC.md section 4, `portfolio.rebalance.test.ts`).
 *
 * This file currently covers "Construction and valuation". The rebalance
 * business cases, rules and invariants are added in feature/rebalance.
 */
import { describe, expect, it } from 'vitest';
import { Portfolio } from '../src/portfolio.ts';
import { Stock } from '../src/stock.ts';
import type { Holding } from '../src/types.ts';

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
