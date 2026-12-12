import { and, eq, inArray } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Tx } from "./common.ts";

/**
 * What one price list charges for a variant (plan section 3.2): a quantity slab, else a fixed price, else the list's
 * percentage on top of its parent list (or of the product price). Minimum, step and hidden come from the nearest list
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
}

interface ListNode {
  id: string;
  name: string;
  basePriceListId: string | null;
  adjustmentBps: number;
}

export interface PriceBook {
  price(variantId: string, basePrice: number, quantity: number): ResolvedPrice;
}

const MAX_DEPTH = 4;

export const adjust = (price: number, bps: number) => Math.max(0, Math.round((price * (10_000 + bps)) / 10_000));

/** Loads one list and its parents, with their rows for these variants. No list = product prices. */
export async function loadPriceBook(tx: Tx, tenantId: string, priceListId: string | null, variantIds: readonly string[]): Promise<PriceBook> {
  const chain: ListNode[] = [];
  let next = priceListId;
  while (next && chain.length < MAX_DEPTH) {
    const [row] = await tx
      .select({ id: schema.priceLists.id, name: schema.priceLists.name, basePriceListId: schema.priceLists.basePriceListId, adjustmentBps: schema.priceLists.adjustmentBps })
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

  const resolve = (depth: number, variantId: string, basePrice: number, quantity: number): Pick<ResolvedPrice, "unitPrice" | "source" | "sourceList" | "breaks" | "hasFixedPrice"> => {
    const list = chain[depth];
    if (!list) return { unitPrice: basePrice, source: "base", sourceList: null, breaks: [], hasFixedPrice: false };
    const key = `${list.id}:${variantId}`;
    const slabs = breaksOf.get(key) ?? [];
    const fixed = itemOf.get(key)?.fixedPrice ?? null;
    const slab = [...slabs].reverse().find((s) => quantity >= s.minQty);
    if (slab) return { unitPrice: slab.unitPrice, source: "slab", sourceList: list.name, breaks: slabs, hasFixedPrice: true };
    if (fixed !== null) return { unitPrice: fixed, source: "fixed", sourceList: list.name, breaks: slabs, hasFixedPrice: true };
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
      return {
        ...resolve(0, variantId, basePrice, quantity),
        minQty: rows.find((r) => r.minQty !== null)?.minQty ?? 1,
        step: rows.find((r) => r.step !== null)?.step ?? 1,
        hidden: rows[0]?.hidden ?? false,
      };
    },
  };
}

/** The reason a quantity cannot be ordered, or null. Quantities step up from the minimum (minimum 10, step 5: 10, 15...). */
export function quantityProblem(quantity: number, rule: { minQty: number; step: number }): string | null {
  if (!Number.isInteger(quantity) || quantity < 1) return "Enter a whole quantity";
  if (quantity > 100_000) return "That quantity is too large";
  if (quantity < rule.minQty) return `The minimum is ${rule.minQty}`;
  if (rule.step > 1 && (quantity - rule.minQty) % rule.step !== 0) return `Order in steps of ${rule.step} from ${rule.minQty}`;
  return null;
}
