import { and, asc, eq, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";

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

/**
 * Releases reserved units that no active hold accounts for (left behind by an old counting fault). Units held for an order
 * stay reserved: the figure is set to what the holds add up to, never to zero while an order still needs them.
 */
export async function clearUnlinkedReserved(rt: Runtime, ctx: TenantContext, input: { variantId: string; locationId: string }): Promise<{ released: number; reserved: number }> {
  assertPermission(ctx, "inventory.write");
  const result = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const l = schema.inventoryLevels;
    const r = schema.inventoryReservations;
    // Locked first: a checkout reserving at the same moment waits, so its hold is either counted here or added after.
    const [level] = await tx
      .select({ id: l.id, reserved: l.reserved, onHand: l.onHand })
      .from(l)
      .where(and(eq(l.tenantId, ctx.tenantId), eq(l.variantId, input.variantId), eq(l.locationId, input.locationId)))
      .limit(1)
      .for("update");
    if (!level) throw new Error("Not Found: stock record not found");
    const [sums] = await tx
      .select({ held: sql<number>`coalesce(sum(${r.qty}), 0)::int` })
      .from(r)
      .where(and(eq(r.tenantId, ctx.tenantId), eq(r.variantId, input.variantId), eq(r.locationId, input.locationId), eq(r.status, "active")));
    const held = sums?.held ?? 0;
    const released = level.reserved - held;
    if (released <= 0) return { released: 0, reserved: level.reserved, productId: null as string | null, collectionIds: [] as string[] };

    await tx.update(l).set({ reserved: held, updatedAt: new Date() }).where(and(eq(l.tenantId, ctx.tenantId), eq(l.id, level.id)));
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type === "staff" ? "staff" : "system",
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "inventory.reserved_cleared",
      targetType: "inventory_level",
      targetId: level.id,
      diff: { reserved: { before: level.reserved, after: held }, variantId: input.variantId, locationId: input.locationId },
    });
    // The shop only changes when the free figure goes from nothing to something.
    const cameBack = level.onHand - level.reserved <= 0 && level.onHand - held > 0;
    const [variant] = cameBack ? await tx.select({ productId: schema.variants.productId }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.id, input.variantId))).limit(1) : [];
    const collections = variant ? await tx.select({ id: schema.collectionProducts.collectionId }).from(schema.collectionProducts).where(and(eq(schema.collectionProducts.tenantId, ctx.tenantId), eq(schema.collectionProducts.productId, variant.productId))) : [];
    return { released, reserved: held, productId: variant?.productId ?? null, collectionIds: collections.map((c) => c.id) };
  });

  if (result.productId) await invalidateCache(rt, ctx, { type: "inventory_out_of_stock_flip", productId: result.productId, collectionIds: result.collectionIds });
  return { released: result.released, reserved: result.reserved };
}
