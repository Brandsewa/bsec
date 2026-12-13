import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { parseWishlistSettings, type WishlistCustomerView, type WishlistPopularProduct, type WishlistSettings } from "@bs/contracts/wishlist";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { publicMediaUrl } from "../media/storage.ts";

/** What staff see about wishlists (ADR-059): settings, popular products and one customer's saved items. */

export async function getAdminWishlistSettings(rt: Runtime, ctx: TenantContext): Promise<WishlistSettings> {
  assertPermission(ctx, "settings.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx.select({ s: schema.storeSettings.wishlistSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId)).limit(1);
    return parseWishlistSettings(row?.s);
  });
}

export async function updateWishlistSettings(rt: Runtime, ctx: TenantContext, input: WishlistSettings): Promise<WishlistSettings> {
  assertPermission(ctx, "settings.write");
  const next = parseWishlistSettings(input);
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx.select({ id: schema.storeSettings.id, s: schema.storeSettings.wishlistSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId)).limit(1);
    if (row) await tx.update(schema.storeSettings).set({ wishlistSettings: next, updatedAt: new Date() }).where(eq(schema.storeSettings.id, row.id));
    else await tx.insert(schema.storeSettings).values({ tenantId: ctx.tenantId, storeName: "Store", wishlistSettings: next });
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type,
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "wishlist_settings.update",
      targetType: "wishlist_settings",
      targetId: ctx.tenantId,
      diff: { before: parseWishlistSettings(row?.s), after: next },
    });
  });
  await invalidateCache(rt, ctx, { type: "store_or_seo_updated" });
  return next;
}

export async function getPopularWishlistProducts(
  rt: Runtime,
  ctx: TenantContext,
  input: { page: number; limit: number; productId?: string | undefined },
): Promise<{ items: WishlistPopularProduct[]; total: number }> {
  assertPermission(ctx, "customers.read");
  const t = ctx.tenantId;
  const only = input.productId ? sql`AND e.product_id = ${input.productId}::uuid` : sql``;
  return withTenant(rt._db.db, t, async (tx) => {
    const res = await tx.execute<{
      product_id: string; title: string; slug: string; saved_now: number; saved_30: number; savers: number; buyers: number; stock: number | null; total: number;
    }>(sql`
      WITH ever AS (
        SELECT e.product_id, e.customer_id, min(e.at) AS first_at
        FROM wishlist_events e WHERE e.tenant_id = ${t} AND e.action = 'saved' ${only}
        GROUP BY e.product_id, e.customer_id
      ), agg AS (
        SELECT ever.product_id,
          count(*)::int AS savers,
          count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM orders o
            JOIN order_items oi ON oi.tenant_id = o.tenant_id AND oi.order_id = o.id
            JOIN variants v ON v.tenant_id = oi.tenant_id AND v.id = oi.variant_id
            WHERE o.tenant_id = ${t} AND o.customer_id = ever.customer_id AND o.status <> 'cancelled'
              AND v.product_id = ever.product_id AND o.created_at >= ever.first_at
          ))::int AS buyers
        FROM ever GROUP BY ever.product_id
      )
      SELECT p.id AS product_id, p.title, p.slug,
        (SELECT count(*)::int FROM wishlist_items w WHERE w.tenant_id = ${t} AND w.product_id = p.id) AS saved_now,
        (SELECT count(*)::int FROM wishlist_events e WHERE e.tenant_id = ${t} AND e.product_id = p.id AND e.action = 'saved' AND e.at >= now() - interval '30 days') AS saved_30,
        agg.savers, agg.buyers,
        (SELECT sum(il.on_hand - il.reserved)::int FROM variants v JOIN inventory_levels il ON il.tenant_id = v.tenant_id AND il.variant_id = v.id
          WHERE v.tenant_id = ${t} AND v.product_id = p.id AND v.track_inventory) AS stock,
        count(*) OVER ()::int AS total
      FROM agg JOIN products p ON p.tenant_id = ${t} AND p.id = agg.product_id AND p.deleted_at IS NULL
      ORDER BY saved_now DESC, saved_30 DESC, p.title
      LIMIT ${input.limit} OFFSET ${(input.page - 1) * input.limit}`);
    return {
      total: Number(res.rows[0]?.total ?? 0),
      items: res.rows.map((r) => ({
        productId: r.product_id,
        title: r.title,
        slug: r.slug,
        savedNow: Number(r.saved_now),
        savedLast30Days: Number(r.saved_30),
        savers: Number(r.savers),
        buyers: Number(r.buyers),
        stock: r.stock === null ? null : Number(r.stock),
      })),
    };
  });
}

export async function getCustomerWishlistCounts(rt: Runtime, ctx: TenantContext, ids: string[]): Promise<Record<string, number>> {
  assertPermission(ctx, "customers.read");
  if (ids.length === 0) return {};
  const rows = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx
      .select({ id: schema.wishlistItems.customerId, n: sql<number>`count(*)::int` })
      .from(schema.wishlistItems)
      .where(and(eq(schema.wishlistItems.tenantId, ctx.tenantId), inArray(schema.wishlistItems.customerId, ids)))
      .groupBy(schema.wishlistItems.customerId),
  );
  return Object.fromEntries(rows.map((r) => [r.id, Number(r.n)]));
}

