import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import { createPresignedReturnPhotoUpload, finalizeReturnPhoto } from "../orders/return-photos.ts";
import type { Runtime } from "../runtime.ts";
import { getB2bBuyer, submitPurchaseOrder } from "./buyer.ts";
import type { Buyer } from "./companies.ts";
import { audit, bad, dbOf, notFound, type Tx } from "./common.ts";
import { assertB2bPlan } from "./entitlement.ts";
import { sellableVariantWhere, VARIANT_COLUMNS } from "./price-lists.ts";
import { loadPriceBook, schemeText } from "./pricing.ts";
import { orderRow } from "./views.ts";

/** Claim photos, typed or uploaded order lists, and staff ordering for a company (plan "Later"). */

async function claimOrderId(rt: Runtime, tenantId: string, buyer: Buyer, b2bOrderId: string): Promise<string> {
  const order = await withTenant(dbOf(rt), tenantId, (tx) => orderRow(tx, tenantId, b2bOrderId));
  if (order.companyId !== buyer.company.id || !order.orderId) throw notFound("Order");
  return order.orderId;
}

const uploadContext = (tenantId: string): TenantContext => ({ tenantId, storeStatus: "live", actor: { type: "system" }, roles: [], permissions: [], requestId: crypto.randomUUID() });

/** Photos of damaged goods go to the private bucket the return photos use. */
export async function startClaimPhoto(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; filename: string; mime: string; bytes: number }) {
  const orderId = await claimOrderId(rt, tenantId, buyer, input.id);
  return createPresignedReturnPhotoUpload(rt, uploadContext(tenantId), { orderId, filename: input.filename, mime: input.mime, bytes: input.bytes });
}

export async function finishClaimPhoto(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; mediaId: string; storageKey: string }) {
  const orderId = await claimOrderId(rt, tenantId, buyer, input.id);
  return finalizeReturnPhoto(rt, uploadContext(tenantId), { orderId, mediaId: input.mediaId, storageKey: input.storageKey });
}

/** Only photos uploaded for this very order may be attached to its claim. */
export async function ownClaimPhotos(tx: Tx, tenantId: string, orderId: string, photoIds: readonly string[]): Promise<string[]> {
  const ids = [...new Set(photoIds)];
  if (ids.length > 5) throw bad("Attach at most 5 photos");
  if (ids.length === 0) return [];
  const rows = await tx.select({ id: schema.media.id, storageKey: schema.media.storageKey }).from(schema.media).where(and(eq(schema.media.tenantId, tenantId), inArray(schema.media.id, ids)));
  if (rows.length !== ids.length || rows.some((r) => !r.storageKey.includes(`/returns/${orderId}/`))) throw bad("One of the photos is not from this order. Upload it again.");
  return ids;
}

export interface ListLine {
  sku: string;
  quantity: number;
}

/** "SKU, quantity" per line, as typed or exported from a spreadsheet. A header row is skipped. */
export function parseOrderList(text: string): { lines: ListLine[]; errors: string[] } {
  const lines: ListLine[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return;
    const [sku = "", qty = ""] = raw.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    const quantity = Number(qty);
    if (index === 0 && !Number.isFinite(quantity)) return;
    if (!sku || !Number.isInteger(quantity) || quantity < 1) errors.push(`Line ${index + 1}: write it as SKU, quantity`);
    else {
      const same = lines.find((l) => l.sku.toLowerCase() === sku.toLowerCase());
      if (same) same.quantity += quantity;
      else lines.push({ sku, quantity });
    }
  });
  if (lines.length > 200) return { lines: [], errors: ["A list can have at most 200 items"] };
  return { lines, errors };
}

async function resolveList(tx: Tx, tenantId: string, buyer: Buyer, text: string) {
  const { lines, errors } = parseOrderList(text);
  const skus = lines.map((l) => l.sku.toLowerCase());
  const rows = skus.length
    ? await tx
        .select(VARIANT_COLUMNS)
        .from(schema.variants)
        .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
        .where(and(sellableVariantWhere(tenantId, undefined), inArray(sql`lower(${schema.variants.sku})`, skus)))
    : [];
  const book = await loadPriceBook(tx, tenantId, buyer.company.priceListId, rows.map((r) => r.variantId));
  const items = lines.flatMap((line) => {
    const matches = rows.filter((r) => r.sku?.toLowerCase() === line.sku.toLowerCase());
    const row = matches[0];
    const price = row ? book.price(row.variantId, Number(row.basePrice), line.quantity) : null;
    if (!row || !price || price.hidden || (row.priceOnRequest && !price.hasFixedPrice)) {
      errors.push(`${line.sku}: no product you can order has this SKU`);
      return [];
    }
    if (matches.length > 1) {
      errors.push(`${line.sku}: more than one product has this SKU`);
      return [];
    }
    const single = book.price(row.variantId, Number(row.basePrice), 1);
    return [{ variantId: row.variantId, productTitle: row.productTitle, variantTitle: row.variantTitle, sku: row.sku, price: single.unitPrice, minQty: single.minQty, step: single.step, breaks: single.breaks, scheme: schemeText(single.scheme), quantity: line.quantity }];
  });
  return { items, errors };
}

/** What a buyer's list would add to their order; nothing is saved. */
export async function readOrderList(rt: Runtime, tenantId: string, buyer: Buyer, text: string) {
  return withTenant(dbOf(rt), tenantId, (tx) => resolveList(tx, tenantId, buyer, text.slice(0, 20_000)));
}

/** A salesperson sends a purchase order for a company, which then goes through the same steps as the buyer's own. */
export async function createOrderForCompany(rt: Runtime, ctx: TenantContext, input: { id: string; list: string; note?: string | undefined }) {
  assertPermission(ctx, "orders.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  const contacts = await withTenant(dbOf(rt), ctx.tenantId, (tx) =>
    tx.select({ customerId: schema.b2bContacts.customerId }).from(schema.b2bContacts).where(and(eq(schema.b2bContacts.tenantId, ctx.tenantId), eq(schema.b2bContacts.companyId, input.id))).orderBy(asc(schema.b2bContacts.createdAt)),
  );
  let buyer: Buyer | null = null;
  for (const c of contacts) {
    buyer = await getB2bBuyer(rt, ctx.tenantId, c.customerId);
    if (buyer) break;
  }
  if (!buyer) throw bad("Invite a buyer who has set a password, and keep the company active, before ordering for them");
  const { items, errors } = await readOrderList(rt, ctx.tenantId, buyer, input.list);
  if (errors.length > 0) throw bad(errors.slice(0, 5).join(". "));
  const created = await submitPurchaseOrder(rt, ctx.tenantId, buyer, { lines: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), note: input.note });
  await withTenant(dbOf(rt), ctx.tenantId, (tx) => audit(tx, ctx, "b2b.order_created_for_company", "b2b_order", created.id, { companyId: input.id, number: created.number }));
  return created;
}
