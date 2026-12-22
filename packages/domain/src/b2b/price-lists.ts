import { must } from "./common.ts";
import { assertB2bPlan } from "./entitlement.ts";
import { and, asc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { escapeLikePattern } from "../media-services.ts";
import { audit, bad, dbOf, notFound, type Tx } from "./common.ts";
import { loadPriceBook } from "./pricing.ts";
import { assignId, ensureIds } from "./ids.ts";

/** The starting lists a store gets the first time it opens B2B (plan section 2.1). */
const STARTING_LISTS = ["Distributor", "Retailer", "Reseller"];

export interface PriceListView {
  id: string;
  code: string;
  name: string;
  basePriceListId: string | null;
  adjustmentBps: number;
  method: "percent" | "margin_mrp";
  /** Paise; null when the list has no minimum order value. */
  minOrderValue: number | null;
  companies: number;
  overrides: number;
}

async function views(tx: Tx, tenantId: string): Promise<PriceListView[]> {
  await ensureIds(tx, tenantId, "priceList");
  const rows = await tx.select().from(schema.priceLists).where(eq(schema.priceLists.tenantId, tenantId)).orderBy(asc(schema.priceLists.createdAt), asc(schema.priceLists.name));
  const companies = await tx.select({ id: schema.b2bCompanies.priceListId, n: sql<number>`count(*)::int` }).from(schema.b2bCompanies).where(eq(schema.b2bCompanies.tenantId, tenantId)).groupBy(schema.b2bCompanies.priceListId);
  const items = (
    await tx.execute<{ id: string; n: number }>(sql`
      select price_list_id as id, count(distinct variant_id)::int as n from (
        select price_list_id, variant_id from price_list_items where tenant_id = ${tenantId}
        union all select price_list_id, variant_id from price_list_breaks where tenant_id = ${tenantId}
      ) rules group by price_list_id`)
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    code: r.code ?? "",
    name: r.name,
    basePriceListId: r.basePriceListId,
    adjustmentBps: r.adjustmentBps,
    method: r.method as "percent" | "margin_mrp",
    minOrderValue: r.minOrderValue,
    companies: Number(companies.find((c) => c.id === r.id)?.n ?? 0),
    overrides: Number(items.find((c) => c.id === r.id)?.n ?? 0),
  }));
}

export async function listPriceLists(rt: Runtime, ctx: TenantContext): Promise<PriceListView[]> {
  assertPermission(ctx, "products.read");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const current = await views(tx, ctx.tenantId);
    if (current.length > 0) return current;
    await tx.insert(schema.priceLists).values(STARTING_LISTS.map((name) => ({ tenantId: ctx.tenantId, name }))).onConflictDoNothing();
    return views(tx, ctx.tenantId);
  });
}

export interface SavePriceListInput {
  id?: string | undefined;
  name: string;
  basePriceListId: string | null;
  adjustmentBps: number;
  method?: "percent" | "margin_mrp" | undefined;
  /** Left out: unchanged. Null or 0: no minimum. */
  minOrderValue?: number | null | undefined;
}

