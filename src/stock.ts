/**
 * Stock: a tradable asset identified by its symbol. It holds its last
 * available price in integer cents and exposes it through `currentPrice()` (D7).
 *
 * A Stock is intentionally mutable (`updatePrice`) and shared by reference:
 * every portfolio that holds or allocates this instance sees the latest
 * price without being rebuilt (D23).
 */
import { assertPositiveCents, type Cents } from './money.ts';

export class Stock {
  readonly symbol: string;
  #priceCents: Cents;

  constructor(symbol: string, priceCents: Cents) {
    if (symbol.length === 0) {
      throw new Error('Stock symbol must be a non-empty string.');
    }
    assertPositiveCents(priceCents);
    this.symbol = symbol;
    this.#priceCents = priceCents;
  }

  /** Last available price, in cents. */
  currentPrice(): Cents {
    return this.#priceCents;
  }

  /**
   * Replaces the last available price. It is validated first, so an invalid
   * price leaves the previous one untouched.
   */
  updatePrice(priceCents: Cents): void {
    assertPositiveCents(priceCents);
    this.#priceCents = priceCents;
  }
}