export async function getCustomerWishlistView(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<WishlistCustomerView> {
  assertPermission(ctx, "customers.read");
  const t = ctx.tenantId;
  const id = input.id;
  return withTenant(rt._db.db, t, async (tx) => {
    const items = await tx.execute<{
      product_id: string; title: string; slug: string; variant_title: string | null; storage_key: string | null; saved_at: string;
      price_at_save: string | null; price_now: string | null; currency: string | null; stock: number | null; bought: boolean;
    }>(sql`
      SELECT p.id AS product_id, p.title, p.slug, v.title AS variant_title, w.created_at AS saved_at, w.price_at_save, w.currency,
        (SELECT m.storage_key FROM product_media pm JOIN media m ON m.tenant_id = pm.tenant_id AND m.id = pm.media_id
          WHERE pm.tenant_id = ${t} AND pm.product_id = p.id AND m.kind = 'image' ORDER BY pm.position LIMIT 1) AS storage_key,
        (SELECT min(x.price) FROM variants x WHERE x.tenant_id = ${t} AND x.product_id = p.id) AS price_now,
        (SELECT sum(il.on_hand - il.reserved)::int FROM variants x JOIN inventory_levels il ON il.tenant_id = x.tenant_id AND il.variant_id = x.id
          WHERE x.tenant_id = ${t} AND x.product_id = p.id AND x.track_inventory AND (w.variant_id IS NULL OR x.id = w.variant_id)) AS stock,
        EXISTS (SELECT 1 FROM orders o
          JOIN order_items oi ON oi.tenant_id = o.tenant_id AND oi.order_id = o.id
          JOIN variants x ON x.tenant_id = oi.tenant_id AND x.id = oi.variant_id
          WHERE o.tenant_id = ${t} AND o.customer_id = ${id}::uuid AND o.status <> 'cancelled' AND x.product_id = p.id AND o.created_at >= w.created_at) AS bought
      FROM wishlist_items w
      JOIN products p ON p.tenant_id = w.tenant_id AND p.id = w.product_id
      LEFT JOIN variants v ON v.tenant_id = w.tenant_id AND v.id = w.variant_id
      WHERE w.tenant_id = ${t} AND w.customer_id = ${id}::uuid
      ORDER BY w.created_at DESC`);

    const history = await tx
      .select({ at: schema.wishlistEvents.at, action: schema.wishlistEvents.action, productId: schema.wishlistEvents.productId, title: schema.products.title })
      .from(schema.wishlistEvents)
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.wishlistEvents.tenantId), eq(schema.products.id, schema.wishlistEvents.productId)))
      .where(and(eq(schema.wishlistEvents.tenantId, t), eq(schema.wishlistEvents.customerId, id)))
      .orderBy(desc(schema.wishlistEvents.at))
      .limit(30);

    /** Interests come from everything ever saved, so removing an item does not erase the preference. */
    const top = async (join: ReturnType<typeof sql>) => {
      const res = await tx.execute<{ name: string; count: number }>(sql`
        SELECT x.name, count(DISTINCT s.product_id)::int AS count
        FROM (SELECT DISTINCT product_id FROM wishlist_events WHERE tenant_id = ${t} AND customer_id = ${id}::uuid AND action = 'saved') s
        ${join}
        GROUP BY x.name ORDER BY count DESC, x.name LIMIT 5`);
      return res.rows.map((r) => ({ name: r.name, count: Number(r.count) }));
    };
    const categories = await top(sql`JOIN product_categories pc ON pc.tenant_id = ${t} AND pc.product_id = s.product_id JOIN categories x ON x.tenant_id = ${t} AND x.id = pc.category_id`);
    const brands = await top(sql`JOIN products p ON p.tenant_id = ${t} AND p.id = s.product_id JOIN brands x ON x.tenant_id = ${t} AND x.id = p.brand_id`);
    const collections = await top(sql`JOIN collection_products cp ON cp.tenant_id = ${t} AND cp.product_id = s.product_id JOIN (SELECT id, tenant_id, title AS name FROM collections) x ON x.tenant_id = ${t} AND x.id = cp.collection_id`);

    const iso = (v: string | Date) => new Date(v).toISOString();
    return {
      count: items.rows.length,
      lastSavedAt: items.rows[0] ? iso(items.rows[0].saved_at) : null,
      items: items.rows.map((r) => ({
        productId: r.product_id,
        title: r.title,
        slug: r.slug,
        variantTitle: r.variant_title === "Default Title" ? null : r.variant_title,
        imageUrl: publicMediaUrl(r.storage_key ?? undefined) ?? null,
        savedAt: iso(r.saved_at),
        priceAtSave: r.price_at_save === null ? null : Number(r.price_at_save),
        priceNow: r.price_now === null ? null : Number(r.price_now),
        currency: r.currency ?? "INR",
        stock: r.stock === null ? null : Number(r.stock),
        bought: r.bought,
      })),
      history: history.map((h) => ({ at: iso(h.at), action: h.action as "saved" | "removed" | "moved_to_cart", productId: h.productId, title: h.title })),
      interests: { categories, brands, collections },
    };
  });
}