export async function savePriceList(rt: Runtime, ctx: TenantContext, input: SavePriceListInput): Promise<{ id: string }> {
  assertPermission(ctx, "products.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  const name = input.name.trim();
  if (!name) throw bad("Give the price list a name");
  if (!Number.isInteger(input.adjustmentBps) || input.adjustmentBps < -10_000 || input.adjustmentBps > 100_000) throw bad("The percentage is out of range");

  const min = input.minOrderValue;
  if (min != null && (!Number.isInteger(min) || min < 0 || min > 1_000_000_000)) throw bad("The minimum order value is out of range");

  const saved = await withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const lists = await tx.select().from(schema.priceLists).where(eq(schema.priceLists.tenantId, ctx.tenantId));
    if (lists.some((l) => l.id !== input.id && l.name.toLowerCase() === name.toLowerCase())) throw bad("A price list with this name already exists");
    // Walk the parents: a list may never end up built on itself.
    let parent = input.basePriceListId;
    for (let depth = 0; parent; depth++) {
      if (parent === input.id || depth >= 3) throw bad("Price lists can be chained up to three deep and never in a loop");
      const row = lists.find((l) => l.id === parent);
      if (!row) throw notFound("Base price list");
      parent = row.basePriceListId;
    }
    const method = input.method ?? "percent";
    if (method === "margin_mrp" && (input.adjustmentBps > 0 || input.adjustmentBps <= -10_000)) throw bad("The margin must be from 0 to under 100 percent");
    // A margin list works from MRP, so it is not built on another list.
    const values = { name, basePriceListId: method === "margin_mrp" ? null : input.basePriceListId, adjustmentBps: input.adjustmentBps, method, ...(min === undefined ? {} : { minOrderValue: min || null }), updatedAt: new Date() };
    let id = input.id;
    if (id) {
      const [updated] = await tx.update(schema.priceLists).set(values).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, id))).returning({ id: schema.priceLists.id });
      if (!updated) throw notFound("Price list");
    } else {
      const [created] = await tx.insert(schema.priceLists).values({ tenantId: ctx.tenantId, ...values }).returning({ id: schema.priceLists.id });
      id = must(created).id;
      await assignId(tx, ctx.tenantId, "priceList", id);
    }
    await audit(tx, ctx, input.id ? "b2b.price_list_updated" : "b2b.price_list_created", "price_list", id, values);
    return { id };
  });
  await invalidateCache(rt, ctx, { type: "markets_changed" });
  return saved;
}

export async function deletePriceList(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [company] = await tx.select({ id: schema.b2bCompanies.id }).from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), eq(schema.b2bCompanies.priceListId, input.id))).limit(1);
    if (company) throw bad("Companies still use this price list. Move them first.");
    const [child] = await tx.select({ id: schema.priceLists.id }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.basePriceListId, input.id), ne(schema.priceLists.id, input.id))).limit(1);
    if (child) throw bad("Another price list is built on this one. Change it first.");
    const [gone] = await tx.delete(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, input.id))).returning({ name: schema.priceLists.name });
    if (!gone) throw notFound("Price list");
    await audit(tx, ctx, "b2b.price_list_deleted", "price_list", input.id, { name: gone.name });
    return { ok: true as const };
  });
}

/** Variants a trade buyer could be sold: live, physical products. */
export function sellableVariantWhere(tenantId: string, q: string | undefined) {
  const like = q?.trim() ? `%${escapeLikePattern(q.trim())}%` : null;
  return and(
    eq(schema.variants.tenantId, tenantId),
    inArray(schema.products.status, ["active", "published", "unlisted"]),
    isNull(schema.products.deletedAt),
    ne(schema.products.kind, "digital"),
    like ? or(ilike(schema.products.title, like), ilike(schema.variants.title, like), ilike(schema.variants.sku, like)) : undefined,
  );
}

export const VARIANT_COLUMNS = {
  variantId: schema.variants.id,
  productTitle: schema.products.title,
  variantTitle: schema.variants.title,
  sku: schema.variants.sku,
  basePrice: schema.variants.price,
  priceOnRequest: schema.products.priceOnRequest,
};

export interface PriceListItemView {
  productId: string;
  freeEvery: number | null;
  freeQty: number | null;
  variantId: string;
  productTitle: string;
  variantTitle: string;
  sku: string | null;
  basePrice: number;
  price: number;
  fixedPrice: number | null;
  minQty: number | null;
  step: number | null;
  hidden: boolean;
  /** Quantity override: any quantity can be ordered, whatever the stock. */
  ignoreStock: boolean;
  breaks: Array<{ minQty: number; unitPrice: number }>;
}

