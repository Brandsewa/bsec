import { isClassProduct } from "../bookings/places.ts";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { DIRECT_PRODUCT_STATUSES, LISTED_PRODUCT_STATUSES } from "./product-status.ts";
import { schema, type Db, type withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { isFeatureEnabled } from "../features.ts";
import { publicMediaUrl } from "../media/storage.ts";
import type { RichDescriptionValue } from "../rich-description.ts";
import { schemeText, loadPriceBook } from "../b2b/pricing.ts";
import { getScopedMarketId, getScopedPriceList, getScopedPriceRegion, withMarketScope } from "../markets/scope.ts";
import { loadStatePriceMap } from "../apps/state-pricing.ts";
import { isNonBaseMarket, loadMarketPriceMap } from "../markets/lookup.ts";

export interface CollectionRule {
  field: "tag" | "product_type" | "brand" | "category" | "price" | "in_stock" | "title" | string;
  operator: "equals" | "not_equals" | "contains" | "not_contains" | "greater_than" | "less_than" | "is_set" | "is_not_set" | string;
  value: unknown;
}

/** What a shopper is told about a variant's stock. Shared with the product feed, so the two never disagree. */
export function variantStockStatus(
  variant: { trackInventory: boolean; allowBackorder: boolean; preorderEnabled: boolean },
  inventory: { available: number; lowStock: boolean } | undefined,
): "in_stock" | "low_stock" | "out_of_stock" {
  if (!variant.trackInventory || variant.allowBackorder || variant.preorderEnabled) return "in_stock";
  if (!inventory || inventory.available <= 0) return "out_of_stock";
  return inventory.lowStock ? "low_stock" : "in_stock";
}

/**
 * "Has something to buy": free stock at any location, or, for a trade buyer, a variant their own price list sells in any
 * quantity (the quantity override). `app.price_list` is set only for trade buyers (`withMarketScope`).
 */
export function productHasStockSql(): SQL {
  return sql`(exists (select 1 from variants v join inventory_levels il on il.tenant_id = v.tenant_id and il.variant_id = v.id where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id} and (il.on_hand - il.reserved) > 0)
    or exists (select 1 from price_list_items pli join variants uv on uv.tenant_id = pli.tenant_id and uv.id = pli.variant_id where pli.price_list_id = nullif(current_setting('app.price_list', true), '')::uuid and pli.ignore_stock and uv.tenant_id = ${schema.products.tenantId} and uv.product_id = ${schema.products.id}))`;
}

export function parseCollectionRules(rules: unknown): CollectionRule[] {
  if (!rules) return [];
  if (Array.isArray(rules)) {
    return rules.filter((r): r is CollectionRule => typeof r === "object" && r !== null && "field" in r && "operator" in r);
  }
  if (typeof rules === "object" && rules !== null && "rules" in rules && Array.isArray((rules as { rules: unknown[] }).rules)) {
    return ((rules as { rules: unknown[] }).rules).filter((r): r is CollectionRule => typeof r === "object" && r !== null && "field" in r && "operator" in r);
  }
  return [];
}

export function buildSingleRuleCondition(rule: CollectionRule, productsTable: typeof schema.products): SQL | undefined {
  const val = rule.value;
  const strVal = String(val ?? "").trim();
  const escaped = strVal.replace(/[%_\\]/g, "\\$&");

  switch (rule.field) {
    case "tag": {
      if (rule.operator === "equals" || rule.operator === "contains") {
        return sql`${strVal} = ANY(${productsTable.tags})`;
      }
      if (rule.operator === "not_equals" || rule.operator === "not_contains") {
        return sql`NOT (${strVal} = ANY(${productsTable.tags}))`;
      }
      return undefined;
    }
    case "product_type": {
      if (rule.operator === "equals") return eq(productsTable.productType, strVal);
      if (rule.operator === "not_equals") return sql`${productsTable.productType} IS DISTINCT FROM ${strVal}`;
      if (rule.operator === "contains") return ilike(productsTable.productType, `%${escaped}%`);
      if (rule.operator === "not_contains") return sql`NOT (${productsTable.productType} ILIKE ${`%${escaped}%`})`;
      return undefined;
    }
    case "brand": {
      if (rule.operator === "equals") return eq(productsTable.brandId, strVal);
      if (rule.operator === "not_equals") return sql`${productsTable.brandId} IS DISTINCT FROM ${strVal}`;
      return undefined;
    }
    case "category": {
      if (rule.operator === "equals") {
        return sql`EXISTS (SELECT 1 FROM product_categories pc WHERE pc.tenant_id = ${productsTable.tenantId} AND pc.product_id = ${productsTable.id} AND pc.category_id = ${strVal}::uuid)`;
      }
      if (rule.operator === "not_equals") {
        return sql`NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.tenant_id = ${productsTable.tenantId} AND pc.product_id = ${productsTable.id} AND pc.category_id = ${strVal}::uuid)`;
      }
      return undefined;
    }
    case "title": {
      if (rule.operator === "equals") return eq(productsTable.title, strVal);
      if (rule.operator === "not_equals") return sql`${productsTable.title} != ${strVal}`;
      if (rule.operator === "contains") return ilike(productsTable.title, `%${escaped}%`);
      if (rule.operator === "not_contains") return sql`NOT (${productsTable.title} ILIKE ${`%${escaped}%`})`;
      return undefined;
    }
    case "price": {
      const num = typeof val === "number" ? val : Number(val) || 0;
      if (rule.operator === "greater_than") {
        return sql`EXISTS (SELECT 1 FROM variants v WHERE v.tenant_id = ${productsTable.tenantId} AND v.product_id = ${productsTable.id} AND market_variant_price(v.tenant_id, v.id, v.price) >= ${num})`;
      }
      if (rule.operator === "less_than") {
        return sql`EXISTS (SELECT 1 FROM variants v WHERE v.tenant_id = ${productsTable.tenantId} AND v.product_id = ${productsTable.id} AND market_variant_price(v.tenant_id, v.id, v.price) <= ${num})`;
      }
      if (rule.operator === "equals") {
        return sql`EXISTS (SELECT 1 FROM variants v WHERE v.tenant_id = ${productsTable.tenantId} AND v.product_id = ${productsTable.id} AND market_variant_price(v.tenant_id, v.id, v.price) = ${num})`;
      }
      return undefined;
    }
    case "in_stock": {
      if (val === true || strVal === "true") {
        return sql`EXISTS (SELECT 1 FROM variants v JOIN inventory_levels il ON il.tenant_id = v.tenant_id AND il.variant_id = v.id WHERE v.tenant_id = ${productsTable.tenantId} AND v.product_id = ${productsTable.id} AND (il.on_hand - il.reserved) > 0)`;
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/** Is-set / is-not-set for the fields where "empty" means something. */
function presenceCondition(rule: CollectionRule, productsTable: typeof schema.products): SQL | undefined {
  if (rule.operator !== "is_set" && rule.operator !== "is_not_set") return undefined;
  const set =
    rule.field === "tag"
      ? sql`cardinality(${productsTable.tags}) > 0`
      : rule.field === "product_type"
        ? sql`coalesce(${productsTable.productType}, '') <> ''`
        : rule.field === "brand"
          ? sql`${productsTable.brandId} IS NOT NULL`
          : null;
  if (!set) return undefined;
  return rule.operator === "is_set" ? set : sql`NOT (${set})`;
}

interface RuleCategory { id: string; name: string; slug: string; parentId: string | null; type: string; match: string; rules: unknown }
interface RuleCollection { id: string; name: string; slug: string; type: string; match: string; rules: unknown }
interface RuleBrand { id: string; name: string; slug: string }
/** What the rules of one store can point at, loaded once per request. */
export interface RuleIndex {
  categories: Map<string, RuleCategory>;
  collections: Map<string, RuleCollection>;
  brands: RuleBrand[];
}

export async function loadRuleIndex(db: Pick<Db, "select">, tenantId: string): Promise<RuleIndex> {
  const cats = await db
    .select({ id: schema.categories.id, name: schema.categories.name, slug: schema.categories.slug, parentId: schema.categories.parentId, type: schema.categories.type, match: schema.categories.match, rules: schema.categories.rules })
    .from(schema.categories)
    .where(eq(schema.categories.tenantId, tenantId));
  const cols = await db
    .select({ id: schema.collections.id, name: schema.collections.title, slug: schema.collections.slug, type: schema.collections.type, match: schema.collections.match, rules: schema.collections.rules })
    .from(schema.collections)
    .where(eq(schema.collections.tenantId, tenantId));
  const brands = await db.select({ id: schema.brands.id, name: schema.brands.name, slug: schema.brands.slug }).from(schema.brands).where(eq(schema.brands.tenantId, tenantId));
  return {
    categories: new Map(cats.map((c) => [c.id, { ...c, slug: String(c.slug) }])),
    collections: new Map(cols.map((c) => [c.id, { ...c, slug: String(c.slug) }])),
    brands: brands.map((b) => ({ ...b, slug: String(b.slug) })),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Finds what a rule value means: an id, a slug, a page address such as https://shop.com/collections/black-tea, a path or a
 * name (any letter case). The editor offers a list, but a pasted address or name must work too.
 */
export function resolveRuleRef<T extends { id: string; name: string; slug: string }>(value: unknown, items: Iterable<T>): T | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const list = [...items];
  if (UUID.test(raw)) return list.find((i) => i.id.toLowerCase() === raw.toLowerCase()) ?? null;
  const lower = raw.toLowerCase();
  const segment = (lower.split(/[?#]/)[0] ?? lower).split("/").filter(Boolean).pop() ?? lower;
  return list.find((i) => i.slug.toLowerCase() === segment) ?? list.find((i) => i.name.toLowerCase() === lower) ?? null;
}

/**
 * The condition for a list of rules, or undefined when there are none. Unlike buildSingleRuleCondition on its own it:
 * - understands pasted addresses, slugs and names for category, collection and brand rules;
 * - counts the products an automated category or collection pulls in by its own rules (not only assigned ones), so a
 *   "Loose leaf tea" category can gather "Black tea" and "Green tea" however those are built;
 * - never lets a rule it cannot evaluate match everything: it matches nothing instead.
 */
export function buildRulesCondition(rules: CollectionRule[], match: string, index: RuleIndex, productsTable: typeof schema.products, trail: ReadonlySet<string> = new Set()): SQL | undefined {
  if (rules.length === 0) return undefined;
  const conditions = rules.map((rule) => ruleCondition(rule, index, productsTable, trail));
  return match === "any" ? or(...conditions) : and(...conditions);
}

function ruleCondition(rule: CollectionRule, index: RuleIndex, productsTable: typeof schema.products, trail: ReadonlySet<string>): SQL {
  const negate = rule.operator === "not_equals" || rule.operator === "not_contains";
  // One condition can name several categories, collections or brands ("any of these"; with "is not", "none of these").
  const values = Array.isArray(rule.value) ? rule.value : [rule.value];
  const anyOf = (build: (value: unknown) => SQL | null): SQL => {
    const parts = values.map(build).filter((c): c is SQL => c !== null);
    const inside = parts.length > 0 ? or(...parts) : undefined;
    if (!inside) return negate ? sql`true` : sql`false`;
    return negate ? sql`NOT (${inside})` : inside;
  };

  if (rule.field === "category") {
    return anyOf((value) => {
      const root = resolveRuleRef(value, index.categories.values());
      if (!root || trail.has(`c:${root.id}`)) return null;
      // An automated category has no assigned products: it is the products its own rules pick, the same set its page lists.
      if (root.type === "automated") return buildRulesCondition(parseCollectionRules(root.rules), root.match, index, productsTable, new Set([...trail, `c:${root.id}`])) ?? null;
      return sql`EXISTS (SELECT 1 FROM product_categories pc WHERE pc.tenant_id = ${productsTable.tenantId} AND pc.product_id = ${productsTable.id} AND pc.category_id = ${root.id}::uuid)`;
    });
  }
  if (rule.field === "collection") {
    return anyOf((value) => {
      const col = resolveRuleRef(value, index.collections.values());
      if (!col || trail.has(`k:${col.id}`)) return null;
      if (col.type === "automated") return buildRulesCondition(parseCollectionRules(col.rules), col.match, index, productsTable, new Set([...trail, `k:${col.id}`])) ?? null;
      return sql`EXISTS (SELECT 1 FROM collection_products cp WHERE cp.tenant_id = ${productsTable.tenantId} AND cp.product_id = ${productsTable.id} AND cp.collection_id = ${col.id}::uuid)`;
    });
  }
  if (rule.field === "brand" && (rule.operator === "equals" || rule.operator === "not_equals")) {
    return anyOf((value) => {
      const brand = resolveRuleRef(value, index.brands);
      return brand ? sql`${productsTable.brandId} = ${brand.id}::uuid` : null;
    });
  }
  const single = presenceCondition(rule, productsTable) ?? buildSingleRuleCondition(rule, productsTable);
  // A rule that cannot be evaluated (an unknown field, or an operator the field does not have) matches nothing.
  return single ?? sql`false`;
}

export interface StorefrontBrand {
  id: string;
  name: string;
  slug: string;
  logoMediaId: string | null;
}

export interface StorefrontMedia {
  id: string;
  productId: string;
  mediaId: string;
  position: number;
  alt: string | null;
  kind?: "image" | "video" | "document" | undefined;
  url?: string | undefined;
  width?: number | null | undefined;
  height?: number | null | undefined;
  focalX?: number | null | undefined;
  focalY?: number | null | undefined;
  dominantColor?: string | null | undefined;
  derivatives?: Record<string, { key: string; width: number; height: number; bytes: number }> | null | undefined;
}

export interface StorefrontOption {
  id: string;
  productId: string;
  name: string;
  position: number;
  values: string[];
}

export interface StorefrontVariant {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  title: string;
  optionValues: Record<string, string> | null;
  price: number;
  compareAtPrice?: number | undefined;
  costPrice?: number | undefined;
  weightGrams?: number | undefined;
  dimensions?: Record<string, unknown> | null;
  trackInventory: boolean;
  allowBackorder: boolean;
  preorderEnabled?: boolean | undefined;
  preorderShipsOn?: string | null | undefined;
  preorderMessage?: string | null | undefined;
  position: number;
  imageMediaId: string | null;
  stockStatus: "in_stock" | "low_stock" | "out_of_stock";
  availableQuantity?: number | undefined;
  createdAt: string;
  updatedAt: string;
  trade?: StorefrontTradeTerms | undefined;
}

/** What a trade buyer is told about one variant. Present only under a trade price list's own cache key (ADR-062). */
export interface StorefrontTradeTerms {
  /** What a shopper without a trade account pays, shown struck through. */
  publicPrice: number;
  minQty: number;
  /** Case size: quantities go up from the minimum in this step. */
  step: number;
  /** Quantity slabs: from `minQty` units, each costs `unitPrice`. */
  breaks: Array<{ minQty: number; unitPrice: number }>;
  /** A free-goods scheme in words, or null. */
  scheme: string | null;
}

export interface StorefrontProductDetail {
  id: string;
  title: string;
  slug: string;
  status: string;
  descriptionJson: unknown;
  shortDescription: string | null;
  brandId: string | null;
  brand: StorefrontBrand | null;
  /** The product's main category (the one marked primary, else the first by position), for the breadcrumb. */
  category?: { name: string; slug: string } | null;
  productType: string | null;
  tags: string[];
  seo: unknown;
  requiresShipping: boolean;
  /** 'digital' products are delivered from the buyer's account (ADR-060). */
  kind?: "physical" | "digital";
  /** A class that is booked for a date (Bookings app, ADR-073). */
  isClass?: boolean;
  isFeatured: boolean;
  priceOnRequest: boolean;
  ratingAvg: string;
  ratingCount: number;
  createdAt: string;
  updatedAt: string;
  options: StorefrontOption[];
  variants: StorefrontVariant[];
  media: StorefrontMedia[];
}

export interface StorefrontProductSummary {
  id: string;
  title: string;
  slug: string;
  shortDescription: string | null;
  priceMin: number;
  priceMax: number;
  compareAtPriceMin?: number | undefined;
  compareAtPriceMax?: number | undefined;
  isFeatured: boolean;
  priceOnRequest?: boolean | undefined;
  ratingAvg: string;
  ratingCount: number;
  primaryImage?: {
    mediaId: string;
    alt: string | null;
    url?: string | undefined;
    kind?: "image" | "video" | "document" | undefined;
    width?: number | null | undefined;
    height?: number | null | undefined;
    focalX?: number | null | undefined;
    focalY?: number | null | undefined;
    dominantColor?: string | null | undefined;
    derivatives?: Record<string, { key: string; width: number; height: number; bytes: number }> | null | undefined;
  } | undefined;
  brand?: StorefrontBrand | null | undefined;
  /** The second picture, shown on hover in listings. Images only. */
  secondaryImage?: { mediaId: string; alt: string | null; url?: string | undefined; width?: number | null | undefined; height?: number | null | undefined } | undefined;
  /** Name of the product's first category, for the card badge. */
  categoryName?: string | undefined;
  /** What the listing card needs to add to cart without opening the product page. */
  quickAdd?: StorefrontQuickAdd | undefined;
}

export interface StorefrontQuickAdd {
  /** One purchasable variant and no choices to make: the card can add it directly. */
  singleVariantId?: string | undefined;
  /** At least one variant can be bought now. */
  inStock: boolean;
  /** Present when there is something to choose (more than one variant). */
  options?: Array<{ name: string; values: string[] }> | undefined;
  variants?: Array<{
    id: string;
    title: string;
    optionValues: Record<string, string>;
    price: number;
    compareAtPrice?: number | undefined;
    inStock: boolean;
  }> | undefined;
}

export interface StorefrontFacetValue {
  value: string;
  label: string;
  count: number;
  selected: boolean;
}

export interface StorefrontFacet {
  id: string;
  kind: "availability" | "price" | "brand" | "category" | "collection" | "tag" | "option";
  label: string;
  display: "checkbox" | "range" | "swatch";
  optionName?: string | undefined;
  collapsed?: boolean | undefined;
  values?: StorefrontFacetValue[] | undefined;
  range?: {
    min: number;
    max: number;
    currentMin?: number | undefined;
    currentMax?: number | undefined;
  } | undefined;
}

export interface StorefrontFacetedResult {
  menuHandle: string;
  facets: StorefrontFacet[];
  activeFilterCount: number;
}

export interface StorefrontCollectionDetail {
  collection: {
    id: string;
    title: string;
    slug: string;
    type: string;
    rules: unknown;
    sortOrder: string;
    imageMediaId: string | null;
    description: string | null;
    /** Long, formatted description shown below the product list. */
    descriptionJson: RichDescriptionValue | null;
    seo: unknown;
    published: boolean;
    indexable: boolean;
    createdAt: string;
    updatedAt: string;
  };
  products: {
    items: StorefrontProductSummary[];
    total: number;
    page: number;
    limit: number;
  };
  filterData?: StorefrontFacetedResult | undefined;
}

export interface StorefrontCategoryDetail {
  category: {
    id: string;
    parentId: string | null;
    name: string;
    slug: string;
    description: string | null;
    descriptionJson: RichDescriptionValue | null;
    position: number;
    imageMediaId: string | null;
    seo: unknown;
    createdAt: string;
    updatedAt: string;
  };
  products: {
    items: StorefrontProductSummary[];
    total: number;
    page: number;
    limit: number;
  };
  filterData?: StorefrontFacetedResult | undefined;
}

/** Best selling: units sold across the product's variants in orders that were not cancelled, newest first among equals. */
function popularityOrder(): SQL {
  const sold = sql`(select coalesce(sum(oi.quantity), 0) from order_items oi join variants v on v.id = oi.variant_id and v.tenant_id = oi.tenant_id join orders o on o.id = oi.order_id and o.tenant_id = oi.tenant_id where oi.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id} and o.cancelled_at is null)`;
  return sql`${sold} desc, ${schema.products.createdAt} desc`;
}

/** Highest rated: the average rating, then how many reviews back it, then newest. Unrated products come last. */
function ratingOrder(): SQL {
  return sql`${schema.products.ratingAvg} desc, ${schema.products.ratingCount} desc, ${schema.products.createdAt} desc`;
}

export interface CatalogListingOptions {
  page?: number | undefined;
  limit?: number | undefined;
  sort?: "price_asc" | "price_desc" | "newest" | "title" | "popularity" | "rating" | undefined;
  inStockOnly?: boolean | undefined;
  filterMenuHandle?: string | undefined;
  filters?: Record<string, string | string[] | undefined> | undefined;
}

/**
 * Retrieves a single published product by slug with joined brand, media, options, and variants.
 */
export async function getStorefrontProduct(
  rt: Runtime,
  ctx: TenantContext,
  slug: string,
): Promise<StorefrontProductDetail | null> {
  const db = rt._db.db;

  const catalogEnabled = await isFeatureEnabled(db, ctx.tenantId, "catalog");
  if (!catalogEnabled) {
    return null;
  }

  return withMarketScope(db, ctx, async (tx) => {
    const rows = await tx
      .select({
        product: schema.products,
        brand: schema.brands,
      })
      .from(schema.products)
      .leftJoin(
        schema.brands,
        and(
          eq(schema.brands.tenantId, schema.products.tenantId),
          eq(schema.brands.id, schema.products.brandId),
        ),
      )
      .where(
        and(
          eq(schema.products.slug, slug),
          inArray(schema.products.status, [...DIRECT_PRODUCT_STATUSES]),
          isNull(schema.products.deletedAt),
        ),
      )
      .limit(1);

    const first = rows[0];
    if (!first || !first.product) {
      return null;
    }

    const p = first.product;
    const brandRow = first.brand;

    const [categoryRows, mediaRows, optionRows, variantRows] = await Promise.all([
      tx
        .select({ name: schema.categories.name, slug: schema.categories.slug })
        .from(schema.productCategories)
        .innerJoin(schema.categories, and(eq(schema.categories.tenantId, schema.productCategories.tenantId), eq(schema.categories.id, schema.productCategories.categoryId)))
        .where(and(eq(schema.productCategories.tenantId, ctx.tenantId), eq(schema.productCategories.productId, p.id)))
        .orderBy(desc(schema.productCategories.isPrimary), schema.productCategories.position)
        .limit(1),
      tx
        .select()
        .from(schema.productMedia)
        .where(eq(schema.productMedia.productId, p.id))
        .orderBy(schema.productMedia.position),
      tx
        .select()
        .from(schema.productOptions)
        .where(eq(schema.productOptions.productId, p.id))
        .orderBy(schema.productOptions.position),
      tx
        .select()
        .from(schema.variants)
        .where(eq(schema.variants.productId, p.id))
        .orderBy(schema.variants.position),
    ]);

    // Query inventory levels to compute stock status for each variant
    const variantIds = variantRows.map((v) => v.id);
    const inventoryByVariant: Record<string, { available: number; lowStock: boolean }> = {};

    if (variantIds.length > 0) {
      const invRows = await tx
        .select({
          variantId: schema.inventoryLevels.variantId,
          onHand: schema.inventoryLevels.onHand,
          reserved: schema.inventoryLevels.reserved,
          lowStockThreshold: schema.inventoryLevels.lowStockThreshold,
        })
        .from(schema.inventoryLevels)
        .where(inArray(schema.inventoryLevels.variantId, variantIds));

      for (const inv of invRows) {
        const avail = (inv.onHand ?? 0) - (inv.reserved ?? 0);
        const existing = inventoryByVariant[inv.variantId] ?? { available: 0, lowStock: false };
        existing.available += avail;
        if (avail <= (inv.lowStockThreshold ?? 0)) {
          existing.lowStock = true;
        }
        inventoryByVariant[inv.variantId] = existing;
      }
    }

    // In another market the prices come from that market, and a variant it has no price for is not sold there.
    const scopedMarketId = await getScopedMarketId(tx);
    const marketPriced = await isNonBaseMarket(tx, ctx.tenantId, scopedMarketId);
    const marketPrices = marketPriced ? await loadMarketPriceMap(tx, ctx.tenantId, scopedMarketId, variantRows.map((v) => v.id)) : new Map<string, { price: number; compareAtPrice: number | null }>();
    // Trade pricing is for physical goods; digital products sell at retail to everyone (ADR-062).
    const priceList = marketPriced || p.kind === "digital" ? null : await getScopedPriceList(tx);
    const tradeBook = priceList ? await loadPriceBook(tx, ctx.tenantId, priceList, variantRows.map((v) => v.id)) : null;
    const trade = (v: (typeof variantRows)[number]) => tradeBook?.price(v.id, Number(v.price), 1) ?? null;
    const sellableRows = marketPriced ? variantRows.filter((v) => marketPrices.has(v.id)) : variantRows.filter((v) => !trade(v)?.hidden);
    if ((marketPriced || tradeBook) && variantRows.length > 0 && sellableRows.length === 0) return null;
    // State Pricing app (ADR-044): the region is only set for stores where the app is active; base market only.
    const priceRegion = marketPriced ? null : await getScopedPriceRegion(tx);
    const statePrices = priceRegion ? await loadStatePriceMap(tx, ctx.tenantId, priceRegion, sellableRows.map((v) => v.id)) : new Map<string, { price: number; compareAtPrice: number | null }>();

    const variants: StorefrontVariant[] = sellableRows.map((v) => {
      const inv = inventoryByVariant[v.id];
      const terms = trade(v);
      // A trade buyer whose list allows any quantity is never told this is out of stock, and sees no stock count.
      const stockStatus = terms?.ignoreStock ? "in_stock" : variantStockStatus(v, inv);
      return {
        ...(terms ? { trade: { publicPrice: Number(v.price), minQty: terms.minQty, step: terms.step, breaks: terms.breaks, scheme: schemeText(terms.scheme) } } : {}),
        id: v.id,
        productId: v.productId,
        sku: v.sku,
        barcode: v.barcode,
        title: v.title,
        optionValues: v.optionValues as Record<string, string> | null,
        price: marketPriced ? (marketPrices.get(v.id)?.price ?? Number(v.price)) : (trade(v)?.unitPrice ?? statePrices.get(v.id)?.price ?? Number(v.price)),
        compareAtPrice: tradeBook
          ? undefined
          : marketPriced
          ? (marketPrices.get(v.id)?.compareAtPrice ?? undefined)
          : statePrices.has(v.id)
            ? (statePrices.get(v.id)?.compareAtPrice ?? undefined)
            : v.compareAtPrice ? Number(v.compareAtPrice) : undefined,
        costPrice: v.costPrice ? Number(v.costPrice) : undefined,
        weightGrams: v.weightGrams ?? undefined,
        dimensions: v.dimensions as Record<string, unknown> | null,
        trackInventory: v.trackInventory,
        allowBackorder: v.allowBackorder,
        preorderEnabled: v.preorderEnabled,
        preorderShipsOn: v.preorderShipsOn ? (typeof v.preorderShipsOn === "string" ? v.preorderShipsOn : (v.preorderShipsOn as Date).toISOString().slice(0, 10)) : null,
        preorderMessage: v.preorderMessage,
        position: v.position,
        imageMediaId: v.imageMediaId,
        stockStatus,
        availableQuantity: terms?.ignoreStock ? undefined : inv?.available,
        createdAt: v.createdAt ? (typeof v.createdAt === "string" ? v.createdAt : v.createdAt.toISOString()) : new Date().toISOString(),
        updatedAt: v.updatedAt ? (typeof v.updatedAt === "string" ? v.updatedAt : v.updatedAt.toISOString()) : new Date().toISOString(),
      };
    });

    const options: StorefrontOption[] = optionRows.map((o) => ({
      id: o.id,
      productId: o.productId,
      name: o.name,
      position: o.position,
      values: o.values,
    }));

    const detailsByMedia = await mediaStorageKeys(tx, mediaRows.map((m) => m.mediaId));
    const media: StorefrontMedia[] = mediaRows.map((m) => {
      const detail = detailsByMedia.get(m.mediaId);
      return {
        id: m.id,
        productId: m.productId,
        mediaId: m.mediaId,
        position: m.position,
        alt: m.alt || detail?.alt || p.title,
        kind: detail?.kind ?? "image",
        url: publicMediaUrl(detail?.storageKey),
        width: detail?.width,
        height: detail?.height,
        focalX: detail?.focalX,
        focalY: detail?.focalY,
        dominantColor: detail?.dominantColor,
        derivatives: detail?.derivatives,
      };
    });

    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      status: p.status,
      descriptionJson: p.descriptionJson,
      shortDescription: p.shortDescription,
      brandId: p.brandId,
      category: categoryRows[0] ?? null,
      brand: brandRow
        ? {
            id: brandRow.id,
            name: brandRow.name,
            slug: brandRow.slug,
            logoMediaId: brandRow.logoMediaId,
          }
        : null,
      productType: p.productType,
      tags: p.tags,
      seo: p.seo,
      requiresShipping: p.requiresShipping,
      kind: p.kind === "digital" ? "digital" : "physical",
      ...((await isClassProduct(tx, ctx.tenantId, p.id)) ? { isClass: true } : {}),
      isFeatured: p.isFeatured,
      priceOnRequest: Boolean(p.priceOnRequest),
      ratingAvg: p.ratingAvg,
      ratingCount: p.ratingCount,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      options,
      variants,
      media,
    };
  });
}

/** The page of the built-in listing of every listed product: `/products/all` (not a collection, so a store can use any slug). */
export const ALL_PRODUCTS_PATH = "/products/all";

/**
 * Every listed product in the shopper's market, with the same filters, sort and paging as a collection. Returned in the
 * collection shape (a virtual, rule-less automated collection) so the collection listing template can draw it.
 */
export async function getStorefrontAllProducts(
  rt: Runtime,
  ctx: TenantContext,
  opts?: CatalogListingOptions,
): Promise<StorefrontCollectionDetail | null> {
  const db = rt._db.db;
  if (!(await isFeatureEnabled(db, ctx.tenantId, "catalog"))) return null;
  return withMarketScope(db, ctx, async (tx) => {
    const now = new Date().toISOString();
    const virtual: ListingSource = { id: "all-products", type: "automated", match: "all", rules: [], sortOrder: "newest" };
    return {
      collection: {
        id: "all-products",
        title: "All products",
        slug: "all",
        type: "automated",
        rules: [],
        sortOrder: "newest",
        imageMediaId: null,
        description: null,
        descriptionJson: null,
        seo: {},
        published: true,
        indexable: true,
        createdAt: now,
        updatedAt: now,
      },
      ...(await listCollectionProducts(tx, ctx, virtual, opts)),
    };
  });
}

/**
 * Retrieves a collection and its published products with sorting and pagination.
 */
export async function getStorefrontCollection(
  rt: Runtime,
  ctx: TenantContext,
  slug: string,
  opts?: CatalogListingOptions,
): Promise<StorefrontCollectionDetail | null> {
  const db = rt._db.db;

  const catalogEnabled = await isFeatureEnabled(db, ctx.tenantId, "catalog");
  if (!catalogEnabled) {
    return null;
  }

  return withMarketScope(db, ctx, async (tx) => {
    const [col] = await tx
      .select()
      .from(schema.collections)
      .where(
        and(
          eq(schema.collections.tenantId, ctx.tenantId),
          eq(schema.collections.slug, slug),
          eq(schema.collections.published, true),
        ),
      )
      .limit(1);

    if (!col) {
      return null;
    }

    return {
      collection: {
        id: col.id,
        title: col.title,
        slug: col.slug,
        type: col.type,
        rules: col.rules,
        sortOrder: col.sortOrder,
        imageMediaId: col.imageMediaId,
        description: col.description ?? null,
        descriptionJson: (col.descriptionJson ?? null) as RichDescriptionValue | null,
        seo: col.seo,
        published: col.published,
        indexable: col.indexable,
        createdAt: col.createdAt.toISOString(),
        updatedAt: col.updatedAt.toISOString(),
      },
      ...(await listCollectionProducts(tx, ctx, col, opts)),
    };
  });
}

type ListingTx = Parameters<Parameters<typeof withTenant>[2]>[0];

/** A trade buyer's unit prices per listed product, one per variant they can buy. Null for everyone else. */
type TradePrices = Map<string, number[]> | null;

/**
 * The price filter, price slider and price sort must go by what this buyer pays, and a price list cannot be expressed in
 * the listing query, so its prices are worked out here (at quantity 1, as on the cards) and handed to the query. Only runs
 * for a signed-in trade buyer, and only under their price list's own cache key (ADR-062).
 */
async function loadTradePrices(tx: ListingTx, tenantId: string): Promise<TradePrices> {
  const priceList = await getScopedPriceList(tx);
  if (!priceList) return null;
  const rows = await tx
    .select({ id: schema.variants.id, productId: schema.variants.productId, price: schema.variants.price, kind: schema.products.kind })
    .from(schema.variants)
    .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
    .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]), isNull(schema.products.deletedAt)));
  const book = await loadPriceBook(tx, tenantId, priceList, rows.filter((r) => r.kind !== "digital").map((r) => r.id));
  const prices = new Map<string, number[]>();
  for (const r of rows) {
    // Digital goods keep their retail price for a trade buyer.
    const trade = r.kind === "digital" ? null : book.price(r.id, Number(r.price), 1);
    if (trade?.hidden) continue;
    prices.set(r.productId, [...(prices.get(r.productId) ?? []), trade?.unitPrice ?? Number(r.price)]);
  }
  return prices;
}

const isPriceSort = (sort: string | null | undefined) => sort === "price_asc" || sort === "price_desc";

/** Orders products by the lowest price each has for this buyer. */
function tradePriceOrder(prices: NonNullable<TradePrices>, direction: "asc" | "desc"): SQL {
  const ranked = [...prices].map(([id, list]) => ({ id, lowest: Math.min(...list) })).sort((a, b) => a.lowest - b.lowest).map((p) => p.id);
  const position = sql`array_position(${sql.param(ranked)}::uuid[], ${schema.products.id})`;
  return direction === "asc" ? sql`${position} asc` : sql`${position} desc nulls last`;
}
/** What the product listing needs from a collection, or from a category dressed as one (see getStorefrontCategory). */
type ListingSource = Pick<typeof schema.collections.$inferSelect, "id" | "type" | "rules" | "match" | "sortOrder">;

/** Products, paging and filter facets for one collection (shared with categories, which reuse the same filter menu and page template). */
async function listCollectionProducts(
  tx: ListingTx,
  ctx: TenantContext,
  col: ListingSource,
  opts?: CatalogListingOptions,
): Promise<{ products: StorefrontCollectionDetail["products"]; filterData: StorefrontFacetedResult | undefined }> {
    const page = Math.max(1, opts?.page ?? 1);
    const limit = Math.max(1, Math.min(100, opts?.limit ?? 24));
    const offset = (page - 1) * limit;

    // Look up filter menu if handle provided
    let filterMenu: typeof schema.menus.$inferSelect | undefined;
    if (opts?.filterMenuHandle) {
      const [found] = await tx
        .select()
        .from(schema.menus)
        .where(
          and(
            eq(schema.menus.tenantId, ctx.tenantId),
            eq(schema.menus.handle, opts.filterMenuHandle),
            eq(schema.menus.kind, "filter"),
          ),
        )
        .limit(1);
      filterMenu = found;
    }

    const rawItems = Array.isArray(filterMenu?.items) ? (filterMenu.items as Array<Record<string, unknown>>) : [];
    const facetDefs = rawItems
      .filter((it): it is typeof it & { type: "filter"; filter: { kind: string; label: string; display: string; optionName?: string; collapsed?: boolean } } =>
        Boolean(it && typeof it === "object" && it.type === "filter" && it.filter && typeof it.filter === "object"),
      )
      .slice(0, 10);

    const validOptionNames = facetDefs
      .filter((f) => f.filter.kind === "option" && typeof f.filter.optionName === "string" && f.filter.optionName.trim().length > 0)
      .map((f) => f.filter.optionName?.trim() ?? "")
      .filter(Boolean);

    // Parse filter inputs with bounded limits
    const rawFilters = opts?.filters ?? {};
    const parsedInStock = opts?.inStockOnly || rawFilters["in_stock"] === "1" || rawFilters["in_stock"] === "true" || rawFilters["inStockOnly"] === "true";

    let priceMin: number | undefined;
    let priceMax: number | undefined;
    const rawPrice = rawFilters["price"];
    if (typeof rawPrice === "string" && rawPrice.includes("-")) {
      const [minStr, maxStr] = rawPrice.split("-");
      const minNum = minStr && minStr.trim() !== "" ? Number(minStr) : undefined;
      const maxNum = maxStr && maxStr.trim() !== "" ? Number(maxStr) : undefined;
      if (minNum !== undefined && !Number.isNaN(minNum)) {
        priceMin = Math.max(0, Math.min(1_000_000_000, Math.round(minNum)));
      }
      if (maxNum !== undefined && !Number.isNaN(maxNum)) {
        priceMax = Math.max(0, Math.min(1_000_000_000, Math.round(maxNum)));
      }
    }

    const parseListParam = (val: unknown): string[] => {
      if (!val) return [];
      const parts = Array.isArray(val) ? val.map(String) : String(val).split(",");
      return parts.map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 20);
    };

    const brandSlugs = parseListParam(rawFilters["brand"]);
    const categorySlugs = parseListParam(rawFilters["category"]);
    const collectionSlugs = parseListParam(rawFilters["collection"]);
    const tags = parseListParam(rawFilters["tag"]);

    const optionsFilters: Record<string, string[]> = {};
    for (const optName of validOptionNames) {
      const val = rawFilters[optName.toLowerCase()] ?? rawFilters[optName];
      const parsedVals = parseListParam(val);
      if (parsedVals.length > 0) {
        optionsFilters[optName] = parsedVals;
      }
    }

    // Worked out only when a price filter, price sort or price slider is in play.
    const usesPrice = priceMin !== undefined || priceMax !== undefined || isPriceSort(opts?.sort ?? col.sortOrder) || facetDefs.some((f) => f.filter.kind === "price");
    const tradePrices = usesPrice ? await loadTradePrices(tx, ctx.tenantId) : null;

    // Build parameterized filter conditions
    const filterConditions: SQL[] = [];
    if (parsedInStock) {
      filterConditions.push(
        productHasStockSql()
      );
    }
    if (tradePrices && (priceMin !== undefined || priceMax !== undefined)) {
      const matching = [...tradePrices].filter(([, list]) => list.some((p) => p >= (priceMin ?? 0) && p <= (priceMax ?? Number.MAX_SAFE_INTEGER))).map(([id]) => id);
      filterConditions.push(matching.length > 0 ? inArray(schema.products.id, matching) : sql`false`);
    } else if (priceMin !== undefined && priceMax !== undefined) {
      filterConditions.push(
        sql`exists (select 1 from variants v where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id} and market_variant_price(v.tenant_id, v.id, v.price) >= ${priceMin} and market_variant_price(v.tenant_id, v.id, v.price) <= ${priceMax})`
      );
    } else if (priceMin !== undefined) {
      filterConditions.push(
        sql`exists (select 1 from variants v where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id} and market_variant_price(v.tenant_id, v.id, v.price) >= ${priceMin})`
      );
    } else if (priceMax !== undefined) {
      filterConditions.push(
        sql`exists (select 1 from variants v where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id} and market_variant_price(v.tenant_id, v.id, v.price) <= ${priceMax})`
      );
    }
    if (brandSlugs.length > 0) {
      filterConditions.push(
        sql`exists (select 1 from ${schema.brands} where ${schema.brands.tenantId} = ${schema.products.tenantId} and ${schema.brands.id} = ${schema.products.brandId} and ${inArray(schema.brands.slug, brandSlugs)})`
      );
    }
    if (categorySlugs.length > 0) {
      filterConditions.push(
        sql`exists (select 1 from ${schema.productCategories} join ${schema.categories} on ${schema.categories.tenantId} = ${schema.productCategories.tenantId} and ${schema.categories.id} = ${schema.productCategories.categoryId} where ${schema.productCategories.tenantId} = ${schema.products.tenantId} and ${schema.productCategories.productId} = ${schema.products.id} and ${inArray(schema.categories.slug, categorySlugs)})`
      );
    }
    if (collectionSlugs.length > 0) {
      filterConditions.push(
        sql`exists (select 1 from ${schema.collectionProducts} join ${schema.collections} on ${schema.collections.tenantId} = ${schema.collectionProducts.tenantId} and ${schema.collections.id} = ${schema.collectionProducts.collectionId} where ${schema.collectionProducts.tenantId} = ${schema.products.tenantId} and ${schema.collectionProducts.productId} = ${schema.products.id} and ${inArray(schema.collections.slug, collectionSlugs)})`
      );
    }
    if (tags.length > 0) {
      const tagCond = or(...tags.map((t) => sql`${t} = ANY(${schema.products.tags})`));
      if (tagCond) filterConditions.push(tagCond);
    }
    for (const [optName, optVals] of Object.entries(optionsFilters)) {
      if (optVals.length > 0) {
        filterConditions.push(
          sql`exists (select 1 from variants v where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id} and ${or(...optVals.map((val) => sql`v.option_values ->> ${optName} = ${val}`))})`
        );
      }
    }

    const minPriceSql = sql`(select min(market_variant_price(v.tenant_id, v.id, v.price)) from variants v where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id})`;

    const effectiveSort = opts?.sort ?? col.sortOrder;
    let orderClause = asc(schema.products.createdAt);
    if (effectiveSort === "price_asc") {
      orderClause = tradePrices ? tradePriceOrder(tradePrices, "asc") : asc(minPriceSql);
    } else if (effectiveSort === "price_desc") {
      orderClause = tradePrices ? tradePriceOrder(tradePrices, "desc") : desc(minPriceSql);
    } else if (effectiveSort === "newest" || effectiveSort === "created_desc") {
      orderClause = desc(schema.products.createdAt);
    } else if (effectiveSort === "oldest" || effectiveSort === "created_asc") {
      orderClause = asc(schema.products.createdAt);
    } else if (effectiveSort === "title" || effectiveSort === "title_asc") {
      orderClause = asc(schema.products.title);
    } else if (effectiveSort === "title_desc") {
      orderClause = desc(schema.products.title);
    } else if (effectiveSort === "popularity") {
      orderClause = popularityOrder();
    } else if (effectiveSort === "rating") {
      orderClause = ratingOrder();
    }

    let prodRows: Array<{ product: typeof schema.products.$inferSelect }>;
    let total: number;

    const isAutomated = col.type === "automated" && col.rules;
    const combinedRules = isAutomated ? buildRulesCondition(parseCollectionRules(col.rules), col.match, await loadRuleIndex(tx, ctx.tenantId), schema.products, new Set([`k:${col.id}`])) : undefined;

    const autoBaseWhere = and(
      eq(schema.products.tenantId, ctx.tenantId),
      inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
      isNull(schema.products.deletedAt),
      combinedRules,
    );

    const manualBaseWhere = and(
      eq(schema.collectionProducts.collectionId, col.id),
      inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
      isNull(schema.products.deletedAt),
    );

    if (isAutomated) {
      const autoWhere = and(autoBaseWhere, ...filterConditions);

      prodRows = await tx
        .select({ product: schema.products })
        .from(schema.products)
        .where(autoWhere)
        .orderBy(orderClause)
        .limit(limit)
        .offset(offset);

      const countRows = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.products)
        .where(autoWhere);

      total = Number(countRows[0]?.count ?? prodRows.length);
    } else {
      const baseWhere = and(manualBaseWhere, ...filterConditions);

      const manualOrderClause = (effectiveSort === "manual")
        ? asc(schema.collectionProducts.position)
        : orderClause;

      prodRows = await tx
        .select({
          product: schema.products,
        })
        .from(schema.collectionProducts)
        .innerJoin(
          schema.products,
          and(
            eq(schema.products.tenantId, schema.collectionProducts.tenantId),
            eq(schema.products.id, schema.collectionProducts.productId),
          ),
        )
        .where(baseWhere)
        .orderBy(manualOrderClause)
        .limit(limit)
        .offset(offset);

      const countRows = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.collectionProducts)
        .innerJoin(
          schema.products,
          and(
            eq(schema.products.tenantId, schema.collectionProducts.tenantId),
            eq(schema.products.id, schema.collectionProducts.productId),
          ),
        )
        .where(baseWhere);

      total = Number(countRows[0]?.count ?? prodRows.length);
    }

    const productList = prodRows.map((r) => r.product);
    const productIds = productList.map((p) => p.id);
    const summaryItems = await buildProductSummaries(tx, productIds, productList);

    // Compute facet metadata and counts if filterMenu provided
    let filterData: StorefrontFacetedResult | undefined = undefined;
    if (filterMenu && facetDefs.length > 0) {
      const facets: StorefrontFacet[] = [];

      for (const f of facetDefs) {
        const k = f.filter.kind as StorefrontFacet["kind"];
        const display = f.filter.display as StorefrontFacet["display"];

        if (k === "availability") {
          const availCheckSql = productHasStockSql();
          let inStockCount: number;

          if (isAutomated) {
            const [availRow] = await tx
              .select({
                inStockCount: sql<number>`count(case when ${availCheckSql} then 1 end)::int`,
              })
              .from(schema.products)
              .where(autoBaseWhere);
            inStockCount = Number(availRow?.inStockCount ?? 0);
          } else {
            const [availRow] = await tx
              .select({
                inStockCount: sql<number>`count(case when ${availCheckSql} then 1 end)::int`,
              })
              .from(schema.collectionProducts)
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.collectionProducts.tenantId),
                  eq(schema.products.id, schema.collectionProducts.productId),
                ),
              )
              .where(manualBaseWhere);
            inStockCount = Number(availRow?.inStockCount ?? 0);
          }

          facets.push({
            id: "availability",
            kind: "availability",
            label: f.filter.label,
            display,
            collapsed: f.filter.collapsed,
            values: [
              {
                value: "1",
                label: "In stock",
                count: inStockCount,
                selected: Boolean(parsedInStock),
              },
            ],
          });
        } else if (k === "price") {
          let minPrice: number;
          let maxPrice: number;

          if (tradePrices) {
            const listed = isAutomated
              ? await tx.select({ id: schema.products.id }).from(schema.products).where(autoBaseWhere)
              : await tx
                  .select({ id: schema.products.id })
                  .from(schema.collectionProducts)
                  .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.collectionProducts.tenantId), eq(schema.products.id, schema.collectionProducts.productId)))
                  .where(manualBaseWhere);
            const all = listed.flatMap((p) => tradePrices.get(p.id) ?? []);
            minPrice = all.reduce((a, b) => Math.min(a, b), all[0] ?? 0);
            maxPrice = all.reduce((a, b) => Math.max(a, b), 0);
          } else if (isAutomated) {
            const [priceRow] = await tx
              .select({
                minPrice: sql<number>`coalesce(min(market_variant_price(${schema.variants.tenantId}, ${schema.variants.id}, ${schema.variants.price})), 0)::int`,
                maxPrice: sql<number>`coalesce(max(market_variant_price(${schema.variants.tenantId}, ${schema.variants.id}, ${schema.variants.price})), 0)::int`,
              })
              .from(schema.variants)
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.variants.tenantId),
                  eq(schema.products.id, schema.variants.productId),
                  autoBaseWhere,
                ),
              );
            minPrice = Number(priceRow?.minPrice ?? 0);
            maxPrice = Number(priceRow?.maxPrice ?? 0);
          } else {
            const [priceRow] = await tx
              .select({
                minPrice: sql<number>`coalesce(min(market_variant_price(${schema.variants.tenantId}, ${schema.variants.id}, ${schema.variants.price})), 0)::int`,
                maxPrice: sql<number>`coalesce(max(market_variant_price(${schema.variants.tenantId}, ${schema.variants.id}, ${schema.variants.price})), 0)::int`,
              })
              .from(schema.variants)
              .innerJoin(
                schema.collectionProducts,
                and(
                  eq(schema.collectionProducts.tenantId, schema.variants.tenantId),
                  eq(schema.collectionProducts.productId, schema.variants.productId),
                  eq(schema.collectionProducts.collectionId, col.id),
                ),
              )
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.collectionProducts.tenantId),
                  eq(schema.products.id, schema.collectionProducts.productId),
                  inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
                  isNull(schema.products.deletedAt),
                ),
              );
            minPrice = Number(priceRow?.minPrice ?? 0);
            maxPrice = Number(priceRow?.maxPrice ?? 0);
          }

          facets.push({
            id: "price",
            kind: "price",
            label: f.filter.label,
            display,
            collapsed: f.filter.collapsed,
            range: {
              min: minPrice,
              max: maxPrice,
              currentMin: priceMin,
              currentMax: priceMax,
            },
          });
        } else if (k === "brand") {
          let brandRows: Array<{ name: string; slug: string; count: number }>;
          if (isAutomated) {
            brandRows = await tx
              .select({
                name: schema.brands.name,
                slug: schema.brands.slug,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.brands)
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.brands.tenantId),
                  eq(schema.products.brandId, schema.brands.id),
                  autoBaseWhere,
                ),
              )
              .where(eq(schema.brands.tenantId, ctx.tenantId))
              .groupBy(schema.brands.id, schema.brands.name, schema.brands.slug)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          } else {
            brandRows = await tx
              .select({
                name: schema.brands.name,
                slug: schema.brands.slug,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.brands)
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.brands.tenantId),
                  eq(schema.products.brandId, schema.brands.id),
                  inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
                  isNull(schema.products.deletedAt),
                ),
              )
              .innerJoin(
                schema.collectionProducts,
                and(
                  eq(schema.collectionProducts.tenantId, schema.products.tenantId),
                  eq(schema.collectionProducts.productId, schema.products.id),
                  eq(schema.collectionProducts.collectionId, col.id),
                ),
              )
              .where(eq(schema.brands.tenantId, ctx.tenantId))
              .groupBy(schema.brands.id, schema.brands.name, schema.brands.slug)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          }

          facets.push({
            id: "brand",
            kind: "brand",
            label: f.filter.label,
            display,
            collapsed: f.filter.collapsed,
            values: brandRows.map((b) => ({
              value: b.slug,
              label: b.name,
              count: Number(b.count),
              selected: brandSlugs.includes(b.slug),
            })),
          });
        } else if (k === "category") {
          let catRows: Array<{ name: string; slug: string; count: number }>;
          if (isAutomated) {
            catRows = await tx
              .select({
                name: schema.categories.name,
                slug: schema.categories.slug,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.categories)
              .innerJoin(
                schema.productCategories,
                and(
                  eq(schema.productCategories.tenantId, schema.categories.tenantId),
                  eq(schema.productCategories.categoryId, schema.categories.id),
                ),
              )
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.productCategories.tenantId),
                  eq(schema.products.id, schema.productCategories.productId),
                  autoBaseWhere,
                ),
              )
              .where(eq(schema.categories.tenantId, ctx.tenantId))
              .groupBy(schema.categories.id, schema.categories.name, schema.categories.slug)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          } else {
            catRows = await tx
              .select({
                name: schema.categories.name,
                slug: schema.categories.slug,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.categories)
              .innerJoin(
                schema.productCategories,
                and(
                  eq(schema.productCategories.tenantId, schema.categories.tenantId),
                  eq(schema.productCategories.categoryId, schema.categories.id),
                ),
              )
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.productCategories.tenantId),
                  eq(schema.products.id, schema.productCategories.productId),
                  inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
                  isNull(schema.products.deletedAt),
                ),
              )
              .innerJoin(
                schema.collectionProducts,
                and(
                  eq(schema.collectionProducts.tenantId, schema.products.tenantId),
                  eq(schema.collectionProducts.productId, schema.products.id),
                  eq(schema.collectionProducts.collectionId, col.id),
                ),
              )
              .where(eq(schema.categories.tenantId, ctx.tenantId))
              .groupBy(schema.categories.id, schema.categories.name, schema.categories.slug)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          }

          facets.push({
            id: "category",
            kind: "category",
            label: f.filter.label,
            display,
            collapsed: f.filter.collapsed,
            values: catRows.map((c) => ({
              value: c.slug,
              label: c.name,
              count: Number(c.count),
              selected: categorySlugs.includes(c.slug),
            })),
          });
        } else if (k === "tag") {
          let tagRows: Array<{ tag: string; count: number }>;
          if (isAutomated) {
            tagRows = await tx
              .select({
                tag: sql<string>`unnest(${schema.products.tags})`,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.products)
              .where(
                and(
                  autoBaseWhere,
                  sql`array_length(${schema.products.tags}, 1) > 0`,
                ),
              )
              .groupBy(sql`1`)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          } else {
            tagRows = await tx
              .select({
                tag: sql<string>`unnest(${schema.products.tags})`,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.products)
              .innerJoin(
                schema.collectionProducts,
                and(
                  eq(schema.collectionProducts.tenantId, schema.products.tenantId),
                  eq(schema.collectionProducts.productId, schema.products.id),
                  eq(schema.collectionProducts.collectionId, col.id),
                ),
              )
              .where(
                and(
                  eq(schema.products.tenantId, ctx.tenantId),
                  inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
                  isNull(schema.products.deletedAt),
                  sql`array_length(${schema.products.tags}, 1) > 0`,
                ),
              )
              .groupBy(sql`1`)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          }

          facets.push({
            id: "tag",
            kind: "tag",
            label: f.filter.label,
            display,
            collapsed: f.filter.collapsed,
            values: tagRows.map((t) => ({
              value: t.tag,
              label: t.tag,
              count: Number(t.count),
              selected: tags.includes(t.tag),
            })),
          });
        } else if (k === "option" && f.filter.optionName) {
          const optName = f.filter.optionName.trim();
          let optRows: Array<{ val: string; count: number }>;

          if (isAutomated) {
            optRows = await tx
              .select({
                val: sql<string>`${schema.variants.optionValues}->>${optName}`,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.variants)
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.variants.tenantId),
                  eq(schema.products.id, schema.variants.productId),
                  autoBaseWhere,
                ),
              )
              .where(
                and(
                  eq(schema.variants.tenantId, ctx.tenantId),
                  sql`${schema.variants.optionValues}->>${optName} IS NOT NULL`,
                ),
              )
              .groupBy(sql`1`)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          } else {
            optRows = await tx
              .select({
                val: sql<string>`${schema.variants.optionValues}->>${optName}`,
                count: sql<number>`count(distinct ${schema.products.id})::int`,
              })
              .from(schema.variants)
              .innerJoin(
                schema.products,
                and(
                  eq(schema.products.tenantId, schema.variants.tenantId),
                  eq(schema.products.id, schema.variants.productId),
                  inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
                  isNull(schema.products.deletedAt),
                ),
              )
              .innerJoin(
                schema.collectionProducts,
                and(
                  eq(schema.collectionProducts.tenantId, schema.products.tenantId),
                  eq(schema.collectionProducts.productId, schema.products.id),
                  eq(schema.collectionProducts.collectionId, col.id),
                ),
              )
              .where(
                and(
                  eq(schema.variants.tenantId, ctx.tenantId),
                  sql`${schema.variants.optionValues}->>${optName} IS NOT NULL`,
                ),
              )
              .groupBy(sql`1`)
              .orderBy(desc(sql`count(distinct ${schema.products.id})`))
              .limit(20);
          }

          facets.push({
            id: optName.toLowerCase(),
            kind: "option",
            label: f.filter.label,
            display,
            optionName: optName,
            collapsed: f.filter.collapsed,
            values: optRows.map((o) => ({
              value: o.val,
              label: o.val,
              count: Number(o.count),
              selected: optionsFilters[optName]?.includes(o.val) ?? false,
            })),
          });
        }
      }

      const activeFilterCount =
        (parsedInStock ? 1 : 0) +
        (priceMin !== undefined || priceMax !== undefined ? 1 : 0) +
        brandSlugs.length +
        categorySlugs.length +
        collectionSlugs.length +
        tags.length +
        Object.values(optionsFilters).reduce((acc, v) => acc + v.length, 0);

      filterData = {
        menuHandle: filterMenu.handle,
        facets,
        activeFilterCount,
      };
    }

    return {
      products: {
        items: summaryItems,
        total,
        page,
        limit,
      },
      filterData,
    };
}

