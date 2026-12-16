/**
 * Tests for Stock (SPEC.md section 4, `stock.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { Stock } from '../src/stock.ts';

describe('Stock', () => {
  it('exposes its symbol and returns the current price in cents', () => {
    const meta = new Stock('META', 50000); // $500.00
    expect(meta.symbol).toBe('META');
    expect(meta.currentPrice()).toBe(50000);
  });

  it('updatePrice changes the value returned by currentPrice', () => {
    const meta = new Stock('META', 50000);
    meta.updatePrice(75000); // $750.00
    expect(meta.currentPrice()).toBe(75000);
  });

  it('rejects an empty symbol', () => {
    expect(() => new Stock('', 50000)).toThrow(/non-empty/i);
  });

  const invalidPrices: Array<[string, number]> = [
    ['non-integer', 100.5],
    ['zero', 0],
    ['negative', -100],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ];

  it.each(invalidPrices)('rejects a %s price (D34, D41)', (_label, price) => {
    expect(() => new Stock('META', price)).toThrow(/positive integer/i);
  });

  it.each(invalidPrices)('updatePrice rejects a %s price and keeps the old one', (_label, price) => {
    const meta = new Stock('META', 50000);
    expect(() => meta.updatePrice(price)).toThrow(/positive integer/i);
    expect(meta.currentPrice()).toBe(50000);
  });
});
