import { and, asc, eq, like, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { OrderProfit } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { LEDGER_ACCOUNT, LEDGER_BOOK } from "../finance/accounts.ts";
import { postingKey, postLedgerEntries, type LedgerPosting } from "../finance/ledger.ts";
import { expensePaidFromToAccount } from "../finance/postings.ts";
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
  /** Internal, signed, in the store currency: positive is extra shipping cost, negative is money back from the courier. */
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
    const adjustments = await tx
      .select()
      .from(schema.orderAdjustments)
      .where(and(eq(schema.orderAdjustments.tenantId, ctx.tenantId), eq(schema.orderAdjustments.orderId, input.id)))
      .orderBy(asc(schema.orderAdjustments.createdAt));
    // Shipping adjustments move the shipping cost; the rest (damage and claims, other) and the older recorded costs are order costs.
    const shippingAdjustment = adjustments.filter((a) => a.type === "shipping").reduce((n, a) => n + Number(a.amount), 0);
    const otherAdjustments = adjustments.filter((a) => a.type !== "shipping").reduce((n, a) => n + Number(a.amount), 0);
    const extraCosts = costs.reduce((sum, c) => sum + Number(c.amount), 0) + otherAdjustments;

    const result = computeOrderProfit({
      grandTotal: Number(order.grandTotal),
      taxTotal: Number(order.taxTotal),
      refunded: Number(refunds?.total ?? 0),
      rate,
      status: order.status,
      paymentStatus: order.paymentStatus,
      productCost,
      shippingTotal: Number(order.shippingTotal),
      shippingAdjustment,
      restockedCost: Number(restock?.total ?? 0),
      extraCosts,
    });

    return {
      currency,
      ...result,
      shippingAdjustment,
      extraCosts,
      adjustments: adjustments.map((a) => ({ id: a.id, type: a.type as "shipping" | "damage_claims" | "other", amount: Number(a.amount), remarks: a.remarks, createdAt: a.createdAt.toISOString() })),
      missingCostItems,
      estimatedCostItems,
      costs: costs.map((c) => ({ id: c.id, category: c.category, label: c.payee, amount: Number(c.amount) })),
    };
  });
}

export const ADJUSTMENT_LABELS = { shipping: "Shipping cost", damage_claims: "Damage and claims", other: "Other" } as const;

/**
 * Adds an internal adjustment to an order, from the merchant's point of view (owner decision 2026-12-17): "subtract" is money
 * out, a cost (the courier charged Rs 900 extra), "add" is money in, a claim or refund (the courier paid back Rs 1,362).
 * Stored as the order's cost: positive for a cost, negative for money in. Never shown to the customer. It feeds the order's
 * profit, analytics and the books (cost against operating expenses, paid from bank, like the order costs before it).
 */
export async function addOrderAdjustment(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; type: "shipping" | "damage_claims" | "other"; direction: "add" | "subtract"; amount: number; remarks?: string | undefined },
): Promise<OrderProfit> {
  assertPermission(ctx, "orders.write");
  assertPermission(ctx, "finance.write");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Bad Request: Enter an amount above zero");
  const remarks = (input.remarks ?? "").trim().slice(0, 500);
  if (input.type === "other" && !remarks) throw new Error("Bad Request: Say what this adjustment is for");
  // Stored positive = a cost to the store; "subtract" is money out (a cost), "add" is money in (a claim or refund).
  const signed = input.direction === "subtract" ? input.amount : -input.amount;

  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [order] = await tx
      .select({ id: schema.orders.id, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)))
      .limit(1);
    if (!order) throw new Error("Not Found: Order not found");
    const actorId = ctx.actor.type === "staff" ? ctx.actor.userId : null;
    const storeCurrency = await currencyOf(tx, ctx.tenantId);
    const [row] = await tx.insert(schema.orderAdjustments).values({ tenantId: ctx.tenantId, orderId: input.id, type: input.type, amount: signed, remarks, createdBy: actorId }).returning();
    if (!row) throw new Error("Failed to save the adjustment");
    // Books: a cost is an operating expense paid from the bank; a subtraction is the same entry the other way round.
    await postLedgerEntries(tx, ctx.tenantId, adjustmentPostings(storeCurrency, row.id, signed, order.number, input.type, remarks), { strict: true });
    await tx.update(schema.orderAdjustments).set({ posted: true }).where(and(eq(schema.orderAdjustments.tenantId, ctx.tenantId), eq(schema.orderAdjustments.id, row.id)));
    const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(input.amount / 100);
    await tx.insert(schema.orderEvents).values({
      tenantId: ctx.tenantId,
      orderId: input.id,
      type: "order.adjustment_added",
      message: `Adjustment: ${input.direction === "subtract" ? "cost" : "money in"} ${money} (${ADJUSTMENT_LABELS[input.type]})${remarks ? `. ${remarks}` : ""}`,
      actorType: ctx.actor.type,
      actorId,
    });
    // Rule 6: a change to money is audited.
    await tx.insert(schema.auditLogs).values({ tenantId: ctx.tenantId, actorType: ctx.actor.type, actorId, action: "orders.adjustment_added", targetType: "order", targetId: input.id, diff: { adjustmentId: row.id, type: input.type, amount: signed } });
  });
  return getAdminOrderProfit(rt, ctx, { id: input.id });
}