/**
 * Retrieves a category and its published products with sorting and pagination.
 */
export async function getStorefrontCategory(
  rt: Runtime,
  ctx: TenantContext,
  slug: string,
  opts?: CatalogListingOptions,
): Promise<StorefrontCategoryDetail | null> {
  const db = rt._db.db;

  const catalogEnabled = await isFeatureEnabled(db, ctx.tenantId, "catalog");
  if (!catalogEnabled) {
    return null;
  }

  return withMarketScope(db, ctx, async (tx) => {
    const [cat] = await tx
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.slug, slug))
      .limit(1);

    if (!cat) {
      return null;
    }

    // With a filter menu (the collection template asks for one) the category is listed by the same code as a collection: its own
    // rules when automated, otherwise "is in this category", so filters, price slider and counts work the same on both pages.
    if (opts?.filterMenuHandle) {
      const asCollection: ListingSource = {
        id: cat.id,
        type: "automated",
        match: cat.type === "automated" ? cat.match : "all",
        rules: cat.type === "automated" ? cat.rules : [{ field: "category", operator: "equals", value: cat.id }],
        sortOrder: cat.sortOrder === "manual" ? "newest" : cat.sortOrder,
      };
      const listed = await listCollectionProducts(tx, ctx, asCollection, opts);
      return {
        category: {
          id: cat.id,
          parentId: cat.parentId,
          name: cat.name,
          slug: cat.slug,
          description: cat.description,
          descriptionJson: (cat.descriptionJson ?? null) as RichDescriptionValue | null,
          position: cat.position,
          imageMediaId: cat.imageMediaId,
          seo: cat.seo,
          createdAt: cat.createdAt.toISOString(),
          updatedAt: cat.updatedAt.toISOString(),
        },
        products: listed.products,
        filterData: listed.filterData,
      };
    }

    const page = Math.max(1, opts?.page ?? 1);
    const limit = Math.max(1, Math.min(100, opts?.limit ?? 24));
    const offset = (page - 1) * limit;

    const inStockCondition = opts?.inStockOnly
      ? productHasStockSql()
      : undefined;

    const minPriceSql = sql`(select min(market_variant_price(v.tenant_id, v.id, v.price)) from variants v where v.tenant_id = ${schema.products.tenantId} and v.product_id = ${schema.products.id})`;
    // The shopper's choice wins; otherwise the category's own default order (like a collection's).
    const effectiveSort = opts?.sort ?? cat.sortOrder;
    const tradePrices = isPriceSort(effectiveSort) ? await loadTradePrices(tx, ctx.tenantId) : null;
    let orderClause: SQL = asc(schema.productCategories.position);
    if (effectiveSort === "price_asc") {
      orderClause = tradePrices ? tradePriceOrder(tradePrices, "asc") : asc(minPriceSql);
    } else if (effectiveSort === "price_desc") {
      orderClause = tradePrices ? tradePriceOrder(tradePrices, "desc") : desc(minPriceSql);
    } else if (effectiveSort === "newest" || effectiveSort === "created_desc") {
      orderClause = desc(schema.products.createdAt);
    } else if (effectiveSort === "oldest" || effectiveSort === "created_asc") {
      orderClause = asc(schema.products.createdAt);
    } else if (effectiveSort === "title" || effectiveSort === "title_asc") {
      orderClause = asc(schema.products.title);
    } else if (effectiveSort === "title_desc") {
      orderClause = desc(schema.products.title);
    } else if (effectiveSort === "popularity") {
      orderClause = popularityOrder();
    } else if (effectiveSort === "rating") {
      orderClause = ratingOrder();
    }

    let prodRows: Array<{ product: typeof schema.products.$inferSelect }>;
    let total: number;

    if (cat.type === "automated") {
      // Every listed product that matches the category's rules; "manual" order has no meaning here, so newest first.
      const combined = buildRulesCondition(parseCollectionRules(cat.rules), cat.match, await loadRuleIndex(tx, ctx.tenantId), schema.products, new Set([`c:${cat.id}`])) ?? sql`false`;
      const autoWhere = and(
        eq(schema.products.tenantId, ctx.tenantId),
        inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
        isNull(schema.products.deletedAt),
        combined,
        inStockCondition,
      );
      const autoOrder = effectiveSort === "manual" ? desc(schema.products.createdAt) : orderClause;
      prodRows = await tx.select({ product: schema.products }).from(schema.products).where(autoWhere).orderBy(autoOrder).limit(limit).offset(offset);
      const countRows = await tx.select({ count: sql<number>`count(*)::int` }).from(schema.products).where(autoWhere);
      total = Number(countRows[0]?.count ?? prodRows.length);
    } else {
      const baseWhere = and(
        eq(schema.productCategories.categoryId, cat.id),
        inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]),
        isNull(schema.products.deletedAt),
        inStockCondition,
      );
      const join = and(
        eq(schema.products.tenantId, schema.productCategories.tenantId),
        eq(schema.products.id, schema.productCategories.productId),
      );
      prodRows = await tx
        .select({ product: schema.products })
        .from(schema.productCategories)
        .innerJoin(schema.products, join)
        .where(baseWhere)
        .orderBy(orderClause)
        .limit(limit)
        .offset(offset);
      const countRows = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.productCategories)
        .innerJoin(schema.products, join)
        .where(baseWhere);
      total = Number(countRows[0]?.count ?? prodRows.length);
    }

    const productList = prodRows.map((r) => r.product);
    const productIds = productList.map((p) => p.id);
    const summaryItems = await buildProductSummaries(tx, productIds, productList);

    return {
      category: {
        id: cat.id,
        parentId: cat.parentId,
        name: cat.name,
        slug: cat.slug,
        description: cat.description,
        descriptionJson: (cat.descriptionJson ?? null) as RichDescriptionValue | null,
        position: cat.position,
        imageMediaId: cat.imageMediaId,
        seo: cat.seo,
        createdAt: cat.createdAt.toISOString(),
        updatedAt: cat.updatedAt.toISOString(),
      },
      products: {
        items: summaryItems,
        total,
        page,
        limit,
      },
    };
  });
}