export async function listPriceListItems(rt: Runtime, ctx: TenantContext, input: { id: string; q?: string | undefined; page?: number | undefined; pageSize?: number | undefined }) {
  assertPermission(ctx, "products.read");
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(500, Math.max(1, input.pageSize ?? 50));
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [list] = await tx.select().from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, input.id))).limit(1);
    if (!list) throw notFound("Price list");
    const where = sellableVariantWhere(ctx.tenantId, input.q);
    const join = and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId));
    // Paged by product, so a product's variants are never split across two pages.
    const [count] = await tx.select({ n: sql<number>`count(distinct ${schema.products.id})::int` }).from(schema.variants).innerJoin(schema.products, join).where(where);
    const productIds = (await tx.select({ id: schema.products.id }).from(schema.variants).innerJoin(schema.products, join).where(where).groupBy(schema.products.id, schema.products.title).orderBy(asc(schema.products.title), asc(schema.products.id)).limit(pageSize).offset((page - 1) * pageSize)).map((r) => r.id);
    const rows = productIds.length
      ? await tx.select({ ...VARIANT_COLUMNS, productId: schema.products.id }).from(schema.variants).innerJoin(schema.products, join).where(and(where, inArray(schema.products.id, productIds))).orderBy(asc(schema.products.title), asc(schema.products.id), asc(schema.variants.title), asc(schema.variants.id))
      : [];
    const ids = rows.map((r) => r.variantId);
    const book = await loadPriceBook(tx, ctx.tenantId, input.id, ids);
    const own = ids.length ? await tx.select().from(schema.priceListItems).where(and(eq(schema.priceListItems.tenantId, ctx.tenantId), eq(schema.priceListItems.priceListId, input.id), inArray(schema.priceListItems.variantId, ids))) : [];
    const ownBreaks = ids.length ? await tx.select().from(schema.priceListBreaks).where(and(eq(schema.priceListBreaks.tenantId, ctx.tenantId), eq(schema.priceListBreaks.priceListId, input.id), inArray(schema.priceListBreaks.variantId, ids))).orderBy(asc(schema.priceListBreaks.minQty)) : [];
    const items: PriceListItemView[] = rows.map((r) => {
      const item = own.find((i) => i.variantId === r.variantId);
      const base = Number(r.basePrice);
      return {
        variantId: r.variantId,
        productId: r.productId,
        productTitle: r.productTitle,
        variantTitle: r.variantTitle,
        sku: r.sku,
        basePrice: base,
        price: book.price(r.variantId, base, 1).unitPrice,
        fixedPrice: item?.fixedPrice ?? null,
        minQty: item?.minQty ?? null,
        step: item?.step ?? null,
        freeEvery: item?.freeEvery ?? null,
        freeQty: item?.freeQty ?? null,
        hidden: item?.hidden ?? false,
        ignoreStock: item?.ignoreStock ?? false,
        breaks: ownBreaks.filter((b) => b.variantId === r.variantId).map((b) => ({ minQty: b.minQty, unitPrice: b.unitPrice })),
      };
    });
    return { list: { id: list.id, name: list.name, basePriceListId: list.basePriceListId, adjustmentBps: list.adjustmentBps, method: list.method as "percent" | "margin_mrp", minOrderValue: list.minOrderValue }, items, total: Number(count?.n ?? 0), page, pageSize };
  });
}

export interface PriceListItemInput {
  variantId: string;
  fixedPrice: number | null;
  minQty: number | null;
  step: number | null;
  hidden: boolean;
  /** Left out = keep what the row has. */
  ignoreStock?: boolean | undefined;
  breaks: Array<{ minQty: number; unitPrice: number }>;
  /** Left out = keep the scheme the row already has. */
  freeEvery?: number | null | undefined;
  freeQty?: number | null | undefined;
}

function itemProblem(i: PriceListItemInput): string | null {
  const whole = (n: number, min: number) => Number.isInteger(n) && n >= min;
  if (i.fixedPrice !== null && !whole(i.fixedPrice, 0)) return "The price must be zero or more";
  if (i.minQty !== null && !whole(i.minQty, 1)) return "The minimum quantity must be 1 or more";
  if (i.step !== null && !whole(i.step, 1)) return "The step must be 1 or more";
  if (i.breaks.length > 10) return "At most 10 quantity slabs";
  if (i.breaks.some((b) => !whole(b.minQty, 2) || !whole(b.unitPrice, 0))) return "A slab needs a quantity of 2 or more and a price";
  if (new Set(i.breaks.map((b) => b.minQty)).size !== i.breaks.length) return "Two slabs start at the same quantity";
  const every = i.freeEvery ?? null;
  const free = i.freeQty ?? null;
  if ((every === null) !== (free === null) || (every !== null && (!whole(every, 1) || !whole(free ?? 0, 1)))) return "A scheme needs how many to buy and how many are free";
  return null;
}

