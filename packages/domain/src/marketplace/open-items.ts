/**
 * What is still unfinished between a seller and one reseller: courier money, held stock, parcels and paid orders. Leaving
 * waits for all of it, so neither side can strand the other's money or goods.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Tx } from "./common.ts";

export async function courierBalance(tx: Tx, sellerId: string, resellerId: string): Promise<{ balance: number; pending: number }> {
  const entries = schema.marketplaceCourierEntries;
  const rows = await tx.select({ kind: entries.kind, status: entries.status, amount: entries.amount }).from(entries).where(and(eq(entries.tenantId, sellerId), eq(entries.resellerTenantId, resellerId)));
  let balance = 0;
  let pending = 0;
  for (const r of rows) {
    if (r.status === "pending") pending += Number(r.amount);
    else if (r.status === "confirmed") balance += r.kind === "deposit" ? Number(r.amount) : -Number(r.amount);
  }
  return { balance, pending };
}

/** Held stock, parcels and money. Readable by either side. */
export async function dropshipOpen(tx: Tx, sellerId: string, resellerId: string) {
  const held = schema.marketplaceHeldStock;
  const dispatches = schema.marketplaceDispatches;
  const [units] = await tx.select({ n: sql<number>`coalesce(sum(${held.remaining}), 0)::int` }).from(held).where(and(eq(held.tenantId, sellerId), eq(held.resellerTenantId, resellerId)));
  const [parcels] = await tx.select({ n: sql<number>`count(*)::int` }).from(dispatches).where(and(eq(dispatches.tenantId, sellerId), eq(dispatches.resellerTenantId, resellerId), inArray(dispatches.status, ["requested", "shipped"])));
  return { units: Number(units?.n ?? 0), parcels: Number(parcels?.n ?? 0), ...(await courierBalance(tx, sellerId, resellerId)) };
}

/**
 * Runs as the seller: order numbers of this company that are paid and have not left. A held dropship purchase is finished
 * (its fulfillment is the hold itself).
 */
export async function paidOrdersNotSent(tx: Tx, sellerId: string, companyId: string): Promise<string[]> {
  const o = schema.b2bOrders;
  const orders = schema.orders;
  const rows = await tx
    .select({ number: o.number })
    .from(o)
    .innerJoin(orders, and(eq(orders.tenantId, o.tenantId), eq(orders.id, o.orderId)))
    .where(and(eq(o.tenantId, sellerId), eq(o.companyId, companyId), eq(o.status, "placed"), sql`${orders.status} not in ('fulfilled', 'delivered', 'cancelled', 'returned')`, ne(orders.paymentStatus, "refunded")));
  return rows.map((r) => r.number);
}
