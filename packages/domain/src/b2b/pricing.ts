import { and, eq, inArray } from "drizzle-orm";
import { schema } from "@bs/db";
import { readStoreConfig } from "../admin/store-config.ts";
import { resolveTaxClass } from "../admin/tax-settings.ts";
import type { Tx } from "./common.ts";

/**
 * What one price list charges for a variant (plan section 3.2): a quantity slab, else a fixed price, else the list's
 * margin off MRP, or its percentage on top of its parent list (or of the product price). MRP is the product's compare-at
 * price; a product without one is taken to sell at MRP. Minimum, step and hidden come from the nearest list
 * in the chain that says anything about the variant.
 */
export type PriceSource = "slab" | "fixed" | "adjusted" | "base";

export interface ResolvedPrice {
  unitPrice: number;
  source: PriceSource;
  sourceList: string | null;
  minQty: number;
  step: number;
  hidden: boolean;
  /** Fixed price set somewhere in the chain (lets price-on-request products be sold to trade buyers). */
  hasFixedPrice: boolean;
  breaks: Array<{ minQty: number; unitPrice: number }>;
  /** The quantity override: this list lets the buyer order any quantity, whatever the stock (migration 0153). */
  ignoreStock: boolean;
  /** Buy `every`, get `free` more at no charge. */
  scheme: { every: number; free: number } | null;
}

interface ListNode {
  id: string;
  name: string;
  basePriceListId: string | null;
  adjustmentBps: number;
  method: string;
}

export interface PriceBook {
  price(variantId: string, basePrice: number, quantity: number): ResolvedPrice;
}

const MAX_DEPTH = 4;

export const adjust = (price: number, bps: number) => Math.max(0, Math.round((price * (10_000 + bps)) / 10_000));

/** The list's minimum order value in paise, 0 when it has none. A list does not take its parent's minimum. */
export async function minOrderValueOf(tx: Tx, tenantId: string, priceListId: string | null): Promise<number> {
  if (!priceListId) return 0;
  const [row] = await tx.select({ min: schema.priceLists.minOrderValue }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, tenantId), eq(schema.priceLists.id, priceListId))).limit(1);
  return row?.min ?? 0;
}