export interface StorefrontCategoryCard {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | undefined;
  imageAlt: string | null;
  /** Products visible in the storefront under this category. */
  productCount: number;
}

/**
 * Every active category that has at least one listed product, for the storefront's categories page (the category
 * counterpart of the collections archive). Top-level categories first, then their children, each in the owner's order.
 * Empty when the catalog feature is off.
 */
export async function listStorefrontCategories(rt: Runtime, ctx: TenantContext): Promise<StorefrontCategoryCard[]> {
  const db = rt._db.db;
  if (!(await isFeatureEnabled(db, ctx.tenantId, "catalog"))) return [];

  return withMarketScope(db, ctx, async (tx) => {
    const counts = await tx
      .select({ categoryId: schema.productCategories.categoryId, n: sql<number>`count(*)::int` })
      .from(schema.productCategories)
      .innerJoin(
        schema.products,
        and(eq(schema.products.tenantId, schema.productCategories.tenantId), eq(schema.products.id, schema.productCategories.productId)),
      )
      .where(and(inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]), isNull(schema.products.deletedAt)))
      .groupBy(schema.productCategories.categoryId);
    const countById = new Map(counts.map((c) => [c.categoryId, Number(c.n)]));

    const rows = await tx
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.isActive, true))
      .orderBy(asc(schema.categories.position), asc(schema.categories.name));

    // An automated category has no assigned products: its count is however many listed products match its rules.
    const ruleIndex = rows.some((c) => c.type === "automated") ? await loadRuleIndex(tx, ctx.tenantId) : null;
    for (const c of rows) {
      if (c.type !== "automated" || !ruleIndex) continue;
      const combined = buildRulesCondition(parseCollectionRules(c.rules), c.match, ruleIndex, schema.products, new Set([`c:${c.id}`])) ?? sql`false`;
      const [row] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.products)
        .where(and(eq(schema.products.tenantId, ctx.tenantId), inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]), isNull(schema.products.deletedAt), combined));
      countById.set(c.id, Number(row?.n ?? 0));
    }

    const visible = rows.filter((c) => (countById.get(c.id) ?? 0) > 0);
    const media = await mediaStorageKeys(
      tx,
      visible.map((c) => c.imageMediaId).filter((id): id is string => Boolean(id)),
    );

    const cards = visible.map((c) => {
      const detail = c.imageMediaId ? media.get(c.imageMediaId) : undefined;
      return {
        id: c.id,
        parentId: c.parentId,
        name: c.name,
        slug: c.slug,
        description: c.description,
        imageUrl: publicMediaUrl(detail?.storageKey),
        imageAlt: detail?.alt ?? null,
        productCount: countById.get(c.id) ?? 0,
      } satisfies StorefrontCategoryCard;
    });
    // Top-level first, children after: a stable, simple order for a flat grid.
    return [...cards.filter((c) => !c.parentId), ...cards.filter((c) => c.parentId)];
  });
}

