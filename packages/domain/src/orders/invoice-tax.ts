import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { TaxRegime } from "../markets/rules.ts";

export interface OrderInvoiceTax {
  regime: TaxRegime;
  merchantCountry: string;
  /** The market tax the order was charged (orders.tax_breakdown); empty for the other regimes. */
  marketLines: Array<{ name: string; rateBps: number; amount: number }>;
  /** Whether prices included tax when the order was placed; null when the order does not say. */
  pricesIncludeTax: boolean | null;
  /** GST orders with a snapshot: whether shipping was taxed; null when the order has no snapshot. */
  shippingTaxed: boolean | null;
}

type Order = typeof schema.orders.$inferSelect;
type Item = typeof schema.orderItems.$inferSelect;

/** How an order was taxed, read from what was stored when it was placed. */
export async function orderInvoiceTax(db: Db, tenantId: string, order: Order, items: Item[]): Promise<OrderInvoiceTax> {
  const [tenant] = await db.select({ country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  const merchantCountry = (tenant?.country ?? "IN").toUpperCase();

  if (order.taxBreakdown !== null && order.taxBreakdown !== undefined) {
    const marketLines = order.taxBreakdown as OrderInvoiceTax["marketLines"];
    // Tax on top makes the total larger than goods, shipping and fee by exactly the tax.
    const beforeTax = order.subtotal - order.discountTotal + order.shippingTotal + order.codFee;
    const pricesIncludeTax = order.taxTotal === 0 ? null : order.grandTotal !== beforeTax + order.taxTotal;
    return { regime: "market", merchantCountry, marketLines, pricesIncludeTax, shippingTaxed: null };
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
    return { regime: "none", merchantCountry, marketLines: [], pricesIncludeTax: null, shippingTaxed: null };
  }

  const snapshot = items.filter((it) => it.taxableValuePaise !== null);
  const taxed = snapshot.find((it) => (it.taxPaise ?? 0) > 0);
  const pricesIncludeTax = taxed ? (taxed.taxableValuePaise ?? 0) < taxed.unitPrice * taxed.quantity - taxed.discountAmount : null;
  const lineTax = snapshot.reduce((sum, it) => sum + (it.taxPaise ?? 0), 0);
  const shippingTaxed = snapshot.length === items.length && items.length > 0 ? order.taxTotal > lineTax : null;
  return { regime: "gst", merchantCountry, marketLines: [], pricesIncludeTax, shippingTaxed };
}
