import { must } from "./common.ts";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { allocateSequenceNumber } from "../orders/sequences.ts";
import { isRazorpayCheckoutReady } from "../payments/razorpay-checkout.ts";
import { loadOrderInvoicePdfData } from "../orders/invoice-pdf.ts";
import { bad, dbOf, notFound, notifyStore, rupees, systemContext, type Tx } from "./common.ts";
import { claimDeadline } from "./claims.ts";
import { findBuyer, type B2bAddress, type Buyer } from "./companies.ts";
import { loadPayments } from "./money.ts";
import { assertInStock, placeB2bOrder } from "./place.ts";
import type { StorefrontCart } from "../storefront/cart.ts";
import { sellableVariantWhere, VARIANT_COLUMNS } from "./price-lists.ts";
import { assertCreditAllowed } from "./credit.ts";
import { freeUnits, loadPriceBook, quantityProblem, schemeText } from "./pricing.ts";
import { readB2bSettings } from "./settings.ts";
import { buildOrderView, isExpired, orderRow } from "./views.ts";

const productJoin = () => and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId));

export type CartInput = Array<{ variantId: string; quantity: number }>;

/** The signed-in customer as a trade buyer, or null. Every other buyer function takes this as proof. */
export async function getB2bBuyer(rt: Runtime, tenantId: string, customerId: string): Promise<Buyer | null> {
  return withTenant(dbOf(rt), tenantId, (tx) => findBuyer(tx, tenantId, customerId));
}

/** The buyer's own price list. Read per request for a signed-in buyer only, and never cached (plan section 3.5). */
export async function getB2bCatalog(rt: Runtime, tenantId: string, buyer: Buyer, input: { q?: string | undefined; page?: number | undefined } = {}) {
  const page = Math.max(1, Math.floor(input.page ?? 1) || 1);
  const pageSize = 50;
  return withTenant(dbOf(rt), tenantId, async (tx) => {
    const where = and(
      sellableVariantWhere(tenantId, input.q),
      // Lines the buyer's own list hides never show.
      buyer.company.priceListId
        ? sql`not exists (select 1 from price_list_items h where h.tenant_id = ${tenantId} and h.variant_id = ${schema.variants.id} and h.price_list_id = ${buyer.company.priceListId} and h.hidden)`
        : undefined,
    );
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.variants).innerJoin(schema.products, productJoin()).where(where);
    const rows = await tx.select(VARIANT_COLUMNS).from(schema.variants).innerJoin(schema.products, productJoin()).where(where).orderBy(asc(schema.products.title), asc(schema.variants.title), asc(schema.variants.id)).limit(pageSize).offset((page - 1) * pageSize);
    const book = await loadPriceBook(tx, tenantId, buyer.company.priceListId, rows.map((r) => r.variantId));
    const items = rows.flatMap((r) => {
      const price = book.price(r.variantId, Number(r.basePrice), 1);
      if (price.hidden || (r.priceOnRequest && !price.hasFixedPrice)) return [];
      return [{ variantId: r.variantId, productTitle: r.productTitle, variantTitle: r.variantTitle, sku: r.sku, price: price.unitPrice, minQty: price.minQty, step: price.step, breaks: price.breaks, scheme: schemeText(price.scheme) }];
    });
    return { items, total: Number(count?.n ?? 0), page, pageSize };
  });
}

/** What a company sees: each price and where it comes from, for staff to check before the buyer does. */
export async function previewCompanyPrices(rt: Runtime, ctx: TenantContext, input: { id: string; q?: string | undefined; quantity?: number | undefined }) {
  assertPermission(ctx, "customers.read");
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1) || 1);
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [company] = await tx.select().from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), eq(schema.b2bCompanies.id, input.id))).limit(1);
    if (!company) throw notFound("Company");
    const rows = await tx.select(VARIANT_COLUMNS).from(schema.variants).innerJoin(schema.products, productJoin()).where(sellableVariantWhere(ctx.tenantId, input.q?.slice(0, 100))).orderBy(asc(schema.products.title), asc(schema.variants.title), asc(schema.variants.id)).limit(20);
    const book = await loadPriceBook(tx, ctx.tenantId, company.priceListId, rows.map((r) => r.variantId));
    return rows.map((r) => {
      const price = book.price(r.variantId, Number(r.basePrice), quantity);
      return { variantId: r.variantId, productTitle: r.productTitle, variantTitle: r.variantTitle, sku: r.sku, basePrice: Number(r.basePrice), unitPrice: price.unitPrice, source: price.source, sourceList: price.sourceList, minQty: price.minQty, step: price.step, hidden: price.hidden || (r.priceOnRequest && !price.hasFixedPrice) };
    });
  });
}