interface MediaStorageDetail {
  storageKey: string;
  kind: "image" | "video" | "document";
  alt: string | null;
  width?: number | null;
  height?: number | null;
  focalX?: number | null;
  focalY?: number | null;
  dominantColor?: string | null;
  derivatives?: Record<string, { key: string; width: number; height: number; bytes: number }> | null;
}

/** Storage details of the given media files, by media id. */
async function mediaStorageKeys(
  tx: Parameters<Parameters<typeof withTenant>[2]>[0],
  mediaIds: string[],
): Promise<Map<string, MediaStorageDetail>> {
  const ids = [...new Set(mediaIds)];
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: schema.media.id,
      storageKey: schema.media.storageKey,
      kind: schema.media.kind,
      alt: schema.media.alt,
      width: schema.media.width,
      height: schema.media.height,
      focalX: schema.media.focalX,
      focalY: schema.media.focalY,
      dominantColor: schema.media.dominantColor,
      derivatives: schema.media.derivatives,
    })
    .from(schema.media)
    .where(inArray(schema.media.id, ids));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        storageKey: r.storageKey,
        kind: (r.kind as "image" | "video" | "document") ?? "image",
        alt: r.alt,
        width: r.width,
        height: r.height,
        focalX: r.focalX,
        focalY: r.focalY,
        dominantColor: r.dominantColor,
        derivatives: r.derivatives as Record<string, { key: string; width: number; height: number; bytes: number }> | null,
      },
    ]),
  );
}

