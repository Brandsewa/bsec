/**
 * The store's Google product feed, `/feeds/google.xml` (docs/AGENT-READINESS-PLAN.md B1). One item per sellable variant,
 * in the store's own currency and base market, from the same data the product page shows.
 *
 * Left out: digital products, price-on-request products, products without a picture or a price, and unlisted or draft
 * products. Shipping is not stated: Merchant Center takes it from the account's own shipping settings.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { toMajorUnits, minorUnitExponent } from "@bs/contracts/money";
import type { Runtime } from "../runtime.ts";
import { isFeatureEnabled } from "../features.ts";
import { publicMediaUrl } from "../media/storage.ts";
import { plainTextOfDescription } from "../rich-description.ts";
import { decodeEntities } from "../html-entities.ts";
import { variantStockStatus } from "./catalog.ts";
import { LISTED_PRODUCT_STATUSES } from "./product-status.ts";

/** Google accepts far more; this only bounds the memory one request can use. */
export const PRODUCT_FEED_LIMIT = 5000;

export interface FeedItem {
  id: string;
  groupId: string | null;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  additionalImageLinks: string[];
  availability: "in_stock" | "out_of_stock" | "preorder";
  availabilityDate: string | null;
  price: string;
  salePrice: string | null;
  brand: string;
  gtin: string | null;
  productType: string | null;
  options: { color?: string | undefined; size?: string | undefined };
  weightGrams: number | null;
}

// XML 1.0 forbids most control characters; a stray one in a description would make the whole file unreadable.
const xml = (value: string): string =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const clip = (value: string, max: number): string => (value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`);

export function renderProductFeedXml(channel: { title: string; link: string }, items: readonly FeedItem[]): string {
  const tag = (name: string, value: string | number | null | undefined): string => (value === null || value === undefined || value === "" ? "" : `      <g:${name}>${xml(String(value))}</g:${name}>\n`);
  const body = items
    .map(
      (i) =>
        "    <item>\n" +
        tag("id", i.id) +
        tag("item_group_id", i.groupId) +
        tag("title", i.title) +
        tag("description", i.description) +
        tag("link", i.link) +
        tag("image_link", i.imageLink) +
        i.additionalImageLinks.map((u) => tag("additional_image_link", u)).join("") +
        tag("availability", i.availability) +
        tag("availability_date", i.availabilityDate) +
        tag("price", i.price) +
        tag("sale_price", i.salePrice) +
        tag("condition", "new") +
        tag("brand", i.brand) +
        (i.gtin ? tag("gtin", i.gtin) : tag("identifier_exists", "no")) +
        tag("product_type", i.productType) +
        tag("color", i.options.color) +
        tag("size", i.options.size) +
        tag("shipping_weight", i.weightGrams ? `${i.weightGrams} g` : null) +
        "    </item>\n",
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>${xml(channel.title)}</title>\n    <link>${xml(channel.link)}</link>\n    <description>${xml(`Products of ${channel.title}`)}</description>\n${body}  </channel>\n</rss>\n`;
}

export interface ProductFeedSummary {
  included: number;
  excludedNoImage: number;
  excludedNoPrice: number;
  excludedDigital: number;
  excludedQuoteOnly: number;
}