/** Server-side prices for what the buyer picked. Anything they may not buy is refused. */
async function priceLines(tx: Tx, tenantId: string, buyer: Buyer, lines: CartInput) {
  if (lines.length === 0) throw bad("Add at least one item");
  if (lines.length > 200) throw bad("A purchase order can have at most 200 lines");
  const ids = lines.map((l) => l.variantId);
  if (new Set(ids).size !== ids.length) throw bad("The same item is listed twice");
  const rows = await tx.select(VARIANT_COLUMNS).from(schema.variants).innerJoin(schema.products, productJoin()).where(and(sellableVariantWhere(tenantId, undefined), inArray(schema.variants.id, ids)));
  const book = await loadPriceBook(tx, tenantId, buyer.company.priceListId, ids);
  const free: Array<(typeof rows)[number] & { quantity: number; unitPrice: number; priceReason: string | null }> = [];
  const paid = lines.map((l) => {
    const row = rows.find((r) => r.variantId === l.variantId);
    if (!row) throw bad("One of the items is no longer available");
    const price = book.price(l.variantId, Number(row.basePrice), l.quantity);
    if (price.hidden || (row.priceOnRequest && !price.hasFixedPrice)) throw bad(`${row.productTitle} is not available to you`);
    const problem = quantityProblem(l.quantity, price);
    if (problem) throw bad(`${row.productTitle}: ${problem}`);
    // Scheme goods travel as their own line at no charge, so the paid line's price and GST stay as they are.
    const extra = freeUnits(l.quantity, price.scheme);
    if (extra > 0) free.push({ ...row, quantity: extra, unitPrice: 0, priceReason: `Free: ${schemeText(price.scheme)}` });
    return { ...row, quantity: l.quantity, unitPrice: price.unitPrice, priceReason: null as string | null };
  });
  return [...paid, ...free];
}

/**
 * The retail cart as a trade buyer sees it: their unit prices (quantity breaks included), no retail discounts, and why a
 * line cannot be ordered. The cart itself keeps retail prices; a trade buyer never pays it through checkout.
 */
export async function priceCartForTrade(rt: Runtime, tenantId: string, buyer: Buyer, cart: StorefrontCart) {
  return withTenant(dbOf(rt), tenantId, async (tx) => {
    const ids = cart.items.map((i) => i.variantId);
    const rows = ids.length
      ? await tx.select(VARIANT_COLUMNS).from(schema.variants).innerJoin(schema.products, productJoin()).where(and(sellableVariantWhere(tenantId, undefined), inArray(schema.variants.id, ids)))
      : [];
    const book = await loadPriceBook(tx, tenantId, buyer.company.priceListId, ids);
    const digital = new Set(
      ids.length
        ? (await tx.select({ id: schema.variants.id }).from(schema.variants).innerJoin(schema.products, productJoin()).where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, ids), eq(schema.products.kind, "digital")))).map((r) => r.id)
        : [],
    );
    const digitalItemIds: string[] = [];
    const problems: Record<string, string> = {};
    const schemes: Record<string, string> = {};
    const own = cart.items.map((i) => ({ ...i, quantity: i.quantity - (i.autoFreeQty ?? 0) })).filter((i) => i.quantity > 0);
    const items = own.map((item) => {
      // Digital goods are bought at normal checkout at their retail price.
      if (digital.has(item.variantId)) {
        digitalItemIds.push(item.id);
        return item;
      }
      const row = rows.find((r) => r.variantId === item.variantId);
      const price = row ? book.price(item.variantId, Number(row.basePrice), item.quantity) : null;
      if (!row || !price || price.hidden || (row.priceOnRequest && !price.hasFixedPrice)) {
        problems[item.id] = "Not available on trade orders";
        return { ...item, unitPriceSnapshot: 0, lineTotal: 0, autoFreeQty: 0 };
      }
      const scheme = schemeText(price.scheme);
      if (scheme) schemes[item.id] = scheme;
      const problem = quantityProblem(item.quantity, price);
      if (problem) problems[item.id] = problem;
      return { ...item, autoFreeQty: 0, unitPriceSnapshot: price.unitPrice, lineTotal: price.unitPrice * item.quantity, variant: { ...item.variant, price: price.unitPrice } };
    });
    const priced: StorefrontCart = { ...cart, items, itemCount: items.reduce((a, i) => a + i.quantity, 0), subtotal: items.reduce((a, i) => a + i.lineTotal, 0), discount: null, discounts: [], availableOffers: [], discountNudge: null, discountRejections: [], discountNotice: null, purchaseOrder: items.length > digitalItemIds.length };
    return { cart: priced, problems, schemes, digitalItemIds };
  });
}

