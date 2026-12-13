import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { type Db, schema, withTenant } from "@bs/db";
import { WISHLIST_LIMIT, parseWishlistSettings, type WishlistSettings } from "@bs/contracts/wishlist";
import { withMarketScope } from "../markets/scope.ts";
import { hiddenProductSql } from "../markets/lookup.ts";
import { buildProductSummaries, type StorefrontProductSummary } from "../storefront/catalog.ts";
import { LISTED_PRODUCT_STATUSES } from "../storefront/product-status.ts";

/**
 * Shopper wishlist (ADR-059). One entry per customer and product. Every change writes a `wishlist_events` row in the same
 * transaction, so the merchant's history matches the list. Guests keep their list in the browser and never write here.
 */

/**
 * Which market and state the shopper is priced for. Saved baselines ignore the state (writes never set it), so the
 * price-drop sweep, which has no visitor, compares like with like.
 */
export interface WishlistPricing {
  tenantId: string;
  marketId?: string | null | undefined;
  priceRegion?: string | null | undefined;
  currency?: string | undefined;
}

export interface WishlistRef {
  productId: string;
  variantId?: string | null | undefined;
}

export async function getWishlistSettings(db: Db, tenantId: string): Promise<WishlistSettings> {
  return withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .select({ s: schema.storeSettings.wishlistSettings })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.tenantId, tenantId))
      .limit(1);
    return parseWishlistSettings(row?.s);
  });
}

export async function getWishlist(db: Db, tenantId: string, customerId: string) {
  return withTenant(db, tenantId, (tx) =>
    tx
      .select({ productId: schema.wishlistItems.productId, variantId: schema.wishlistItems.variantId, createdAt: schema.wishlistItems.createdAt })
      .from(schema.wishlistItems)
      .where(and(eq(schema.wishlistItems.tenantId, tenantId), eq(schema.wishlistItems.customerId, customerId)))
      .orderBy(desc(schema.wishlistItems.createdAt), desc(schema.wishlistItems.id)),
  );
}

/** Listed (published, not deleted, not hidden in this market) products among `ids`, as listing cards. */
export async function visibleSummaries(tx: Db, pricing: WishlistPricing, ids: string[]): Promise<StorefrontProductSummary[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select()
    .from(schema.products)
    .where(
      and(
        eq(schema.products.tenantId, pricing.tenantId),
        inArray(schema.products.id, ids),
        inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
        isNull(schema.products.deletedAt),
        sql`NOT ${hiddenProductSql(pricing.tenantId, pricing.marketId, schema.products.id)}`,
      ),
    );
  const summaries = await buildProductSummaries(tx, rows.map((r) => r.id), rows);
  const onRequest = new Set(rows.filter((r) => r.priceOnRequest).map((r) => r.id));
  return summaries.map((s) => (onRequest.has(s.id) ? { ...s, priceOnRequest: true } : s));
}

/**
 * Adds products to a customer's list inside the caller's transaction. Unknown and unlisted products are skipped, as are
 * ones already saved (their variant is updated when one is given). Returns the ids newly saved.
 */
async function saveRefs(tx: Db, pricing: WishlistPricing, customerId: string, refs: WishlistRef[]): Promise<string[]> {
  const tenantId = pricing.tenantId;
  const wanted = new Map<string, string | null>();
  for (const r of refs) wanted.set(r.productId, r.variantId ?? null);
  const summaries = await visibleSummaries(tx, pricing, [...wanted.keys()]);
  if (summaries.length === 0) return [];

  const variantIds = [...wanted.values()].filter((v): v is string => v !== null);
  const variantRows = variantIds.length
    ? await tx
        .select({ id: schema.variants.id, productId: schema.variants.productId })
        .from(schema.variants)
        .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, variantIds)))
    : [];
  const variantProduct = new Map(variantRows.map((v) => [v.id, v.productId]));

  // Serialise this customer's writes so two tabs cannot both pass the limit check.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`wishlist:${tenantId}:${customerId}`}))`);
  const existing = await tx
    .select({ productId: schema.wishlistItems.productId })
    .from(schema.wishlistItems)
    .where(and(eq(schema.wishlistItems.tenantId, tenantId), eq(schema.wishlistItems.customerId, customerId)));
  const have = new Set(existing.map((e) => e.productId));
  let room = WISHLIST_LIMIT - have.size;
  const added: string[] = [];

  // In the order asked for, so a merge over the limit keeps the shopper's first entries.
  const byId = new Map(summaries.map((s) => [s.id, s]));
  for (const [productId, asked] of wanted) {
    const summary = byId.get(productId);
    if (!summary) continue;
    const variantId = asked && variantProduct.get(asked) === productId ? asked : null;
    if (have.has(productId)) {
      if (variantId) {
        await tx
          .update(schema.wishlistItems)
          .set({ variantId })
          .where(and(eq(schema.wishlistItems.tenantId, tenantId), eq(schema.wishlistItems.customerId, customerId), eq(schema.wishlistItems.productId, productId)));
      }
      continue;
    }
    if (room <= 0) break;
    room -= 1;
    const price = summary.priceOnRequest ? null : summary.priceMin;
    await tx.insert(schema.wishlistItems).values({
      tenantId,
      customerId,
      productId,
      variantId,
      priceAtSave: price,
      currency: pricing.currency ?? "INR",
      marketId: pricing.marketId ?? null,
      awaitingRestock: summary.quickAdd ? !summary.quickAdd.inStock : false,
    });
    await tx.insert(schema.wishlistEvents).values({ tenantId, customerId, productId, variantId, action: "saved", price, currency: pricing.currency ?? "INR" });
    added.push(productId);
  }
  return added;
}

