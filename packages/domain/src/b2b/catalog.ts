import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { publicMediaUrl } from "../media/storage.ts";
import { dbOf, must, notFound, type Tx } from "./common.ts";
import type { Buyer } from "./companies.ts";
import { loadPriceBook, minOrderValueOf, schemeText } from "./pricing.ts";
import { sellableVariantWhere, VARIANT_COLUMNS } from "./price-lists.ts";

export interface OrderVariant {
  variantId: string;
  title: string;
  sku: string | null;
  price: number;
  minQty: number;
  step: number;
  breaks: Array<{ minQty: number; unitPrice: number }>;
  scheme: string | null;
}
export interface OrderProduct {
  productId: string;
  title: string;
  image: string | null;
  variants: OrderVariant[];
}

const PAGE_SIZE = 20;
const join = () => and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId));

/** Products a company may order, grouped, at its own prices: what the "create order" pop-up lists. */
async function orderCatalog(tx: Tx, tenantId: string, priceListId: string | null, input: { q?: string | undefined; page?: number | undefined }) {
  const page = Math.max(1, Math.floor(input.page ?? 1) || 1);
  const where = and(
    sellableVariantWhere(tenantId, input.q?.slice(0, 100)),
    priceListId ? sql`not exists (select 1 from price_list_items h where h.tenant_id = ${tenantId} and h.variant_id = ${schema.variants.id} and h.price_list_id = ${priceListId} and h.hidden)` : undefined,
  );
  const [count] = await tx.select({ n: sql<number>`count(distinct ${schema.products.id})::int` }).from(schema.variants).innerJoin(schema.products, join()).where(where);
  const minOrderValue = await minOrderValueOf(tx, tenantId, priceListId);
  const ids = (
    await tx.select({ id: schema.products.id }).from(schema.variants).innerJoin(schema.products, join()).where(where).groupBy(schema.products.id, schema.products.title).orderBy(asc(schema.products.title), asc(schema.products.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE)
  ).map((r) => r.id);
  if (ids.length === 0) return { products: [] as OrderProduct[], total: Number(count?.n ?? 0), page, pageSize: PAGE_SIZE, minOrderValue };

  const rows = await tx.select({ ...VARIANT_COLUMNS, productId: schema.products.id }).from(schema.variants).innerJoin(schema.products, join()).where(and(where, inArray(schema.products.id, ids))).orderBy(asc(schema.variants.title), asc(schema.variants.id));
  const book = await loadPriceBook(tx, tenantId, priceListId, rows.map((r) => r.variantId));
  const images = await tx
    .select({ productId: schema.productMedia.productId, key: schema.media.storageKey })
    .from(schema.productMedia)
    .innerJoin(schema.media, and(eq(schema.media.tenantId, schema.productMedia.tenantId), eq(schema.media.id, schema.productMedia.mediaId)))
    .where(and(eq(schema.productMedia.tenantId, tenantId), inArray(schema.productMedia.productId, ids), eq(schema.media.kind, "image")))
    .orderBy(asc(schema.productMedia.position), asc(schema.productMedia.id));

  const products = ids.flatMap((productId) => {
    const own = rows.filter((r) => r.productId === productId);
    const variants = own.flatMap((r): OrderVariant[] => {
      const price = book.price(r.variantId, Number(r.basePrice), 1);
      if (price.hidden || (r.priceOnRequest && !price.hasFixedPrice)) return [];
      return [{ variantId: r.variantId, title: r.variantTitle, sku: r.sku, price: price.unitPrice, minQty: price.minQty, step: price.step, breaks: price.breaks, scheme: schemeText(price.scheme) }];
    });
    if (variants.length === 0) return [];
    return [{ productId, title: must(own[0]).productTitle, image: publicMediaUrl(images.find((i) => i.productId === productId)?.key) ?? null, variants }];
  });
  return { products, total: Number(count?.n ?? 0), page, pageSize: PAGE_SIZE, minOrderValue };
}

export type OrderCatalog = Awaited<ReturnType<typeof orderCatalog>>;

export async function getCompanyOrderCatalog(rt: Runtime, ctx: TenantContext, input: { id: string; q?: string | undefined; page?: number | undefined }) {
  assertPermission(ctx, "orders.write");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [company] = await tx.select({ priceListId: schema.b2bCompanies.priceListId }).from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), eq(schema.b2bCompanies.id, input.id))).limit(1);
    if (!company) throw notFound("Company");
    return orderCatalog(tx, ctx.tenantId, company.priceListId, input);
  });
}

export async function getBuyerOrderCatalog(rt: Runtime, tenantId: string, buyer: Buyer, input: { q?: string | undefined; page?: number | undefined }) {
  return withTenant(dbOf(rt), tenantId, (tx) => orderCatalog(tx, tenantId, buyer.company.priceListId, input));
}
