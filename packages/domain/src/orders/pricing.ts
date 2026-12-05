/**
 * The one place an order's money is worked out. The cart page, the checkout page and placeOrder all call it, so the
 * total a shopper sees is the total they are charged. All amounts are paise.
 */
export interface PricingDiscount {
  /** The kind of code: "free_shipping" waives the shipping charge, anything else reduces the goods total. */
  type: string;
  /** For goods discounts: the amount off. Ignored for free shipping. */
  discountAmount: number;
  /** For free shipping: waive at most this much of the shipping charge. Missing means all of it. */
  maxShipping?: number | null | undefined;
}

/** What `priceOrder` takes, from the discounts a cart carries. The one place the cart shape is turned into pricing input. */
export function toPricingDiscounts(discounts: ReadonlyArray<{ type: string; amount: number; maxShipping?: number | null | undefined }> | null | undefined): PricingDiscount[] {
  return (discounts ?? []).map((d) => ({ type: d.type, discountAmount: d.amount, maxShipping: d.maxShipping ?? null }));
}

export interface OrderPricing {
  subtotal: number;
  /** Amount taken off the goods (percent / fixed codes). */
  discountTotal: number;
  /** Shipping actually charged (0 when a free-shipping code applies). */
  shippingTotal: number;
  /** Shipping that a free-shipping code waived. */
  shippingDiscount: number;
  codFee: number;
  grandTotal: number;
  /** What the code is worth to the shopper in total (goods discount plus waived shipping): what gets recorded as redeemed. */
  discountValue: number;
}

export function priceOrder(input: {
  subtotal: number;
  shipping: number;
  codFee: number;
  /** One discount (kept for callers that only ever have one). */
  discount?: PricingDiscount | null | undefined;
  /** Every applied discount: goods discounts add up (never below zero), any free-shipping one waives the shipping charge. */
  discounts?: PricingDiscount[] | null | undefined;
}): OrderPricing {
  const subtotal = Math.max(0, Math.round(input.subtotal));
  const shipping = Math.max(0, Math.round(input.shipping));
  const codFee = Math.max(0, Math.round(input.codFee));
  const all = [...(input.discounts ?? []), ...(input.discount ? [input.discount] : [])];

  const waivers = all.filter((d) => d.type === "free_shipping");
  const freeShipping = waivers.length > 0;
  const goods = all.filter((d) => d.type !== "free_shipping").reduce((sum, d) => sum + Math.max(0, Math.round(d.discountAmount)), 0);
  const discountTotal = Math.min(subtotal, goods);
  // A cap ("free shipping up to 100") waives only that much; the best waiver among those present counts.
  const shippingDiscount = freeShipping ? Math.max(...waivers.map((d) => (d.maxShipping != null ? Math.min(shipping, Math.max(0, Math.round(d.maxShipping))) : shipping))) : 0;
  const shippingTotal = shipping - shippingDiscount;

  return {
    subtotal,
    discountTotal,
    shippingTotal,
    shippingDiscount,
    codFee,
    grandTotal: subtotal - discountTotal + shippingTotal + codFee,
    discountValue: discountTotal + shippingDiscount,
  };
}

/** Splits a goods discount across order lines in proportion to their totals; the last line takes the rounding remainder. */
export function allocateDiscount(lineTotals: number[], discountTotal: number): number[] {
  const sum = lineTotals.reduce((a, b) => a + b, 0);
  if (discountTotal <= 0 || sum <= 0) return lineTotals.map(() => 0);
  let allocated = 0;
  return lineTotals.map((line, i) => {
    if (i === lineTotals.length - 1) return discountTotal - allocated;
    const share = Math.floor((line * discountTotal) / sum);
    allocated += share;
    return share;
  });
}

// The checkout page computes tax in the browser, so it ships with the pricing entry point.
export { estimateCheckoutTax, type CheckoutTax, type CheckoutTaxEstimate } from "./tax-estimate.ts";
export { canDeliverTo, deliveryRefusal } from "./gst-status.ts";