/** Shared collector used by both the XML feed and the Merchant Center card summary so counts never drift. */
async function collectProductFeed(
  rt: Runtime,
  tenantId: string,
  opts: { baseUrl: string; storeName: string },
): Promise<{ items: FeedItem[]; summary: ProductFeedSummary }> {
  const empty: ProductFeedSummary = { included: 0, excludedNoImage: 0, excludedNoPrice: 0, excludedDigital: 0, excludedQuoteOnly: 0 };
  const db = rt._db.db;
  if (!(await isFeatureEnabled(db, tenantId, "catalog"))) return { items: [], summary: empty };
  const absolute = (url: string): string => (/^https?:\/\//.test(url) ? url : `${opts.baseUrl}${url.startsWith("/") ? "" : "/"}${url}`);

  return withTenant(db, tenantId, async (tx) => {
    const [store] = await tx.select({ currency: schema.storeSettings.currency }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const currency = store?.currency ?? "INR";
    const money = (minor: number): string => `${toMajorUnits(minor, currency).toFixed(minorUnitExponent(currency))} ${currency}`;

    const products = await tx
      .select({ product: schema.products, brandName: schema.brands.name })
      .from(schema.products)
      .leftJoin(schema.brands, and(eq(schema.brands.tenantId, schema.products.tenantId), eq(schema.brands.id, schema.products.brandId)))
      .where(and(eq(schema.products.tenantId, tenantId), inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]), isNull(schema.products.deletedAt)))
      .orderBy(asc(schema.products.createdAt), asc(schema.products.id))
      .limit(PRODUCT_FEED_LIMIT);

    const summary: ProductFeedSummary = { ...empty };
    const sellable = [];
    for (const p of products) {
      if (p.product.kind === "digital") summary.excludedDigital++;
      else if (p.product.priceOnRequest) summary.excludedQuoteOnly++;
      else sellable.push(p);
    }
    if (sellable.length === 0) return { items: [], summary };
    const ids = sellable.map((p) => p.product.id);

    const variants = await tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.productId, ids))).orderBy(asc(schema.variants.position));
    const options = await tx.select().from(schema.productOptions).where(and(eq(schema.productOptions.tenantId, tenantId), inArray(schema.productOptions.productId, ids))).orderBy(asc(schema.productOptions.position));
    const pictures = await tx
      .select({ productId: schema.productMedia.productId, mediaId: schema.productMedia.mediaId, storageKey: schema.media.storageKey, kind: schema.media.kind })
      .from(schema.productMedia)
      .innerJoin(schema.media, and(eq(schema.media.tenantId, schema.productMedia.tenantId), eq(schema.media.id, schema.productMedia.mediaId)))
      .where(and(eq(schema.productMedia.tenantId, tenantId), inArray(schema.productMedia.productId, ids)))
      .orderBy(asc(schema.productMedia.position));
    const levels = variants.length
      ? await tx.select().from(schema.inventoryLevels).where(and(eq(schema.inventoryLevels.tenantId, tenantId), inArray(schema.inventoryLevels.variantId, variants.map((v) => v.id))))
      : [];

    const stock = new Map<string, { available: number; lowStock: boolean }>();
    for (const level of levels) {
      const available = (level.onHand ?? 0) - (level.reserved ?? 0);
      const sum = stock.get(level.variantId) ?? { available: 0, lowStock: false };
      stock.set(level.variantId, { available: sum.available + available, lowStock: sum.lowStock || available <= (level.lowStockThreshold ?? 0) });
    }

    const items: FeedItem[] = [];
    for (const { product, brandName } of sellable) {
      const images = pictures
        .filter((m) => m.productId === product.id && m.kind === "image")
        .map((m) => ({ mediaId: m.mediaId, url: publicMediaUrl(m.storageKey) }))
        .filter((m): m is { mediaId: string; url: string } => Boolean(m.url))
        .map((m) => ({ ...m, url: absolute(m.url) }));
      const own = variants.filter((v) => v.productId === product.id);
      const names = options.filter((o) => o.productId === product.id).map((o) => o.name);
      const description = clip(decodeEntities(product.shortDescription?.trim() || plainTextOfDescription(product.descriptionJson) || product.title), 5000);
      let productIncluded = false;
      let productMissingImage = false;
      let productMissingPrice = false;

      for (const v of own) {
        const image = images.find((m) => m.mediaId === v.imageMediaId) ?? images[0];
        const price = Number(v.price);
        if (!image) {
          productMissingImage = true;
          continue;
        }
        if (!(price > 0)) {
          productMissingPrice = true;
          continue;
        }
        productIncluded = true;
        const compareAt = v.compareAtPrice ? Number(v.compareAtPrice) : 0;
        const onSale = compareAt > price;
        const shipsOn = v.preorderShipsOn ? String(v.preorderShipsOn).slice(0, 10) : null;
        const inStock = variantStockStatus(v, stock.get(v.id)) !== "out_of_stock";
        // Google requires a date for a preorder; without one the item cannot be offered truthfully.
        const availability = v.preorderEnabled ? (shipsOn ? "preorder" : "out_of_stock") : inStock ? "in_stock" : "out_of_stock";
        const values = (v.optionValues ?? {}) as Record<string, string>;
        const option = (...wanted: string[]): string | undefined => {
          const name = names.find((n) => wanted.includes(n.trim().toLowerCase()));
          return name ? values[name] : undefined;
        };
        const gtin = v.barcode?.trim() ?? "";
        const label = own.length > 1 && v.title ? `${product.title} - ${v.title}` : product.title;
        items.push({
          id: v.id,
          groupId: own.length > 1 ? product.id : null,
          title: clip(decodeEntities(label), 150),
          description,
          link: `${opts.baseUrl}/products/${encodeURIComponent(product.slug)}?variant=${v.id}`,
          imageLink: image.url,
          additionalImageLinks: images.filter((m) => m.url !== image.url).slice(0, 10).map((m) => m.url),
          availability,
          availabilityDate: availability === "preorder" ? shipsOn : null,
          price: money(onSale ? compareAt : price),
          salePrice: onSale ? money(price) : null,
          brand: clip(brandName?.trim() || opts.storeName, 70),
          gtin: /^(\d{8}|\d{12,14})$/.test(gtin) ? gtin : null,
          productType: product.productType,
          options: { color: option("color", "colour"), size: option("size", "weight", "pack size") },
          weightGrams: v.weightGrams ?? null,
        });
      }

      if (productIncluded) summary.included++;
      else if (productMissingImage) summary.excludedNoImage++;
      else if (productMissingPrice) summary.excludedNoPrice++;
    }
    return { items, summary };
  });
}

/** Every feed item of one store. `baseUrl` is the store's own address, without a trailing slash. */
export async function getProductFeedItems(rt: Runtime, tenantId: string, opts: { baseUrl: string; storeName: string }): Promise<FeedItem[]> {
  return (await collectProductFeed(rt, tenantId, opts)).items;
}

/** Product counts for the Merchant Center card, using the exact same rules as `/feeds/google.xml`. */
export async function getProductFeedSummary(rt: Runtime, tenantId: string): Promise<ProductFeedSummary> {
  return (await collectProductFeed(rt, tenantId, { baseUrl: "https://example.invalid", storeName: "Store" })).summary;
}