/** Loads one list and its parents, with their rows for these variants. No list = product prices. */
export async function loadPriceBook(tx: Tx, tenantId: string, priceListId: string | null, variantIds: readonly string[]): Promise<PriceBook> {
  const chain: ListNode[] = [];
  let next = priceListId;
  while (next && chain.length < MAX_DEPTH) {
    const [row] = await tx
      .select({ id: schema.priceLists.id, name: schema.priceLists.name, basePriceListId: schema.priceLists.basePriceListId, adjustmentBps: schema.priceLists.adjustmentBps, method: schema.priceLists.method })
      .from(schema.priceLists)
      .where(and(eq(schema.priceLists.tenantId, tenantId), eq(schema.priceLists.id, next)))
      .limit(1);
    if (!row || chain.some((c) => c.id === row.id)) break;
    chain.push(row);
    next = row.basePriceListId;
  }

  const listIds = chain.map((c) => c.id);
  const wanted = [...new Set(variantIds)];
  const items = listIds.length && wanted.length
    ? await tx.select().from(schema.priceListItems).where(and(eq(schema.priceListItems.tenantId, tenantId), inArray(schema.priceListItems.priceListId, listIds), inArray(schema.priceListItems.variantId, wanted)))
    : [];
  const breaks = listIds.length && wanted.length
    ? await tx.select().from(schema.priceListBreaks).where(and(eq(schema.priceListBreaks.tenantId, tenantId), inArray(schema.priceListBreaks.priceListId, listIds), inArray(schema.priceListBreaks.variantId, wanted)))
    : [];
  const itemOf = new Map(items.map((i) => [`${i.priceListId}:${i.variantId}`, i]));
  const breaksOf = new Map<string, Array<{ minQty: number; unitPrice: number }>>();
  for (const b of breaks) {
    const key = `${b.priceListId}:${b.variantId}`;
    breaksOf.set(key, [...(breaksOf.get(key) ?? []), { minQty: b.minQty, unitPrice: b.unitPrice }].sort((a, z) => a.minQty - z.minQty));
  }

  const mrp = chain.some((c) => c.method === "margin_mrp") ? await loadMrp(tx, tenantId, wanted) : null;

  const resolve = (depth: number, variantId: string, basePrice: number, quantity: number): Pick<ResolvedPrice, "unitPrice" | "source" | "sourceList" | "breaks" | "hasFixedPrice"> => {
    const list = chain[depth];
    if (!list) return { unitPrice: basePrice, source: "base", sourceList: null, breaks: [], hasFixedPrice: false };
    const key = `${list.id}:${variantId}`;
    const slabs = breaksOf.get(key) ?? [];
    const fixed = itemOf.get(key)?.fixedPrice ?? null;
    const slab = [...slabs].reverse().find((s) => quantity >= s.minQty);
    if (slab) return { unitPrice: slab.unitPrice, source: "slab", sourceList: list.name, breaks: slabs, hasFixedPrice: true };
    if (fixed !== null) return { unitPrice: fixed, source: "fixed", sourceList: list.name, breaks: slabs, hasFixedPrice: true };
    if (list.method === "margin_mrp") {
      const own = mrp?.get(variantId);
      const gross = adjust(own?.mrp ?? basePrice, list.adjustmentBps);
      // Store prices either include GST or not; the margin is always worked from the GST-inclusive MRP.
      const unitPrice = own && !own.includesTax ? Math.round((gross * 10_000) / (10_000 + own.rateBps)) : gross;
      return { unitPrice, source: "adjusted", sourceList: list.name, breaks: slabs, hasFixedPrice: false };
    }
    const parent = resolve(depth + 1, variantId, basePrice, quantity);
    // The list's percentage applies below the first slab too; its own slabs are already final prices.
    const own = list.adjustmentBps === 0
      ? parent
      : {
          unitPrice: adjust(parent.unitPrice, list.adjustmentBps),
          source: "adjusted" as const,
          sourceList: list.name,
          breaks: parent.breaks.map((b) => ({ minQty: b.minQty, unitPrice: adjust(b.unitPrice, list.adjustmentBps) })),
          hasFixedPrice: parent.hasFixedPrice,
        };
    return slabs.length > 0 ? { ...own, breaks: slabs } : own;
  };

  return {
    price(variantId, basePrice, quantity) {
      const rows = chain.map((l) => itemOf.get(`${l.id}:${variantId}`)).filter((r) => r !== undefined);
      const offer = rows.find((r) => r.freeEvery !== null && r.freeQty !== null);
      return {
        ...resolve(0, variantId, basePrice, quantity),
        scheme: offer?.freeEvery && offer.freeQty ? { every: offer.freeEvery, free: offer.freeQty } : null,
        minQty: rows.find((r) => r.minQty !== null)?.minQty ?? 1,
        step: rows.find((r) => r.step !== null)?.step ?? 1,
        hidden: rows[0]?.hidden ?? false,
        // Only the company's own list, the same rule the approval step uses (unlimitedStockVariants).
        ignoreStock: (chain[0] && itemOf.get(`${chain[0].id}:${variantId}`)?.ignoreStock) ?? false,
      };
    },
  };
}

/** MRP, GST rate and the store's tax setting for each variant. */
async function loadMrp(tx: Tx, tenantId: string, variantIds: string[]) {
  const out = new Map<string, { mrp: number; rateBps: number; includesTax: boolean }>();
  if (variantIds.length === 0) return out;
  const includesTax = (await readStoreConfig(tx)).tax.pricesIncludeTax;
  const rows = await tx
    .select({ id: schema.variants.id, price: schema.variants.price, compareAt: schema.variants.compareAtPrice, taxClassId: schema.products.taxClassId })
    .from(schema.variants)
    .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
    .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, variantIds)));
  const rates = new Map<string | null, number>();
  for (const r of rows) {
    if (!rates.has(r.taxClassId)) rates.set(r.taxClassId, (await resolveTaxClass(tx, tenantId, r.taxClassId)).rateBps);
    out.set(r.id, { mrp: Number(r.compareAt ?? 0) || Number(r.price), rateBps: rates.get(r.taxClassId) ?? 0, includesTax });
  }
  return out;
}

export const freeUnits = (quantity: number, scheme: { every: number; free: number } | null) => (scheme ? Math.floor(quantity / scheme.every) * scheme.free : 0);
export const schemeText = (scheme: { every: number; free: number } | null) => (scheme ? `Buy ${scheme.every}, get ${scheme.free} free` : null);

/** The reason a quantity cannot be ordered, or null. Quantities step up from the minimum (minimum 10, step 5: 10, 15...). */
export function quantityProblem(quantity: number, rule: { minQty: number; step: number }): string | null {
  if (!Number.isInteger(quantity) || quantity < 1) return "Enter a whole quantity";
  if (quantity > 100_000) return "That quantity is too large";
  if (quantity < rule.minQty) return `The minimum is ${rule.minQty}`;
  if (rule.step > 1 && (quantity - rule.minQty) % rule.step !== 0) return `Order in steps of ${rule.step} from ${rule.minQty}`;
  return null;
}