/**
 * Products for the storefront home page grid: the newest visible products (featured ones first), or the products of one
 * published collection. Returns an empty list when the catalog feature is off or nothing is published yet.
 */
export async function getStorefrontFeaturedProducts(
  rt: Runtime,
  ctx: TenantContext,
  opts?: { limit?: number | undefined; collectionSlug?: string | undefined },
): Promise<StorefrontProductSummary[]> {
  const db = rt._db.db;
  if (!(await isFeatureEnabled(db, ctx.tenantId, "catalog"))) return [];
  const limit = Math.max(1, Math.min(48, opts?.limit ?? 8));

  if (opts?.collectionSlug) {
    const res = await getStorefrontCollection(rt, ctx, opts.collectionSlug, { limit });
    return res?.products.items ?? [];
  }

  return withMarketScope(db, ctx, async (tx) => {
    const rows = await tx
      .select()
      .from(schema.products)
      .where(and(inArray(schema.products.status, [...LISTED_PRODUCT_STATUSES]), isNull(schema.products.deletedAt)))
      .orderBy(desc(schema.products.isFeatured), desc(schema.products.createdAt))
      .limit(limit);
    return buildProductSummaries(tx, rows.map((r) => r.id), rows);
  });
}

/**
 * Helper to build product summaries from product records with price bounds and primary image.
 */
