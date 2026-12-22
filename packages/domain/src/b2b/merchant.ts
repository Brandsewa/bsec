import { must } from "./common.ts";
import { assertB2bPlan } from "./entitlement.ts";
import { minOrderValueOf } from "./pricing.ts";
import { getReturnPhotoUrls } from "../orders/return-photos.ts";
import { and, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { estimateAdminDraftOrder } from "../admin/orders.ts";
import { escapeLikePattern } from "../media-services.ts";
import { archiveProblem, cancelProblem } from "./manage.ts";
import { addMessage, keepThread } from "./messages.ts";
import { audit, bad, BALANCE_DUE, dbOf, emailBuyer, notFound, rupees, type BalanceDue, type Tx } from "./common.ts";
import { loadPayments } from "./money.ts";
import { placeB2bOrder } from "./place.ts";
import { readB2bSettings } from "./settings.ts";
import { buildOrderView, orderLines, orderRow, termsText } from "./views.ts";

export type B2bOrderTab = "all" | "new" | "sent" | "open" | "attention" | "archived";

export async function listB2bOrders(rt: Runtime, ctx: TenantContext, input: { tab?: B2bOrderTab | undefined; q?: string | undefined; page?: number | undefined; companyId?: string | undefined; from?: string | undefined; to?: string | undefined } = {}) {
  assertPermission(ctx, "orders.read");
  const page = Math.max(1, input.page ?? 1);
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const o = schema.b2bOrders;
    const like = input.q?.trim() ? `%${escapeLikePattern(input.q.trim())}%` : null;
    // "Attention": something is waiting on the merchant.
    const attention = sql`(${o.status} in ('po_submitted', 'change_requested')
      or exists (select 1 from b2b_payments p where p.tenant_id = ${o.tenantId} and p.b2b_order_id = ${o.id} and p.status = 'submitted')
      or exists (select 1 from b2b_claims c where c.tenant_id = ${o.tenantId} and c.b2b_order_id = ${o.id} and c.status = 'open'))`;
    const tab =
      input.tab === "new" ? eq(o.status, "po_submitted")
      : input.tab === "sent" ? inArray(o.status, ["so_sent", "change_requested"])
      : input.tab === "open" ? eq(o.status, "placed")
      : input.tab === "attention" ? attention
      : undefined;
    const where = and(
      eq(o.tenantId, ctx.tenantId),
      ne(o.status, "draft"),
      input.tab === "archived" ? isNotNull(o.archivedAt) : isNull(o.archivedAt),
      input.from ? gte(o.createdAt, new Date(input.from)) : undefined,
      input.to ? lt(o.createdAt, new Date(input.to)) : undefined,
      tab, input.companyId ? eq(o.companyId, input.companyId) : undefined, like ? or(ilike(o.number, like), ilike(schema.b2bCompanies.name, like), ilike(o.buyerPoNumber, like)) : undefined);
    const join = and(eq(schema.b2bCompanies.tenantId, o.tenantId), eq(schema.b2bCompanies.id, o.companyId));
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(o).innerJoin(schema.b2bCompanies, join).where(where);
    const rows = await tx.select({ order: o, companyName: schema.b2bCompanies.name }).from(o).innerJoin(schema.b2bCompanies, join).where(where).orderBy(desc(o.createdAt), desc(o.id)).limit(25).offset((page - 1) * 25);
    const items = [];
    for (const r of rows) {
      const v = await buildOrderView(tx, ctx.tenantId, r.order);
      items.push({
        id: v.id,
        number: v.number,
        companyName: r.companyName,
        buyerPoNumber: v.buyerPoNumber,
        stage: v.stage,
        grandTotal: v.grandTotal,
        owed: v.money.owed,
        toVerify: v.money.submitted,
        openClaim: v.money.openClaim,
        overdue: v.overdue,
        createdAt: v.createdAt,
        archived: r.order.archivedAt !== null,
        canCancel: !cancelProblem({ stage: v.stage, money: v.money, status: r.order.status, dispatched: v.stage === "dispatched" }),
        canArchive: !archiveProblem({ stage: v.stage, money: v.money, archived: r.order.archivedAt !== null }),
      });
    }
    return { items, total: Number(count?.n ?? 0), page };
  });
}

