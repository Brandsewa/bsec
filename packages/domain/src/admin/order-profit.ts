import { and, asc, eq, like, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { OrderProfit } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";

const MONEY_RECEIVED = ["captured", "paid", "cod_collected", "partially_refunded", "refunded"];

export interface ProfitInput {
  grandTotal: number;
  taxTotal: number;
  /** Money sent back, tax included. */
  refunded: number;
  /** Store currency per one unit of the order currency. */
  rate: number;
  status: string;
  paymentStatus: string;
  productCost: number;
  /** Shipping charged on the order, counted as what the store pays to ship it. */
  shippingTotal: number;
  /** Cost of goods that came back to stock. */
  restockedCost: number;
  extraCosts: number;
}

/**
 * Profit of one order: what the store keeps (total less tax and refunds) minus the goods, the shipping and the
 * order's own costs. Tax is never income. A cancelled, unpaid order sells nothing, so only its recorded costs count against it.
 */
export function computeOrderProfit(i: ProfitInput) {
  const sold = i.status !== "cancelled" || MONEY_RECEIVED.includes(i.paymentStatus);
  const exTaxShare = i.grandTotal > 0 ? Math.max(0, i.grandTotal - i.taxTotal) / i.grandTotal : 0;
  const revenue = sold ? Math.round((i.grandTotal - i.refunded) * exTaxShare * i.rate) : 0;
  const productCost = i.status === "cancelled" ? 0 : Math.max(0, i.productCost - i.restockedCost);
  const shippingCost = i.status === "cancelled" ? 0 : Math.round(i.shippingTotal * exTaxShare * i.rate);
  const profit = revenue - productCost - shippingCost - i.extraCosts;
  return {
    revenue,
    productCost,
    shippingCost,
    profit,
    marginPercent: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null,
    projected: sold && !MONEY_RECEIVED.includes(i.paymentStatus),
  };
}

/** The profit card of the order page: revenue, product cost, the order's own costs and what is left. */
export async function getAdminOrderProfit(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<OrderProfit> {
  assertPermission(ctx, "orders.read");
  assertPermission(ctx, "finance.read");

  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [order] = await tx
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)))
      .limit(1);
    if (!order) throw new Error("Not Found: Order not found");

    const [tenant] = await tx.select({ currency: schema.tenants.currency }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
    const currency = order.baseCurrency ?? tenant?.currency ?? order.currency;
    const rate = order.currency !== currency && order.baseGrandTotal != null && Number(order.grandTotal) > 0 ? Number(order.baseGrandTotal) / Number(order.grandTotal) : 1;

    const lines = await tx
      .select({ quantity: schema.orderItems.quantity, snapshot: schema.orderItems.costPrice, current: schema.variants.costPrice })
      .from(schema.orderItems)
      .leftJoin(schema.variants, and(eq(schema.variants.tenantId, schema.orderItems.tenantId), eq(schema.variants.id, schema.orderItems.variantId)))
      .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, input.id)));

    let productCost = 0;
    let missingCostItems = 0;
    let estimatedCostItems = 0;
    for (const line of lines) {
      // The cost saved with the order wins; a cost added to the product later fills the gap.
      const unit = line.snapshot ?? line.current;
      if (unit == null) missingCostItems++;
      else {
        if (line.snapshot == null) estimatedCostItems++;
        productCost += Number(unit) * line.quantity;
      }
    }

    const [restock] = await tx
      .select({ total: sql<number>`coalesce(sum(${schema.ledgerEntries.amount}), 0)::float8` })
      .from(schema.ledgerEntries)
      .where(and(eq(schema.ledgerEntries.tenantId, ctx.tenantId), like(schema.ledgerEntries.key, `order:${input.id}:cogs-back:%`.toLowerCase())));

    const [refunds] = await tx
      .select({ total: sql<number>`coalesce(sum(${schema.refunds.amount}), 0)::float8` })
      .from(schema.refunds)
      .where(and(eq(schema.refunds.tenantId, ctx.tenantId), eq(schema.refunds.orderId, input.id), eq(schema.refunds.status, "succeeded")));

    const costs = await tx
      .select()
      .from(schema.expenses)
      .where(and(eq(schema.expenses.tenantId, ctx.tenantId), eq(schema.expenses.orderId, input.id)))
      .orderBy(asc(schema.expenses.createdAt));
    const extraCosts = costs.reduce((sum, c) => sum + Number(c.amount), 0);

    const result = computeOrderProfit({
      grandTotal: Number(order.grandTotal),
      taxTotal: Number(order.taxTotal),
      refunded: Number(refunds?.total ?? 0),
      rate,
      status: order.status,
      paymentStatus: order.paymentStatus,
      productCost,
      shippingTotal: Number(order.shippingTotal),
      restockedCost: Number(restock?.total ?? 0),
      extraCosts,
    });

    return {
      currency,
      ...result,
      extraCosts,
      missingCostItems,
      estimatedCostItems,
      costs: costs.map((c) => ({ id: c.id, category: c.category, label: c.payee, amount: Number(c.amount) })),
    };
  });
}