export async function buildProductSummaries(
  tx: Parameters<Parameters<typeof withTenant>[2]>[0],
  productIds: string[],
  products: Array<typeof schema.products.$inferSelect>,
): Promise<StorefrontProductSummary[]> {
  if (productIds.length === 0) return [];

  // Query variants to determine min/max prices
  const variantRows = await tx
    .select({
      id: schema.variants.id,
      title: schema.variants.title,
      optionValues: schema.variants.optionValues,
      trackInventory: schema.variants.trackInventory,
      allowBackorder: schema.variants.allowBackorder,
      productId: schema.variants.productId,
      price: schema.variants.price,
      compareAtPrice: schema.variants.compareAtPrice,
    })
    .from(schema.variants)
    .where(inArray(schema.variants.productId, productIds));

  const summaryMarketId = await getScopedMarketId(tx);
  const summaryMarketPriced = await isNonBaseMarket(tx, tenantIdOf(products), summaryMarketId);
  const summaryPrices = summaryMarketPriced ? await loadMarketPriceMap(tx, tenantIdOf(products), summaryMarketId, variantRows.map((v) => v.id)) : new Map<string, { price: number; compareAtPrice: number | null }>();

  const pricesByProduct: Record<
    string,
    {
      priceMin: number;
      priceMax: number;
      compareAtPriceMin?: number | undefined;
      compareAtPriceMax?: number | undefined;
    }
  > = {};

  // State Pricing app (ADR-044): cards show the same state price as the product page; base market only.
  const priceRegion = summaryMarketPriced ? null : await getScopedPriceRegion(tx);
  const statePrices = priceRegion ? await loadStatePriceMap(tx, tenantIdOf(products), priceRegion, variantRows.map((v) => v.id)) : new Map<string, { price: number; compareAtPrice: number | null }>();
  const summaryPriceList = summaryMarketPriced ? null : await getScopedPriceList(tx);
  const tradeBook = summaryPriceList ? await loadPriceBook(tx, tenantIdOf(products), summaryPriceList, variantRows.map((v) => v.id)) : null;
  const digitalIds = new Set(products.filter((p) => p.kind === "digital").map((p) => p.id));
  const tradePrice = (v: (typeof variantRows)[number]) => (digitalIds.has(v.productId) ? undefined : tradeBook?.price(v.id, Number(v.price), 1));
  /** A variant's price outside another market: the trade buyer's, else the state's (with that row's compare-at), else its own. */
  const regionalPrice = (v: (typeof variantRows)[number]): { price: number; compareAt: number | undefined } => {
    const own = tradePrice(v);
    if (own) return { price: own.unitPrice, compareAt: undefined };
    const state = statePrices.get(v.id);
    if (state) return { price: state.price, compareAt: state.compareAtPrice ?? undefined };
    return { price: Number(v.price), compareAt: v.compareAtPrice ? Number(v.compareAtPrice) : undefined };
  };

  for (const v of variantRows) {
    const pId = v.productId;
    if (summaryMarketPriced && !summaryPrices.has(v.id)) continue;
    if (tradePrice(v)?.hidden) continue;
    const own = regionalPrice(v);
    const price = summaryMarketPriced ? (summaryPrices.get(v.id)?.price ?? Number(v.price)) : own.price;
    const compareAt = summaryMarketPriced ? (summaryPrices.get(v.id)?.compareAtPrice ?? undefined) : own.compareAt;
    const existing = pricesByProduct[pId];

    if (!existing) {
      pricesByProduct[pId] = {
        priceMin: price,
        priceMax: price,
        compareAtPriceMin: compareAt,
        compareAtPriceMax: compareAt,
      };
    } else {
      existing.priceMin = Math.min(existing.priceMin, price);
      existing.priceMax = Math.max(existing.priceMax, price);
      if (compareAt !== undefined) {
        existing.compareAtPriceMin =
          existing.compareAtPriceMin !== undefined
            ? Math.min(existing.compareAtPriceMin, compareAt)
            : compareAt;
        existing.compareAtPriceMax =
          existing.compareAtPriceMax !== undefined
            ? Math.max(existing.compareAtPriceMax, compareAt)
            : compareAt;
      }
    }
  }

  // Query primary media
  const mediaRows = await tx
    .select({
      productId: schema.productMedia.productId,
      mediaId: schema.productMedia.mediaId,
      alt: schema.productMedia.alt,
      position: schema.productMedia.position,
    })
    .from(schema.productMedia)
    .where(inArray(schema.productMedia.productId, productIds))
    .orderBy(schema.productMedia.position);

  const detailsByMedia = await mediaStorageKeys(tx, mediaRows.map((m) => m.mediaId));
  const productTitleMap = new Map(products.map((p) => [p.id, p.title]));
  const mediaByProduct: Record<
    string,
    {
      mediaId: string;
      alt: string | null;
      url: string | undefined;
      kind: "image" | "video" | "document";
      width?: number | null | undefined;
      height?: number | null | undefined;
      focalX?: number | null | undefined;
      focalY?: number | null | undefined;
      dominantColor?: string | null | undefined;
      derivatives?: Record<string, { key: string; width: number; height: number; bytes: number }> | null | undefined;
    }
  > = {};
  for (const m of mediaRows) {
    if (!mediaByProduct[m.productId]) {
      const detail = detailsByMedia.get(m.mediaId);
      // In listings, primaryImage must be an image (skip videos)
      if (detail && detail.kind !== "image") {
        continue;
      }
      mediaByProduct[m.productId] = {
        mediaId: m.mediaId,
        alt: m.alt || detail?.alt || productTitleMap.get(m.productId) || null,
        url: publicMediaUrl(detail?.storageKey),
        kind: detail?.kind ?? "image",
        width: detail?.width,
        height: detail?.height,
        focalX: detail?.focalX,
        focalY: detail?.focalY,
        dominantColor: detail?.dominantColor,
        derivatives: detail?.derivatives,
      };
    }
  }

  // Second picture per product (images only), shown on hover.
  const secondByProduct = new Map<string, { mediaId: string; alt: string | null; url: string | undefined; width: number | null | undefined; height: number | null | undefined }>();
  const seenFirst = new Set<string>();
  for (const m of mediaRows) {
    const detail = detailsByMedia.get(m.mediaId);
    if (detail && detail.kind !== "image") continue;
    if (!seenFirst.has(m.productId)) {
      seenFirst.add(m.productId);
      continue;
    }
    if (!secondByProduct.has(m.productId)) {
      secondByProduct.set(m.productId, {
        mediaId: m.mediaId,
        alt: m.alt || detail?.alt || productTitleMap.get(m.productId) || null,
        url: publicMediaUrl(detail?.storageKey),
        width: detail?.width,
        height: detail?.height,
      });
    }
  }

  // First category name per product, for the card badge.
  const catRows = await tx
    .select({ productId: schema.productCategories.productId, name: schema.categories.name })
    .from(schema.productCategories)
    .innerJoin(
      schema.categories,
      and(eq(schema.categories.tenantId, schema.productCategories.tenantId), eq(schema.categories.id, schema.productCategories.categoryId)),
    )
    .where(inArray(schema.productCategories.productId, productIds))
    .orderBy(asc(schema.productCategories.position));
  const categoryByProduct = new Map<string, string>();
  for (const c of catRows) if (!categoryByProduct.has(c.productId)) categoryByProduct.set(c.productId, c.name);

  // Add-to-cart data: options, variants and whether each can be bought now (stock is on hand minus reserved, unless untracked or backorder is allowed).
  const optionRows = await tx
    .select({ productId: schema.productOptions.productId, name: schema.productOptions.name, values: schema.productOptions.values, position: schema.productOptions.position })
    .from(schema.productOptions)
    .where(inArray(schema.productOptions.productId, productIds))
    .orderBy(asc(schema.productOptions.position));
  const stockRows = await tx
    .select({ variantId: schema.inventoryLevels.variantId, available: sql<number>`coalesce(sum(${schema.inventoryLevels.onHand} - ${schema.inventoryLevels.reserved}), 0)::int` })
    .from(schema.inventoryLevels)
    .where(inArray(schema.inventoryLevels.variantId, variantRows.map((v) => v.id)))
    .groupBy(schema.inventoryLevels.variantId);
  const availableByVariant = new Map(stockRows.map((r) => [r.variantId, Number(r.available)]));
  const optionsByProduct = new Map<string, Array<{ name: string; values: string[] }>>();
  for (const o of optionRows) optionsByProduct.set(o.productId, [...(optionsByProduct.get(o.productId) ?? []), { name: o.name, values: o.values }]);
  const variantsByProduct = new Map<string, NonNullable<StorefrontQuickAdd["variants"]>>();
  for (const v of variantRows) {
    const canBuy = !v.trackInventory || v.allowBackorder || tradePrice(v)?.ignoreStock === true || (availableByVariant.get(v.id) ?? 0) > 0;
    const ov = v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
    const { price, compareAt } = regionalPrice(v);
    variantsByProduct.set(v.productId, [
      ...(variantsByProduct.get(v.productId) ?? []),
      { id: v.id, title: v.title, optionValues: ov, price, ...(compareAt !== undefined ? { compareAtPrice: compareAt } : {}), inStock: canBuy },
    ]);
  }
  const quickAddFor = (productId: string): StorefrontQuickAdd => {
    const vs = variantsByProduct.get(productId) ?? [];
    const inStock = vs.some((v) => v.inStock);
    const only = vs.length === 1 ? vs[0] : undefined;
    if (only) return { inStock, ...(only.inStock ? { singleVariantId: only.id } : {}) };
    return { inStock, options: optionsByProduct.get(productId) ?? [], variants: vs };
  };

  return products.map((p) => {
    const prices = pricesByProduct[p.id] ?? { priceMin: 0, priceMax: 0 };
    const primaryImg = mediaByProduct[p.id];
    const second = secondByProduct.get(p.id);
    const categoryName = categoryByProduct.get(p.id);

    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      shortDescription: p.shortDescription,
      priceMin: prices.priceMin,
      priceMax: prices.priceMax,
      compareAtPriceMin: prices.compareAtPriceMin,
      compareAtPriceMax: prices.compareAtPriceMax,
      isFeatured: p.isFeatured,
      priceOnRequest: Boolean(p.priceOnRequest),
      ratingAvg: p.ratingAvg,
      ratingCount: p.ratingCount,
      ...(second ? { secondaryImage: second } : {}),
      ...(categoryName ? { categoryName } : {}),
      quickAdd: quickAddFor(p.id),
      primaryImage: primaryImg
        ? {
            mediaId: primaryImg.mediaId,
            alt: primaryImg.alt,
            url: primaryImg.url,
            kind: primaryImg.kind,
            width: primaryImg.width,
            height: primaryImg.height,
            focalX: primaryImg.focalX,
            focalY: primaryImg.focalY,
            dominantColor: primaryImg.dominantColor,
            derivatives: primaryImg.derivatives,
          }
        : undefined,
    };
  });
}

function tenantIdOf(products: Array<typeof schema.products.$inferSelect>): string {
  return products[0]?.tenantId ?? "";
}