/** Totals a buyer sees before submitting: goods only; freight, charges and GST come with the sales order. */
export async function quoteB2bCart(rt: Runtime, tenantId: string, buyer: Buyer, lines: CartInput) {
  return withTenant(dbOf(rt), tenantId, async (tx) => {
    const priced = await priceLines(tx, tenantId, buyer, lines);
    return { lines: priced.map((l) => ({ variantId: l.variantId, unitPrice: l.unitPrice, quantity: l.quantity })), goodsTotal: priced.reduce((a, l) => a + l.unitPrice * l.quantity, 0) };
  });
}

export async function submitPurchaseOrder(
  rt: Runtime,
  tenantId: string,
  buyer: Buyer,
  input: { lines: CartInput; poNumber?: string | undefined; note?: string | undefined; shippingAddress?: B2bAddress | undefined },
) {
  const address = input.shippingAddress ?? (buyer.company.shippingAddress as B2bAddress | null);
  if (!address?.addressLine1 || !address.city || !address.state || !address.pincode) throw bad("Add a delivery address with city, state and PIN code");
  const created = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const priced = await priceLines(tx, tenantId, buyer, input.lines);
    const goods = priced.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
    const seq = await allocateSequenceNumber(tx, tenantId, "b2b_order", "", { defaultPrefix: "B2B-", defaultPadding: 4 });
    const [order] = await tx
      .insert(schema.b2bOrders)
      .values({
        tenantId,
        number: seq.formatted,
        companyId: buyer.company.id,
        customerId: buyer.customerId,
        buyerPoNumber: input.poNumber?.trim().slice(0, 60) || null,
        buyerNote: input.note?.trim().slice(0, 2000) || null,
        subtotal: goods,
        grandTotal: goods,
        shippingAddress: address,
        billingAddress: buyer.company.billingAddress ?? address,
      })
      .returning({ id: schema.b2bOrders.id, number: schema.b2bOrders.number });
    await tx.insert(schema.b2bOrderLines).values(
      priced.map((l, position) => ({
        tenantId, b2bOrderId: must(order).id, variantId: l.variantId, position, productTitle: l.productTitle, variantTitle: l.variantTitle, sku: l.sku,
        requestedQty: l.quantity, quantity: l.quantity, listUnitPrice: l.unitPrice, unitPrice: l.unitPrice, priceReason: l.priceReason,
      })),
    );
    return { ...must(order), goods };
  });
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_po", eventRef: `b2b_po_${created.id}`, title: `New purchase order ${created.number}`, body: `${buyer.company.name} sent a purchase order worth ${rupees(created.goods)} before charges and tax.`, b2bOrderId: created.id });
  return { id: created.id, number: created.number };
}

export async function listBuyerB2bOrders(rt: Runtime, tenantId: string, buyer: Buyer) {
  return withTenant(dbOf(rt), tenantId, async (tx) => {
    const rows = await tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.companyId, buyer.company.id))).orderBy(desc(schema.b2bOrders.createdAt)).limit(100);
    const out = [];
    for (const row of rows) {
      const v = await buildOrderView(tx, tenantId, row);
      out.push({ id: v.id, number: v.number, buyerPoNumber: v.buyerPoNumber, stage: v.stage, grandTotal: v.grandTotal, owed: v.money.owed, dueNow: v.money.dueNow, createdAt: v.createdAt });
    }
    return out;
  });
}

