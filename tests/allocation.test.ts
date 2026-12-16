/**
 * Tests for allocation validation (SPEC.md section 4, `allocation.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { validateAllocation } from '../src/allocation.ts';
import { Stock } from '../src/stock.ts';

const meta = new Stock('META', 50000);
const aapl = new Stock('AAPL', 20000);
const msft = new Stock('MSFT', 40000);

describe('validateAllocation', () => {
  it('accepts the exercise allocation (40% META / 60% AAPL)', () => {
    expect(() =>
      validateAllocation([
        { stock: meta, weight: 0.4 },
        { stock: aapl, weight: 0.6 },
      ]),
    ).not.toThrow();
  });

  it('rejects an empty allocation', () => {
    expect(() => validateAllocation([])).toThrow(/at least one/i);
  });

  it.each([
    ['negative', -0.1],
    ['greater than 1', 1.1],
    ['NaN (D34)', Number.NaN],
  ])('rejects a %s weight', (_label, weight) => {
    expect(() =>
      validateAllocation([
        { stock: meta, weight },
        { stock: aapl, weight: 1 },
      ]),
    ).toThrow(/between 0 and 1/i);
  });

  it('rejects duplicate symbols', () => {
    expect(() =>
      validateAllocation([
        { stock: meta, weight: 0.5 },
        { stock: meta, weight: 0.5 },
      ]),
    ).toThrow(/duplicate/i);
  });

  it('rejects weights that do not sum to 1', () => {
    // 0.4 + 0.5 = 0.9
    expect(() =>
      validateAllocation([
        { stock: meta, weight: 0.4 },
        { stock: aapl, weight: 0.5 },
      ]),
    ).toThrow(/sum to 1/i);
  });

  it('accepts a sum within the 1e-9 tolerance (D29)', () => {
    // 0.4 + (0.6 + 1e-10) = 1.0000000001, inside the tolerance.
    expect(() =>
      validateAllocation([
        { stock: meta, weight: 0.4 },
        { stock: aapl, weight: 0.6 + 1e-10 },
      ]),
    ).not.toThrow();
  });

  it('accepts a weight of 0 (D30)', () => {
    expect(() =>
      validateAllocation([
        { stock: meta, weight: 0 },
        { stock: aapl, weight: 1 },
      ]),
    ).not.toThrow();
  });

  it('accepts three weights of 1/3', () => {
    expect(() =>
      validateAllocation([
        { stock: meta, weight: 1 / 3 },
        { stock: aapl, weight: 1 / 3 },
        { stock: msft, weight: 1 / 3 },
      ]),
    ).not.toThrow();
  });
});
