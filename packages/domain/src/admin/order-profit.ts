import { and, asc, eq, like, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { OrderProfit } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";

const MONEY_RECEIVED = ["captured", "paid", "cod_collected", "partially_refunded", "refunded"];

export interface ProfitInput {
  grandTotal: number;
  /** Kept for callers; the margin is tax-inclusive now, so it no longer changes the result. */
  taxTotal: number;
  /** Money sent back, tax included. */
  refunded: number;
  /** Store currency per one unit of the order currency. */
  rate: number;
  status: string;
  paymentStatus: string;
  productCost: number;
  /** Shipping charged on the order (tax included), the starting point for what the store pays to ship it. */
  shippingTotal: number;
  /** Internal, signed, in the store currency: added to the shipping charged to get what shipping really cost. */
  shippingAdjustment: number;
  /** Cost of goods that came back to stock. */
  restockedCost: number;
  extraCosts: number;
}

/**
 * Profit of one order, tax-inclusive throughout (owner decision 2026-12-16, until tax is split out of costs): what the
 * customer paid less refunds, minus the goods (cost prices include tax), the shipping and the order's own costs.
 * Shipping cost is the shipping charged plus the merchant's internal adjustment, never below 0.
 * A cancelled, unpaid order sells nothing, so only its recorded costs count against it.
 */
export function computeOrderProfit(i: ProfitInput) {
  const sold = i.status !== "cancelled" || MONEY_RECEIVED.includes(i.paymentStatus);
  const revenue = sold ? Math.round((i.grandTotal - i.refunded) * i.rate) : 0;
  const productCost = i.status === "cancelled" ? 0 : Math.max(0, i.productCost - i.restockedCost);
  const shippingCharged = Math.round(i.shippingTotal * i.rate);
  const shippingCost = i.status === "cancelled" ? 0 : Math.max(0, shippingCharged + i.shippingAdjustment);
  const profit = revenue - productCost - shippingCost - i.extraCosts;
  return {
    revenue,
    productCost,
    shippingCharged,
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
      shippingAdjustment: Number(order.shippingAdjustment),
      restockedCost: Number(restock?.total ?? 0),
      extraCosts,
    });

    return {
      currency,
      ...result,
      shippingAdjustment: Number(order.shippingAdjustment),
      extraCosts,
      missingCostItems,
      estimatedCostItems,
      costs: costs.map((c) => ({ id: c.id, category: c.category, label: c.payee, amount: Number(c.amount) })),
    };
  });
}

/**
 * Sets the internal shipping adjustment of an order: "add" raises the shipping cost, "subtract" lowers it (the customer paid
 * Rs 100, the courier charged Rs 80: subtract Rs 20). It replaces the earlier adjustment and 0 clears it. Never shown to the
 * customer; it feeds this order's profit and the analytics profit.
 */
export async function setOrderShippingAdjustment(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; direction: "add" | "subtract"; amount: number },
): Promise<OrderProfit> {
  assertPermission(ctx, "orders.write");
  assertPermission(ctx, "finance.write");
  if (!Number.isInteger(input.amount) || input.amount < 0) throw new Error("Bad Request: The amount must be zero or more");
  const signed = input.direction === "subtract" ? -input.amount : input.amount;

  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [order] = await tx
      .select({ id: schema.orders.id, before: schema.orders.shippingAdjustment })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)))
      .limit(1);
    if (!order) throw new Error("Not Found: Order not found");
    if (Number(order.before) === signed) return;
    await tx.update(schema.orders).set({ shippingAdjustment: signed, updatedAt: new Date() }).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)));
    await tx.insert(schema.orderEvents).values({
      tenantId: ctx.tenantId,
      orderId: input.id,
      type: "order.shipping_adjusted",
      message: signed === 0 ? "Shipping adjustment cleared" : `Shipping adjustment: ${signed < 0 ? "subtracted" : "added"} ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Math.abs(signed) / 100)}`,
      actorType: ctx.actor.type,
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    });
    // Rule 6: a change to money is audited.
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type,
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "orders.shipping_adjusted",
      targetType: "order",
      targetId: input.id,
      diff: { before: Number(order.before), after: signed },
    });
  });
  return getAdminOrderProfit(rt, ctx, { id: input.id });
}