async function merchantView(tx: Tx, tenantId: string, id: string) {
  const order = await orderRow(tx, tenantId, id);
  if (order.status === "draft") throw notFound("Order");
  const view = await buildOrderView(tx, tenantId, order);
  const [company] = await tx.select().from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, order.companyId))).limit(1);
  const [buyer] = order.customerId ? await tx.select({ name: schema.customers.name, email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.id, order.customerId))).limit(1) : [];
  const ids = view.lines.map((l) => l.variantId).filter((v): v is string => v !== null);
  const levels = ids.length
    ? await tx.select({ variantId: schema.inventoryLevels.variantId, free: sql<number>`sum(${schema.inventoryLevels.available})::int` }).from(schema.inventoryLevels).where(and(eq(schema.inventoryLevels.tenantId, tenantId), inArray(schema.inventoryLevels.variantId, ids))).groupBy(schema.inventoryLevels.variantId)
    : [];
  const tracked = ids.length ? await tx.select({ id: schema.variants.id, track: schema.variants.trackInventory }).from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, ids))) : [];
  const stock = new Map(ids.map((v) => [v, tracked.find((t) => t.id === v)?.track ? Number(levels.find((l) => l.variantId === v)?.free ?? 0) : null]));
  const settings = await readB2bSettings(tx, tenantId);
  return {
    ...view,
    archived: order.archivedAt !== null,
    lines: view.lines.map((l) => ({ ...l, stock: l.variantId ? (stock.get(l.variantId) ?? null) : 0 })),
    company: { id: must(company).id, name: must(company).name, gstin: must(company).gstin, termId: must(company).termId },
    buyer: buyer ? { name: buyer.name, email: String(buyer.email) } : null,
    defaults: {
      paymentTerms: settings.paymentTerms,
      termId: must(company).termId ?? settings.defaultTermId,
      allowOnline: settings.allowOnline,
      allowBankTransfer: settings.allowBankTransfer,
      validityDays: settings.validityDays,
    },
  };
}

export async function getB2bOrder(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "orders.read");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const view = await merchantView(tx, ctx.tenantId, input.id);
    // Short-lived links to the private photos, for staff only.
    const claims = await Promise.all(view.claims.map(async (c) => ({ ...c, photos: await getReturnPhotoUrls(tx as unknown as Db, ctx.tenantId, c.photoIds) })));
    return { ...view, claims };
  });
}

export interface SalesOrderInput {
  id: string;
  lines: Array<{ id: string; quantity: number; unitPrice: number; priceReason?: string | null | undefined }>;
  shippingAmount: number;
  packagingAmount: number;
  otherAmount: number;
  otherLabel?: string | null | undefined;
  termName: string;
  advancePercent: number;
  balanceDue: BalanceDue;
  balanceDays: number;
  allowOnline: boolean;
  allowBankTransfer: boolean;
  validDays: number;
  merchantNote?: string | null | undefined;
}

const whole = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;

function checkSalesOrder(input: SalesOrderInput) {
  if (![input.shippingAmount, input.packagingAmount, input.otherAmount].every((n) => whole(n, 100_000_000))) throw bad("Charges must be zero or more");
  if (input.otherAmount > 0 && !input.otherLabel?.trim()) throw bad("Say what the other charge is for");
  if (!whole(input.advancePercent, 100)) throw bad("Advance must be between 0 and 100 percent");
  if (!BALANCE_DUE.includes(input.balanceDue)) throw bad("Choose when the balance is due");
  if (!whole(input.balanceDays, 365)) throw bad("Balance days must be between 0 and 365");
  if (!input.allowOnline && !input.allowBankTransfer && input.advancePercent > 0) throw bad("Allow at least one way to pay the advance");
  if (!Number.isInteger(input.validDays) || input.validDays < 1 || input.validDays > 180) throw bad("Validity must be between 1 and 180 days");
  if (!input.lines.every((l) => whole(l.quantity, 100_000) && whole(l.unitPrice, 1_000_000_000))) throw bad("Check the quantities and prices");
}