/** Save one product. Idempotent. */
export async function addToWishlist(db: Db, pricing: WishlistPricing, customerId: string, ref: WishlistRef): Promise<void> {
  await withMarketScope(db, { tenantId: pricing.tenantId, marketId: pricing.marketId }, async (tx) => {
    const added = await saveRefs(tx, pricing, customerId, [ref]);
    if (added.length > 0) return;
    const [row] = await tx
      .select({ id: schema.wishlistItems.id })
      .from(schema.wishlistItems)
      .where(and(eq(schema.wishlistItems.tenantId, pricing.tenantId), eq(schema.wishlistItems.customerId, customerId), eq(schema.wishlistItems.productId, ref.productId)));
    if (row) return;
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.wishlistItems)
      .where(and(eq(schema.wishlistItems.tenantId, pricing.tenantId), eq(schema.wishlistItems.customerId, customerId)));
    if (n >= WISHLIST_LIMIT) throw new Error(`Conflict: You can save up to ${WISHLIST_LIMIT} products`);
    throw new Error("Not Found: This product is not available");
  });
}

/** The guest list joining the account at sign-in: a union, never a replacement. */
export async function mergeWishlist(db: Db, pricing: WishlistPricing, customerId: string, refs: WishlistRef[]): Promise<number> {
  return withMarketScope(db, { tenantId: pricing.tenantId, marketId: pricing.marketId }, async (tx) => (await saveRefs(tx, pricing, customerId, refs.slice(0, WISHLIST_LIMIT))).length);
}

export async function removeFromWishlist(
  db: Db,
  tenantId: string,
  customerId: string,
  productId: string,
  action: "removed" | "moved_to_cart" = "removed",
): Promise<boolean> {
  return withTenant(db, tenantId, async (tx) => {
    const [gone] = await tx
      .delete(schema.wishlistItems)
      .where(and(eq(schema.wishlistItems.tenantId, tenantId), eq(schema.wishlistItems.customerId, customerId), eq(schema.wishlistItems.productId, productId)))
      .returning({ variantId: schema.wishlistItems.variantId, currency: schema.wishlistItems.currency });
    if (!gone) return false;
    await tx.insert(schema.wishlistEvents).values({ tenantId, customerId, productId, variantId: gone.variantId, action, currency: gone.currency });
    return true;
  });
}

export interface WishlistViewItem {
  productId: string;
  variantId: string | null;
  variantTitle: string | null;
  /** null when the product is no longer on sale here. */
  product: StorefrontProductSummary | null;
}

/** The list as the shopper sees it, in the order given, priced for this request. */
export async function getWishlistView(db: Db, pricing: WishlistPricing, refs: WishlistRef[]): Promise<WishlistViewItem[]> {
  const list = refs.slice(0, WISHLIST_LIMIT);
  return withMarketScope(db, pricing, async (tx) => {
    const summaries = new Map((await visibleSummaries(tx, pricing, [...new Set(list.map((r) => r.productId))])).map((s) => [s.id, s]));
    const variantIds = list.map((r) => r.variantId).filter((v): v is string => Boolean(v));
    const variants = variantIds.length
      ? await tx
          .select({ id: schema.variants.id, productId: schema.variants.productId, title: schema.variants.title })
          .from(schema.variants)
          .where(and(eq(schema.variants.tenantId, pricing.tenantId), inArray(schema.variants.id, variantIds)))
      : [];
    const byVariant = new Map(variants.map((v) => [v.id, v]));
    return list.map((r) => {
      const v = r.variantId ? byVariant.get(r.variantId) : undefined;
      const own = v && v.productId === r.productId ? v : undefined;
      return {
        productId: r.productId,
        variantId: own?.id ?? null,
        variantTitle: own && own.title !== "Default Title" ? own.title : null,
        product: summaries.get(r.productId) ?? null,
      };
    });
  });
}

/** The customer's share link token, created on first use. */
export async function createWishlistShare(db: Db, tenantId: string, customerId: string): Promise<string> {
  return withTenant(db, tenantId, async (tx) => {
    await tx
      .insert(schema.wishlistShares)
      .values({ tenantId, customerId, token: randomBytes(18).toString("base64url") })
      .onConflictDoNothing();
    const [row] = await tx
      .select({ token: schema.wishlistShares.token })
      .from(schema.wishlistShares)
      .where(and(eq(schema.wishlistShares.tenantId, tenantId), eq(schema.wishlistShares.customerId, customerId)));
    if (!row) throw new Error("Could not create the link");
    return row.token;
  });
}

export async function revokeWishlistShare(db: Db, tenantId: string, customerId: string): Promise<void> {
  await withTenant(db, tenantId, (tx) =>
    tx.delete(schema.wishlistShares).where(and(eq(schema.wishlistShares.tenantId, tenantId), eq(schema.wishlistShares.customerId, customerId))),
  );
}

export async function getWishlistShareToken(db: Db, tenantId: string, customerId: string): Promise<string | null> {
  return withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .select({ token: schema.wishlistShares.token })
      .from(schema.wishlistShares)
      .where(and(eq(schema.wishlistShares.tenantId, tenantId), eq(schema.wishlistShares.customerId, customerId)));
    return row?.token ?? null;
  });
}

/** A shared list: product references only. No name, email or anything else about its owner. */
export async function getSharedWishlist(db: Db, tenantId: string, token: string): Promise<WishlistRef[] | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const customerId = await withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .select({ customerId: schema.wishlistShares.customerId })
      .from(schema.wishlistShares)
      .where(and(eq(schema.wishlistShares.tenantId, tenantId), eq(schema.wishlistShares.token, token)));
    return row?.customerId ?? null;
  });
  return customerId ? getWishlist(db, tenantId, customerId) : null;
}