export async function getBuyerB2bOrder(rt: Runtime, tenantId: string, buyer: Buyer, id: string) {
  const db = dbOf(rt);
  const online = await isRazorpayCheckoutReady(db, tenantId);
  return withTenant(db, tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, id);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    const view = await buildOrderView(tx, tenantId, order);
    const settings = await readB2bSettings(tx, tenantId);
    const deadline = claimDeadline(view.delivery?.deliveredAt ?? null, settings.claimWindowDays);
    return {
      ...view,
      // Staff's reasons for price changes are for the store's own records.
      lines: view.lines.map(({ priceReason: _reason, ...l }) => l),
      // Until a sales order is sent there are no charges or tax to show.
      priced: order.version > 0,
      canPayOnline: order.allowOnline && online,
      bankDetails: order.allowBankTransfer ? settings.bankDetails : "",
      canClaim: order.status === "placed" && Boolean(deadline && deadline > new Date()) && !view.claims.some((c) => c.status === "open"),
      claimDeadline: deadline?.toISOString() ?? null,
    };
  });
}

export type BuyerB2bOrder = Awaited<ReturnType<typeof getBuyerB2bOrder>>;

/** A trade buyer's invoice or credit note, only for their own company's orders. */
export async function getBuyerB2bDocument(rt: Runtime, tenantId: string, buyer: Buyer, documentId: string) {
  const found = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const [row] = await tx
      .select({ companyId: schema.b2bOrders.companyId })
      .from(schema.invoices)
      .innerJoin(schema.b2bOrders, and(eq(schema.b2bOrders.tenantId, schema.invoices.tenantId), eq(schema.b2bOrders.orderId, schema.invoices.orderId)))
      .where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.invoices.id, documentId)))
      .limit(1);
    return row;
  });
  if (found?.companyId !== buyer.company.id) throw notFound("Document");
  const data = await loadOrderInvoicePdfData(rt, systemContext(tenantId), documentId);
  if (!data) throw notFound("Document");
  return data;
}

/** Accepting when nothing is due up front (credit terms or cash on delivery). */
export async function confirmSalesOrder(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; version: number }) {
  const number = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, input.id);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    if (order.status !== "so_sent" || order.version !== input.version) throw bad("The seller has changed this sales order. Reload and check it again.");
    const hasMoney = (await loadPayments(tx, tenantId, order.id)).some((p) => p.status === "submitted" || p.status === "verified");
    if (isExpired(order, hasMoney)) throw bad("This sales order has expired. Ask the seller to send it again.");
    if (order.advancePercent > 0) throw bad("Pay the advance to place this order");
    await assertInStock(tx, tenantId, order.id);
    await assertCreditAllowed(tx, tenantId, order, 0);
    return order.number;
  });
  await placeB2bOrder(rt, tenantId, input.id);
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_reply", eventRef: `b2b_accepted_${input.id}`, title: `${number} was accepted`, body: `${buyer.company.name} confirmed the sales order.`, b2bOrderId: input.id });
}

/** Asking for a change, or turning the sales order down. */
export async function replyToSalesOrder(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; reply: "change" | "decline"; note: string }) {
  const note = input.note.trim().slice(0, 2000);
  if (!note) throw bad(input.reply === "change" ? "Say what you would like changed" : "Say why you are declining");
  const number = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, input.id, true);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    if (order.status !== "so_sent" && !(input.reply === "decline" && order.status === "po_submitted")) throw bad("This order can no longer be changed");
    if ((await loadPayments(tx, tenantId, order.id)).some((p) => p.status === "submitted" || p.status === "verified")) throw bad("A payment has been made. Contact the seller to change this order.");
    await tx
      .update(schema.b2bOrders)
      .set({ status: input.reply === "change" ? "change_requested" : "cancelled", changeNote: note, updatedAt: new Date() })
      .where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, order.id)));
    return order.number;
  });
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_reply", eventRef: `b2b_reply_${input.id}_${Date.now()}`, title: input.reply === "change" ? `Change asked on ${number}` : `${number} was declined by the buyer`, body: note, b2bOrderId: input.id });
}