async function writeItem(tx: Tx, tenantId: string, priceListId: string, i: PriceListItemInput) {
  const where = and(eq(schema.priceListBreaks.tenantId, tenantId), eq(schema.priceListBreaks.priceListId, priceListId), eq(schema.priceListBreaks.variantId, i.variantId));
  await tx.delete(schema.priceListBreaks).where(where);
  if (i.breaks.length) await tx.insert(schema.priceListBreaks).values(i.breaks.map((b) => ({ tenantId, priceListId, variantId: i.variantId, minQty: b.minQty, unitPrice: b.unitPrice })));
  const [before] = await tx.select({ freeEvery: schema.priceListItems.freeEvery, freeQty: schema.priceListItems.freeQty, ignoreStock: schema.priceListItems.ignoreStock }).from(schema.priceListItems).where(and(eq(schema.priceListItems.tenantId, tenantId), eq(schema.priceListItems.priceListId, priceListId), eq(schema.priceListItems.variantId, i.variantId))).limit(1);
  const freeEvery = i.freeEvery === undefined ? (before?.freeEvery ?? null) : i.freeEvery;
  const freeQty = i.freeQty === undefined ? (before?.freeQty ?? null) : i.freeQty;
  // A row that changes nothing is removed, so "overrides" counts only real ones.
  const ignoreStock = i.ignoreStock === undefined ? (before?.ignoreStock ?? false) : i.ignoreStock;
  if (i.fixedPrice === null && i.minQty === null && i.step === null && !i.hidden && !ignoreStock && freeEvery === null) {
    await tx.delete(schema.priceListItems).where(and(eq(schema.priceListItems.tenantId, tenantId), eq(schema.priceListItems.priceListId, priceListId), eq(schema.priceListItems.variantId, i.variantId)));
    return;
  }
  const values = { fixedPrice: i.fixedPrice, minQty: i.minQty, step: i.step, hidden: i.hidden, ignoreStock, freeEvery, freeQty, updatedAt: new Date() };
  await tx.insert(schema.priceListItems).values({ tenantId, priceListId, variantId: i.variantId, ...values })
    .onConflictDoUpdate({ target: [schema.priceListItems.tenantId, schema.priceListItems.priceListId, schema.priceListItems.variantId], set: values });
}

export async function savePriceListItems(rt: Runtime, ctx: TenantContext, input: { id: string; items: PriceListItemInput[] }): Promise<{ saved: number }> {
  assertPermission(ctx, "products.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  if (input.items.length > 2000) throw bad("Save at most 2,000 rows at a time");
  for (const i of input.items) {
    const problem = itemProblem(i);
    if (problem) throw bad(problem);
  }
  const result = await withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [list] = await tx.select({ id: schema.priceLists.id }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, input.id))).limit(1);
    if (!list) throw notFound("Price list");
    const ids = [...new Set(input.items.map((i) => i.variantId))];
    const known = ids.length ? await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), inArray(schema.variants.id, ids))) : [];
    if (known.length !== ids.length) throw bad("One of the products no longer exists");
    for (const i of input.items) await writeItem(tx, ctx.tenantId, input.id, i);
    await audit(tx, ctx, "b2b.price_list_items_saved", "price_list", input.id, { rows: input.items.length });
    return { saved: input.items.length };
  });
  await invalidateCache(rt, ctx, { type: "markets_changed" });
  return result;
}

export interface PriceImportRow {
  sku: string;
  /** Left out = the file has no such column, so the list keeps what it has. */
  fixedPrice?: number | null | undefined;
  minQty?: number | null | undefined;
  step?: number | null | undefined;
  hidden?: boolean | undefined;
  ignoreStock?: boolean | undefined;
  breaks?: Array<{ minQty: number; unitPrice: number }> | undefined;
  /** A cell the reader of the file could not understand. */
  problem?: string | undefined;
}

