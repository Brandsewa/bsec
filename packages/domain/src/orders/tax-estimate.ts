/**
 * The tax the checkout page shows before the order is placed. Pure, so the browser can run it as the shopper changes
 * country, state or shipping, using the same arithmetic placeOrder uses (computeTax, calculateTax).
 */
import { computeTax, type TaxRuleRow } from "../markets/rules.ts";
import { calculateTax } from "./tax-engine.ts";

export type CheckoutTax =
  /** onlyState: the seller may deliver only within this Indian state (ADR-057). */
  | { kind: "none"; onlyState?: string }
  | { kind: "market"; included: boolean; shippingToo: boolean; rules: TaxRuleRow[]; lineAmounts: number[]; lineClassIds?: Array<string | null> | undefined }
  /** India GST: the amount does not depend on the state, which only decides how it is split on the invoice. */
  | { kind: "gst"; included: boolean; shippingTaxed: boolean; lines: Array<{ amount: number; rateBps: number }> };

export interface CheckoutTaxEstimate {
  /** True when the prices already contain the tax, so the total does not change. */
  included: boolean;
  lines: Array<{ name: string; amount: number }>;
  /** What to add to the total (0 when included). */
  added: number;
}

export function estimateCheckoutTax(tax: CheckoutTax, input: { shipping: number; codFee?: number; country: string; region: string }): CheckoutTaxEstimate {
  if (tax.kind === "market") {
    const result = computeTax({
      lineAmounts: tax.lineAmounts,
      lineClassIds: tax.lineClassIds,
      shippingAmount: input.shipping,
      taxShippingToo: tax.shippingToo,
      pricesIncludeTax: tax.included,
      country: input.country,
      region: input.region,
      rules: tax.rules,
    });
    return { included: tax.included, lines: result.lines.filter((l) => l.amount > 0), added: result.addedTotal };
  }
  if (tax.kind === "gst") {
    const result = calculateTax({
      lines: tax.lines.map((l) => ({ quantity: 1, unitPrice: l.amount, taxRateBps: l.rateBps })),
      // India GST taxes the COD fee with shipping; market tax rows do not.
      shippingTotal: input.shipping + (input.codFee ?? 0),
      shippingTaxMode: tax.shippingTaxed ? "highest_line_rate" : "none",
      pricesIncludeTax: tax.included,
    });
    return { included: tax.included, lines: result.totalTax > 0 ? [{ name: "GST", amount: result.totalTax }] : [], added: tax.included ? 0 : result.totalTax };
  }
  return { included: true, lines: [], added: 0 };
}