/** Removes an adjustment and reverses what it put in the books. */
export async function removeOrderAdjustment(rt: Runtime, ctx: TenantContext, input: { id: string; adjustmentId: string }): Promise<OrderProfit> {
  assertPermission(ctx, "orders.write");
  assertPermission(ctx, "finance.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.orderAdjustments)
      .where(and(eq(schema.orderAdjustments.tenantId, ctx.tenantId), eq(schema.orderAdjustments.orderId, input.id), eq(schema.orderAdjustments.id, input.adjustmentId)))
      .limit(1);
    if (!row) throw new Error("Not Found: Adjustment not found");
    const storeCurrency = await currencyOf(tx, ctx.tenantId);
    const [order] = await tx.select({ number: schema.orders.number }).from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id))).limit(1);
    if (row.posted) await postLedgerEntries(tx, ctx.tenantId, adjustmentPostings(storeCurrency, row.id, -Number(row.amount), order?.number ?? null, row.type, row.remarks, true), { strict: true });
    await tx.delete(schema.orderAdjustments).where(and(eq(schema.orderAdjustments.tenantId, ctx.tenantId), eq(schema.orderAdjustments.id, row.id)));
    const actorId = ctx.actor.type === "staff" ? ctx.actor.userId : null;
    await tx.insert(schema.orderEvents).values({ tenantId: ctx.tenantId, orderId: input.id, type: "order.adjustment_removed", message: `Adjustment removed (${ADJUSTMENT_LABELS[row.type as keyof typeof ADJUSTMENT_LABELS] ?? row.type})`, actorType: ctx.actor.type, actorId });
    await tx.insert(schema.auditLogs).values({ tenantId: ctx.tenantId, actorType: ctx.actor.type, actorId, action: "orders.adjustment_removed", targetType: "order", targetId: input.id, diff: { adjustmentId: row.id, type: row.type, amount: Number(row.amount) } });
  });
  return getAdminOrderProfit(rt, ctx, { id: input.id });
}

async function currencyOf(tx: Parameters<Parameters<typeof withTenant>[2]>[0], tenantId: string): Promise<string> {
  const [t] = await tx.select({ currency: schema.tenants.currency }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  return (t?.currency ?? "INR").toUpperCase();
}

function adjustmentPostings(currency: string, adjustmentId: string, signed: number, orderNumber: string | null, type: string, remarks: string, reversal = false): LedgerPosting[] {
  const amount = Math.abs(signed);
  if (amount === 0) return [];
  const bank = expensePaidFromToAccount("cash_bank");
  const cost = LEDGER_ACCOUNT.OPERATING_EXPENSE;
  const [debit, credit] = signed > 0 ? [cost, bank] : [bank, cost];
  const key = postingKey("expense", adjustmentId, "order-adjustment", reversal ? "reversal" : "v0");
  return [{ date: new Date(), book: LEDGER_BOOK.OWN, debit, credit, amount, currency, source: { kind: "expense", id: adjustmentId, ref: orderNumber }, key, note: `Order adjustment (${type})${remarks ? `: ${remarks}` : ""}` }];
}