/** Matches rows by SKU. With `apply: false` nothing is written: the merchant sees what would happen first. */
export async function importPriceList(rt: Runtime, ctx: TenantContext, input: { id: string; rows: PriceImportRow[]; apply: boolean }) {
  assertPermission(ctx, "products.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  if (input.rows.length > 5000) throw bad("Import at most 5,000 rows at a time");
  const result = await withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [list] = await tx.select({ id: schema.priceLists.id }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, input.id))).limit(1);
    if (!list) throw notFound("Price list");
    const skus = [...new Set(input.rows.map((r) => r.sku.trim().toLowerCase()).filter(Boolean))];
    const found = skus.length
      ? await tx.select({ id: schema.variants.id, sku: schema.variants.sku }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), inArray(sql`lower(${schema.variants.sku})`, skus)))
      : [];
    const where = (table: typeof schema.priceListItems | typeof schema.priceListBreaks) => and(eq(table.tenantId, ctx.tenantId), eq(table.priceListId, input.id));
    const current = await tx.select().from(schema.priceListItems).where(where(schema.priceListItems));
    const currentBreaks = await tx.select().from(schema.priceListBreaks).where(where(schema.priceListBreaks)).orderBy(schema.priceListBreaks.minQty);
    const errors: Array<{ row: number; sku: string; message: string }> = [];
    const warnings: Array<{ row: number; sku: string; message: string }> = [];
    const ready: PriceListItemInput[] = [];
    const seen = new Set<string>();
    input.rows.forEach((r, index) => {
      const key = r.sku.trim().toLowerCase();
      const fail = (message: string) => errors.push({ row: index + 2, sku: r.sku, message });
      if (!key) return fail("SKU is missing");
      if (seen.has(key)) return fail("This SKU appears twice in the file");
      seen.add(key);
      const matches = found.filter((v) => v.sku?.toLowerCase() === key);
      if (matches.length === 0) return fail("No product has this SKU");
      if (matches.length > 1) return fail("More than one product has this SKU");
      if (r.problem) return fail(r.problem);
      const variantId = must(matches[0]).id;
      const old = current.find((c) => c.variantId === variantId);
      const oldBreaks = currentBreaks.filter((b) => b.variantId === variantId).map((b) => ({ minQty: b.minQty, unitPrice: b.unitPrice }));
      const keep = <T>(next: T | undefined, before: T) => (next === undefined ? before : next);
      const item = {
        variantId,
        fixedPrice: keep(r.fixedPrice, old?.fixedPrice ?? null),
        minQty: keep(r.minQty, old?.minQty ?? null),
        step: keep(r.step, old?.step ?? null),
        hidden: keep(r.hidden, old?.hidden ?? false),
        ignoreStock: keep(r.ignoreStock, old?.ignoreStock ?? false),
        breaks: keep(r.breaks, oldBreaks),
      };
      const problem = itemProblem(item);
      if (problem) return fail(problem);
      const removed = [
        old?.fixedPrice != null && item.fixedPrice === null ? "the fixed price" : null,
        old?.minQty != null && item.minQty === null ? "the minimum quantity" : null,
        old?.step != null && item.step === null ? "the step" : null,
        old?.hidden && !item.hidden ? "the hidden setting" : null,
        old?.ignoreStock && !item.ignoreStock ? "the quantity override" : null,
        oldBreaks.length > item.breaks.length ? (item.breaks.length ? "some slabs" : "the slabs") : null,
      ].filter(Boolean);
      if (removed.length) warnings.push({ row: index + 2, sku: r.sku, message: `removes ${removed.join(", ")}` });
      ready.push(item);
    });
    if (input.apply && errors.length === 0) {
      for (const i of ready) await writeItem(tx, ctx.tenantId, input.id, i);
      await audit(tx, ctx, "b2b.price_list_imported", "price_list", input.id, { rows: ready.length });
    }
    return { ready: ready.length, errors: errors.slice(0, 100), warnings: warnings.slice(0, 100), applied: input.apply && errors.length === 0 };
  });
  if (result.applied) await invalidateCache(rt, ctx, { type: "markets_changed" });
  return result;
}
