import { and, asc, eq, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";

/**
 * What holds the reserved stock of one variant at one location. Only orders reserve stock (checkout, orders created by
 * staff and by quotes); refunds, returns and carts do not. Paid or confirmed orders have already taken their units out of
 * on-hand stock, so they no longer appear.
 */
export async function listReservedStock(
  rt: Runtime,
  ctx: TenantContext,
  input: { variantId: string; locationId: string; limit?: number | undefined; offset?: number | undefined },
) {
  // The list names orders and customers, so inventory access alone is not enough.
  assertPermission(ctx, "products.read");
  assertPermission(ctx, "orders.read");

  const limit = Math.max(1, Math.min(100, input.limit ?? 25));
  const offset = Math.max(0, input.offset ?? 0);
  const r = schema.inventoryReservations;
  const active = and(eq(r.tenantId, ctx.tenantId), eq(r.variantId, input.variantId), eq(r.locationId, input.locationId), eq(r.status, "active"));

  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [level] = await tx
      .select({ reserved: schema.inventoryLevels.reserved })
      .from(schema.inventoryLevels)
      .where(
        and(
          eq(schema.inventoryLevels.tenantId, ctx.tenantId),
          eq(schema.inventoryLevels.variantId, input.variantId),
          eq(schema.inventoryLevels.locationId, input.locationId),
        ),
      )
      .limit(1);
    const [sums] = await tx.select({ total: sql<number>`count(*)::int`, held: sql<number>`coalesce(sum(${r.qty}), 0)::int` }).from(r).where(active);

    const rows = await tx
      .select({
        id: r.id,
        quantity: r.qty,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        orderId: schema.orders.id,
        number: schema.orders.number,
        email: schema.orders.email,
        shippingAddress: schema.orders.shippingAddress,
      })
      .from(r)
      .leftJoin(schema.orders, and(eq(schema.orders.tenantId, r.tenantId), eq(schema.orders.id, r.orderId)))
      .where(active)
      .orderBy(asc(r.createdAt), asc(r.id))
      .limit(limit)
      .offset(offset);

    const reserved = level?.reserved ?? 0;
    const held = sums?.held ?? 0;
    return {
      reserved,
      held,
      /** Reserved units that no active hold accounts for (negative: holds exceed the reserved figure). */
      unlinked: reserved - held,
      total: sums?.total ?? 0,
      items: rows.map((row) => ({
        id: row.id,
        quantity: row.quantity,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        order: row.orderId && row.number
          ? {
              id: row.orderId,
              number: row.number,
              customerName: (row.shippingAddress as { fullName?: string } | null)?.fullName?.trim() || row.email || null,
              // A temporary number: the shopper is at the payment step and the order does not exist for the store yet.
              paymentPending: row.number.startsWith("PEND-"),
            }
          : null,
      })),
    };
  });
}
