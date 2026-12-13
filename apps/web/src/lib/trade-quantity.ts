/** Quantity rules on the product page: a trade buyer's minimum and case size, or the ordinary 1 to 10 for everyone else. */
export interface QuantityRule {
  min: number;
  step: number;
  max: number;
}

export function quantityRule(trade: { minQty: number; step: number } | undefined): QuantityRule {
  if (!trade) return { min: 1, step: 1, max: 10 };
  const min = Math.max(1, trade.minQty);
  const step = Math.max(1, trade.step);
  // The cart takes at most 9,999 of one item; stop on the last whole step below that.
  return { min, step, max: min + Math.floor(Math.max(0, 9999 - min) / step) * step };
}

/** The nearest allowed quantity at or above `n`, so switching to a variant with other rules never leaves a bad number. */
export function fitQuantity(n: number, { min, step, max }: QuantityRule): number {
  return Math.min(max, min + Math.ceil(Math.max(0, n - min) / step) * step);
}