/** The totals staff would send, without saving anything. */
async function totals(rt: Runtime, ctx: TenantContext, input: SalesOrderInput) {
  const db = dbOf(rt);
  const { order, lines } = await withTenant(db, ctx.tenantId, async (tx) => ({ order: await orderRow(tx, ctx.tenantId, input.id), lines: await orderLines(tx, ctx.tenantId, input.id) }));
  const merged = lines.map((l) => {
    const change = input.lines.find((c) => c.id === l.id);
    return { line: l, quantity: change?.quantity ?? l.quantity, unitPrice: change?.unitPrice ?? l.unitPrice, priceReason: change ? (change.priceReason?.trim() || null) : l.priceReason };
  });
  const kept = merged.filter((m) => m.quantity > 0 && m.line.variantId);
  if (kept.length === 0) throw bad("Keep at least one item, or decline the order");
  const charges = input.shippingAmount + input.packagingAmount + input.otherAmount;
  const address = order.shippingAddress as { state?: string; pincode?: string; city?: string };
  const estimate = await estimateAdminDraftOrder(
    rt,
    ctx,
    { items: kept.map((m) => ({ variantId: must(m.line.variantId), quantity: m.quantity, unitPriceOverride: m.unitPrice })), shippingAddress: address, shippingOverride: { amount: charges } },
    { maxShippingPaise: 1_000_000_000 },
  );
  return { order, merged, subtotal: estimate.subtotal, taxTotal: estimate.tax.totalTax, grandTotal: estimate.grandTotal };
}

export async function previewSalesOrder(rt: Runtime, ctx: TenantContext, input: SalesOrderInput) {
  assertPermission(ctx, "orders.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  checkSalesOrder(input);
  const t = await totals(rt, ctx, input);
  // The store may still send a smaller sales order (short stock, for example), so this only warns.
  const minOrderValue = await withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [company] = await tx.select({ priceListId: schema.b2bCompanies.priceListId }).from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), eq(schema.b2bCompanies.id, t.order.companyId))).limit(1);
    return minOrderValueOf(tx, ctx.tenantId, company?.priceListId ?? null);
  });
  return { subtotal: t.subtotal, taxTotal: t.taxTotal, grandTotal: t.grandTotal, minOrderValue };
}

/** Sends (or re-sends) the sales order: the buyer may accept only this newest version. */
export async function sendSalesOrder(rt: Runtime, ctx: TenantContext, input: SalesOrderInput) {
  assertPermission(ctx, "orders.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  checkSalesOrder(input);
  const t = await totals(rt, ctx, input);
  if (t.grandTotal <= 0) throw bad("The total must be more than zero");
  const db = dbOf(rt);
  const sent = await withTenant(db, ctx.tenantId, async (tx) => {
    const order = await orderRow(tx, ctx.tenantId, input.id, true);
    if (!["po_submitted", "so_sent", "change_requested"].includes(order.status)) throw bad("This order can no longer be changed");
    const payments = await loadPayments(tx, ctx.tenantId, order.id);
    if (payments.some((p) => p.status === "submitted" || p.status === "verified")) throw bad("A payment has already been made on this sales order, so it can no longer be changed");
    for (const m of t.merged) {
      if (m.unitPrice !== m.line.listUnitPrice && !m.priceReason) throw bad(`Give a reason for the new price of ${m.line.productTitle}`);
      await tx.update(schema.b2bOrderLines).set({ quantity: m.quantity, unitPrice: m.unitPrice, priceReason: m.unitPrice === m.line.listUnitPrice ? null : m.priceReason }).where(and(eq(schema.b2bOrderLines.tenantId, ctx.tenantId), eq(schema.b2bOrderLines.id, m.line.id)));
    }
    const version = order.version + 1;
    await keepThread(tx, ctx.tenantId, order);
    const note = input.merchantNote?.trim();
    if (note && note !== order.merchantNote) await addMessage(tx, ctx.tenantId, order.id, { author: "merchant", authorName: "", kind: "note", body: note });
    const values = {
      status: "so_sent",
      version,
      shippingAmount: input.shippingAmount,
      packagingAmount: input.packagingAmount,
      otherAmount: input.otherAmount,
      otherLabel: input.otherLabel?.trim() || null,
      termName: input.termName.trim() || null,
      advancePercent: input.advancePercent,
      balanceDue: input.advancePercent >= 100 ? "before_dispatch" : input.balanceDue,
      balanceDays: input.balanceDays,
      allowOnline: input.allowOnline,
      allowBankTransfer: input.allowBankTransfer,
      validUntil: new Date(Date.now() + input.validDays * 86_400_000),
      merchantNote: input.merchantNote?.trim() || null,
      changeNote: null,
      subtotal: t.subtotal,
      taxTotal: t.taxTotal,
      grandTotal: t.grandTotal,
      sentAt: new Date(),
      updatedAt: new Date(),
    };
    await tx.update(schema.b2bOrders).set(values).where(and(eq(schema.b2bOrders.tenantId, ctx.tenantId), eq(schema.b2bOrders.id, order.id)));
    await tx.insert(schema.b2bOrderVersions).values({ tenantId: ctx.tenantId, b2bOrderId: order.id, version, snapshot: { ...values, lines: t.merged.map((m) => ({ title: m.line.productTitle, variant: m.line.variantTitle, quantity: m.quantity, unitPrice: m.unitPrice })) } });
    await audit(tx, ctx, "b2b.sales_order_sent", "b2b_order", order.id, { number: order.number, version, grandTotal: t.grandTotal, advancePercent: input.advancePercent });
    const [buyer] = order.customerId ? await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.id, order.customerId))).limit(1) : [];
    return { number: order.number, version, email: buyer ? String(buyer.email) : null, terms: termsText(values) };
  });
  if (sent.email) {
    await emailBuyer(rt, ctx.tenantId, {
      toEmail: sent.email,
      subject: `Sales order ${sent.number} is ready for you`,
      lines: [`Total: ${rupees(t.grandTotal)}.`, `Payment: ${sent.terms}.`, "Open it to check the items and accept it."],
      path: `/account/trade/orders/${input.id}`,
      ctaLabel: "View sales order",
      eventRef: `b2b_so_${input.id}_${sent.version}`,
    });
  }
  return withTenant(db, ctx.tenantId, (tx) => merchantView(tx, ctx.tenantId, input.id));
}

