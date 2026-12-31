/**
 * The published snapshot (ADR-080). A listing shows what its price list shows (ADR-081): active, physical products not
 * hidden on the list. Rebuilt on publish, on "Sync now" and by the worker sweep.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { loadPriceBook, minOrderValueOf } from "../b2b/pricing.ts";
import { sellableVariantWhere, VARIANT_COLUMNS } from "../b2b/price-lists.ts";
import { publicMediaUrl } from "../media/storage.ts";
import { notFound, sellerMissing, type Tx } from "./common.ts";

const MAX_VARIANTS = 5000;

export interface ListingDetails {
  description: unknown;
  hsn: string | null;
  options: Array<{ name: string; values: string[] }>;
  variants: Array<{ id: string; title: string; sku: string | null; optionValues: Record<string, string> | null; weightGrams: number | null; mrp: number }>;
  images: string[];
}

export async function rebuildListing(tx: Tx, tenantId: string, listingId: string, categoryCode?: string): Promise<number> {
  const listings = schema.marketplaceListings;
  const products = schema.marketplaceListingProducts;
  const [listing] = await tx.select().from(listings).where(and(eq(listings.tenantId, tenantId), eq(listings.id, listingId))).limit(1);
  if (!listing) throw notFound("Listing");

  const rows = await tx
    .select({
      ...VARIANT_COLUMNS,
      productId: schema.products.id,
      summary: schema.products.shortDescription,
      description: schema.products.descriptionJson,
      hsn: schema.products.hsn,
      compareAt: schema.variants.compareAtPrice,
      optionValues: schema.variants.optionValues,
      weightGrams: schema.variants.weightGrams,
    })
    .from(schema.variants)
    .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
    .where(sellableVariantWhere(tenantId, undefined))
    .orderBy(asc(schema.products.title), asc(schema.variants.id))
    .limit(MAX_VARIANTS);
  const variantIds = rows.map((r) => r.variantId);
  const book = await loadPriceBook(tx, tenantId, listing.priceListId, variantIds);

  const shown = new Map<string, { title: string; summary: string; fromPrice: number; minQty: number; variantIds: string[] }>();
  for (const r of rows) {
    const rule = book.price(r.variantId, Number(r.basePrice), 1);
    if (rule.hidden || (r.priceOnRequest && !rule.hasFixedPrice)) continue;
    // The price a buyer pays when ordering the smallest allowed quantity.
    const price = book.price(r.variantId, Number(r.basePrice), rule.minQty).unitPrice;
    const found = shown.get(r.productId);
    if (!found) shown.set(r.productId, { title: r.productTitle, summary: r.summary ?? "", fromPrice: price, minQty: rule.minQty, variantIds: [r.variantId] });
    else {
      found.fromPrice = Math.min(found.fromPrice, price);
      found.minQty = Math.min(found.minQty, rule.minQty);
      found.variantIds.push(r.variantId);
    }
  }

  const ids = [...shown.keys()];
  const images = ids.length
    ? await tx
        .select({ productId: schema.productMedia.productId, key: schema.media.storageKey })
        .from(schema.productMedia)
        .innerJoin(schema.media, and(eq(schema.media.tenantId, schema.productMedia.tenantId), eq(schema.media.id, schema.productMedia.mediaId)))
        .where(and(eq(schema.productMedia.tenantId, tenantId), inArray(schema.productMedia.productId, ids), eq(schema.media.kind, "image")))
        .orderBy(asc(schema.productMedia.position), asc(schema.productMedia.id))
    : [];
  const stocked = await stockedVariants(tx, tenantId, [...shown.values()].flatMap((p) => p.variantIds));
  const options = ids.length
    ? await tx.select().from(schema.productOptions).where(and(eq(schema.productOptions.tenantId, tenantId), inArray(schema.productOptions.productId, ids))).orderBy(asc(schema.productOptions.position))
    : [];
  // What a joined reseller copies. No prices: those live in their own table, which the database guards.
  const detailsOf = (productId: string, variantIds: string[]): ListingDetails => {
    const own = rows.filter((r) => r.productId === productId && variantIds.includes(r.variantId));
    return {
      description: own[0]?.description ?? null,
      hsn: own[0]?.hsn ?? null,
      options: options.filter((o) => o.productId === productId).map((o) => ({ name: o.name, values: o.values })),
      variants: own.map((r) => ({
        id: r.variantId,
        title: r.variantTitle,
        sku: r.sku,
        optionValues: (r.optionValues as Record<string, string> | null) ?? null,
        weightGrams: r.weightGrams,
        mrp: Number(r.compareAt ?? 0) || Number(r.basePrice),
      })),
      images: images.filter((i) => i.productId === productId).slice(0, 8).map((i) => publicMediaUrl(i.key)).filter((u): u is string => Boolean(u)),
    };
  };

  const before = await tx.select().from(products).where(and(eq(products.tenantId, tenantId), eq(products.listingId, listingId)));
  const gone = before.filter((b) => !shown.has(b.productId)).map((b) => b.id);
  if (gone.length) await tx.delete(products).where(and(eq(products.tenantId, tenantId), inArray(products.id, gone)));

  for (const [productId, p] of shown) {
    const old = before.find((b) => b.productId === productId);
    const values = {
      title: p.title,
      summary: p.summary.slice(0, 500),
      imageUrl: publicMediaUrl(images.find((i) => i.productId === productId)?.key) ?? null,
      inStock: p.variantIds.some((v) => stocked.has(v)),
      // A product added later joins the category the list was published under.
      categoryCode: categoryCode ?? old?.categoryCode ?? before[0]?.categoryCode ?? "other",
      details: detailsOf(productId, p.variantIds),
      updatedAt: new Date(),
    };
    const [row] = old
      ? await tx.update(products).set(values).where(and(eq(products.tenantId, tenantId), eq(products.id, old.id))).returning({ id: products.id })
      : await tx.insert(products).values({ tenantId, listingId, productId, ...values }).returning({ id: products.id });
    if (!row) continue;
    const price = { tenantId, listingId, listingProductId: row.id, fromPrice: p.fromPrice, minQty: p.minQty };
    await tx.insert(schema.marketplaceListingPrices).values(price).onConflictDoUpdate({ target: schema.marketplaceListingPrices.listingProductId, set: { fromPrice: p.fromPrice, minQty: p.minQty } });
  }

  await tx.update(listings).set({ syncedAt: new Date(), minOrderValue: await minOrderValueOf(tx, tenantId, listing.priceListId) }).where(and(eq(listings.tenantId, tenantId), eq(listings.id, listingId)));
  return shown.size;
}

/** Variants that can be sold now: not tracked, sold ahead, or with stock. */
async function stockedVariants(tx: Tx, tenantId: string, variantIds: string[]): Promise<Set<string>> {
  if (variantIds.length === 0) return new Set();
  const variants = await tx
    .select({ id: schema.variants.id, track: schema.variants.trackInventory, backorder: schema.variants.allowBackorder, preorder: schema.variants.preorderEnabled })
    .from(schema.variants)
    .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, variantIds)));
  const levels = await tx
    .select({ variantId: schema.inventoryLevels.variantId, available: schema.inventoryLevels.available })
    .from(schema.inventoryLevels)
    .where(and(eq(schema.inventoryLevels.tenantId, tenantId), inArray(schema.inventoryLevels.variantId, variantIds)));
  const free = new Set(levels.filter((l) => Number(l.available) > 0).map((l) => l.variantId));
  return new Set(variants.filter((v) => !v.track || v.backorder || v.preorder || free.has(v.id)).map((v) => v.id));
}

/**
 * The worker's pass over one store: listings of a store that no longer qualifies (document expired, plan or B2B switched
 * off, app removed) are unpublished; the rest are rebuilt.
 */
export async function syncStoreListings(db: Db, tenantId: string): Promise<{ rebuilt: number; unpublished: number }> {
  return withTenant(db, tenantId, async (tx) => {
    const t = schema.marketplaceListings;
    const published = await tx.select({ id: t.id }).from(t).where(and(eq(t.tenantId, tenantId), eq(t.status, "published")));
    if (published.length === 0) return { rebuilt: 0, unpublished: 0 };
    if ((await sellerMissing(tx, tenantId)).length > 0) {
      await tx.update(t).set({ status: "unpublished", updatedAt: new Date() }).where(and(eq(t.tenantId, tenantId), eq(t.status, "published")));
      await tx.insert(schema.auditLogs).values({ tenantId, actorType: "system", actorId: null, action: "marketplace.listings_paused", targetType: "marketplace", targetId: tenantId, diff: { listings: published.length } });
      return { rebuilt: 0, unpublished: published.length };
    }
    for (const l of published) await rebuildListing(tx, tenantId, l.id);
    return { rebuilt: published.length, unpublished: 0 };
  });
}
