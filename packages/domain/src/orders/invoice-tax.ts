import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { TaxRegime } from "../markets/rules.ts";
import { isGstExempt, toGstStatus } from "./gst-status.ts";

export interface OrderInvoiceTax {
  regime: TaxRegime;
  merchantCountry: string;
  /** The market tax the order was charged (orders.tax_breakdown); empty for the other regimes. */
  marketLines: Array<{ name: string; rateBps: number; amount: number }>;
  /** Whether prices included tax when the order was placed; null when the order does not say. */
  pricesIncludeTax: boolean | null;
  /** GST orders with a snapshot: whether shipping was taxed; null when the order has no snapshot. */
  shippingTaxed: boolean | null;
  /** False when a COD order added GST on shipping but not on its fee (placed before the fee was taxed); otherwise null. */
  codFeeTaxed: false | null;
}

type Order = typeof schema.orders.$inferSelect;
type Item = typeof schema.orderItems.$inferSelect;

/** How an order was taxed, read from what was stored when it was placed. */
export async function orderInvoiceTax(db: Db, tenantId: string, order: Order, items: Item[]): Promise<OrderInvoiceTax> {
  const [tenant] = await db.select({ country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  const merchantCountry = (tenant?.country ?? "IN").toUpperCase();

  // Placed while the seller could not collect GST (ADR-057): no tax, whatever the settings say today.
  if (isGstExempt(toGstStatus(order.gstStatus))) {
    return { regime: "none", merchantCountry, marketLines: [], pricesIncludeTax: null, shippingTaxed: null, codFeeTaxed: null };
  }

  if (order.taxBreakdown !== null && order.taxBreakdown !== undefined) {
    const marketLines = order.taxBreakdown as OrderInvoiceTax["marketLines"];
    // Tax on top makes the total larger than goods, shipping and fee by exactly the tax.
    const beforeTax = order.subtotal - order.discountTotal + order.shippingTotal + order.codFee;
    const pricesIncludeTax = order.taxTotal === 0 ? null : order.grandTotal !== beforeTax + order.taxTotal;
    return { regime: "market", merchantCountry, marketLines, pricesIncludeTax, shippingTaxed: null, codFeeTaxed: null };
  }

  let isBaseMarket = true;
  if (order.marketId) {
    const [market] = await db
      .select({ isBase: schema.markets.isBase })
      .from(schema.markets)
      .where(and(eq(schema.markets.tenantId, tenantId), eq(schema.markets.id, order.marketId)))
      .limit(1);
    isBaseMarket = market?.isBase ?? true;
  }
  if (merchantCountry !== "IN" || !isBaseMarket) {
    return { regime: "none", merchantCountry, marketLines: [], pricesIncludeTax: null, shippingTaxed: null, codFeeTaxed: null };
  }

  const snapshot = items.filter((it) => it.taxableValuePaise !== null);
  const taxed = snapshot.find((it) => (it.taxPaise ?? 0) > 0);
  const pricesIncludeTax = taxed ? (taxed.taxableValuePaise ?? 0) < taxed.unitPrice * taxed.quantity - taxed.discountAmount : null;
  const lineTax = snapshot.reduce((sum, it) => sum + (it.taxPaise ?? 0), 0);
  const complete = snapshot.length === items.length && items.length > 0;
  const chargesTax = order.taxTotal - lineTax;
  // With no shipping charge and no tax beyond the lines, the order does not say how its COD fee should be treated.
  const unknown = order.codFee > 0 && order.shippingTotal === 0 && chargesTax === 0;
  const shippingTaxed = complete && !unknown ? chargesTax > 0 : null;

  const rate = snapshot.reduce((max, it) => ((it.taxPaise ?? 0) > 0 ? Math.max(max, it.taxRateBps) : max), 0);
  const addedOn = (amount: number) => Math.round((amount * rate) / 10_000);
  const feeLeftOut =
    complete && order.codFee > 0 && pricesIncludeTax === false && chargesTax === addedOn(order.shippingTotal) && chargesTax !== addedOn(order.shippingTotal + order.codFee);
  return { regime: "gst", merchantCountry, marketLines: [], pricesIncludeTax, shippingTaxed, codFeeTaxed: feeLeftOut ? false : null };
}