/** Refuses a purchase order, or withdraws a sales order that has not been paid. */
export async function declineB2bOrder(rt: Runtime, ctx: TenantContext, input: { id: string; reason: string }) {
  assertPermission(ctx, "orders.write");
  const reason = input.reason.trim();
  if (!reason) throw bad("Give the buyer a reason");
  const db = dbOf(rt);
  const email = await withTenant(db, ctx.tenantId, async (tx) => {
    const order = await orderRow(tx, ctx.tenantId, input.id, true);
    if (!["po_submitted", "so_sent", "change_requested"].includes(order.status)) throw bad("This order can no longer be declined. Cancel the placed order instead.");
    const payments = await loadPayments(tx, ctx.tenantId, order.id);
    if (payments.some((p) => p.status === "submitted" || p.status === "verified")) throw bad("A payment has been made. Reject or refund it first.");
    await keepThread(tx, ctx.tenantId, order);
    await addMessage(tx, ctx.tenantId, order.id, { author: "merchant", authorName: "", kind: "decline", body: reason });
    await tx.update(schema.b2bOrders).set({ status: "declined", declineReason: reason, updatedAt: new Date() }).where(and(eq(schema.b2bOrders.tenantId, ctx.tenantId), eq(schema.b2bOrders.id, order.id)));
    await audit(tx, ctx, "b2b.order_declined", "b2b_order", order.id, { number: order.number, reason });
    const [buyer] = order.customerId ? await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.id, order.customerId))).limit(1) : [];
    return buyer ? { to: String(buyer.email), number: order.number } : null;
  });
  if (email) await emailBuyer(rt, ctx.tenantId, { toEmail: email.to, subject: `Order ${email.number} was declined`, lines: [reason], path: `/account/trade/orders/${input.id}`, eventRef: `b2b_declined_${input.id}` });
  return withTenant(db, ctx.tenantId, (tx) => merchantView(tx, ctx.tenantId, input.id));
}

/** For a paid sales order that could not become an order at once (for example, stock ran out). */
export async function retryPlaceB2bOrder(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "orders.write");
  await placeB2bOrder(rt, ctx.tenantId, input.id);
  return withTenant(dbOf(rt), ctx.tenantId, (tx) => merchantView(tx, ctx.tenantId, input.id));
}

export { merchantView };
