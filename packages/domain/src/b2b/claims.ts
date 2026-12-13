import { must } from "./common.ts";
import { ownClaimPhotos } from "./extras.ts";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { generateInvoice, type TaxLineCalculation, getIndianFinancialYear } from "../orders/invoices.ts";
import { allocateSequenceNumber } from "../orders/sequences.ts";
import { audit, bad, dbOf, emailBuyer, notFound, notifyStore, rupees, staffId, type Tx } from "./common.ts";
import type { Buyer } from "./companies.ts";
import { afterFullyPaid, loadClaims, loadDelivery, syncOrderPayment, type B2bOrderRow } from "./money.ts";
import { readB2bSettings } from "./settings.ts";
import { buildOrderView, orderRow } from "./views.ts";

export const CLAIM_TYPES = ["damaged", "short", "wrong", "other"] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export interface ClaimInput {
  photos?: string[] | undefined;
  id: string;
  type: ClaimType;
  note: string;
  lines: Array<{ orderItemId: string; quantity: number; amount: number }>;
}

export function claimDeadline(deliveredAt: string | null, windowDays: number): Date | null {
  return deliveredAt ? new Date(new Date(deliveredAt).getTime() + windowDays * 86_400_000) : null;
}

/** The buyer reports damaged, short or wrong goods and the amount they are holding back. */
export async function raiseB2bClaim(rt: Runtime, tenantId: string, buyer: Buyer, input: ClaimInput) {
  const note = input.note.trim().slice(0, 2000);
  if (!CLAIM_TYPES.includes(input.type)) throw bad("Choose what went wrong");
  if (!note) throw bad("Describe what went wrong");
  if (input.lines.length === 0) throw bad("Choose the items affected");
  const done = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, input.id, true);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    const view = await buildOrderView(tx, tenantId, order);
    const delivered = view.delivery?.deliveredAt ?? null;
    if (order.status !== "placed" || !delivered) throw bad("A claim can be raised once the order is delivered");
    const deadline = claimDeadline(delivered, (await readB2bSettings(tx, tenantId)).claimWindowDays);
    if (deadline && deadline < new Date()) throw bad("The time to raise a claim on this order has passed");
    if (view.claims.some((c) => c.status === "open")) throw bad("You already have a claim waiting for the seller");
    const seen = new Set<string>();
    const lines = input.lines.map((l) => {
      const item = view.claimable.find((c) => c.orderItemId === l.orderItemId);
      if (!item || seen.has(l.orderItemId)) throw bad("Check the items on your claim");
      seen.add(l.orderItemId);
      if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > item.quantity) throw bad(`Check the quantity for ${item.title}`);
      const most = Math.round((item.gross * l.quantity) / item.quantity);
      if (!Number.isInteger(l.amount) || l.amount < 1 || l.amount > most) throw bad(`At most ${rupees(most)} can be claimed for ${l.quantity} of ${item.title}`);
      return { orderItemId: item.orderItemId, title: item.title, quantity: l.quantity, amount: l.amount };
    });
    const amount = lines.reduce((sum, l) => sum + l.amount, 0);
    if (amount > order.grandTotal - view.money.deducted) throw bad("The claim is more than the order");
    const [claim] = await tx.insert(schema.b2bClaims).values({ tenantId, b2bOrderId: order.id, type: input.type, lines, amount, note, photos: await ownClaimPhotos(tx, tenantId, must(order.orderId), input.photos ?? []) }).returning({ id: schema.b2bClaims.id });
    return { order, claimId: must(claim).id, amount };
  });
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_claim", eventRef: `b2b_claim_${done.claimId}`, title: `Claim on ${done.order.number}`, body: `${buyer.company.name} is holding back ${rupees(done.amount)} (${input.type}): ${note}`, b2bOrderId: done.order.id });
}

type ClaimLine = { orderItemId: string; quantity: number; amount: number };

/** The last moment a credit note for an invoice of financial year "2025-26" can still reduce GST: 30 November 2026. */
export function creditNoteDeadline(fy: string): Date {
  return new Date(`${2000 + Number(fy.slice(-2))}-11-30T23:59:59+05:30`);
}

/** A value credit note for an accepted claim, split into taxable value and GST exactly as each line was charged. */
async function claimCreditNote(rt: Runtime, ctx: TenantContext, tx: Tx, order: B2bOrderRow, claimLines: ClaimLine[], claimed: number, accepted: number): Promise<string> {
  const invoice = await generateInvoice(rt, ctx, { orderId: must(order.orderId) }, tx);
  const [original] = await tx.select().from(schema.invoices).where(and(eq(schema.invoices.tenantId, ctx.tenantId), eq(schema.invoices.id, invoice.invoiceId))).limit(1);
  // The note reverses what the tax invoice charged, so its split comes from the invoice's own stored lines (s.34(1)).
  const invoiced = (original?.totals as { lines?: TaxLineCalculation[] } | undefined)?.lines ?? [];
  // After 30 November following the invoice's financial year the tax can no longer be adjusted (s.34(2)): value only.
  const adjustable = Date.now() <= creditNoteDeadline(must(original).fy).getTime();
  let left = accepted;
  const lines = claimLines
    .map((claim, index) => {
      const item = must(invoiced.find((i) => i.orderItemId === claim.orderItemId));
      // A partly accepted claim is shared across its lines; the last line takes the rounding.
      const value = index === claimLines.length - 1 ? left : Math.min(left, Math.round((claim.amount * accepted) / claimed));
      left -= value;
      const taxable = adjustable && item.lineTotal > 0 ? Math.round((value * item.taxableAmount) / item.lineTotal) : value;
      const tax = value - taxable;
      const inter = item.isInterState;
      const cgst = inter ? 0 : Math.floor(tax / 2);
      return {
        orderItemId: item.orderItemId, variantId: item.variantId, sku: item.sku, productTitle: item.productTitle, hsn: item.hsn,
        quantity: claim.quantity, unitPrice: Math.round(value / claim.quantity), discountAmount: 0, taxableAmount: taxable,
        taxRateBps: adjustable ? item.taxRateBps : 0, isInterState: inter, cgst, sgst: inter ? 0 : tax - cgst, igst: inter ? tax : 0, totalTax: tax, lineTotal: value,
      };
    })
    .filter((l) => l.lineTotal > 0);
  const sum = (key: "taxableAmount" | "cgst" | "sgst" | "igst" | "totalTax" | "lineTotal") => lines.reduce((a, l) => a + l[key], 0);
  const fy = getIndianFinancialYear(new Date());
  const seq = await allocateSequenceNumber(tx, ctx.tenantId, "credit_note", fy, { defaultPrefix: `CN-${fy}-`, defaultPadding: 4 });
  const totals = {
    subtotal: -sum("lineTotal"), discountTotal: 0, taxableAmount: -sum("taxableAmount"), cgst: -sum("cgst"), sgst: -sum("sgst"), igst: -sum("igst"), totalTax: -sum("totalTax"),
    shippingTaxable: 0, shippingCgst: 0, shippingSgst: 0, shippingIgst: 0, shippingTotal: 0, grandTotal: -sum("lineTotal"), isInterState: lines.some((l) => l.isInterState), lines,
  };
  const [note] = await tx
    .insert(schema.invoices)
    .values({
      tenantId: ctx.tenantId, orderId: must(order.orderId), number: seq.formatted, fy, type: "credit_note",
      sellerGstin: original?.sellerGstin ?? null, buyerGstin: original?.buyerGstin ?? null, placeOfSupplyState: original?.placeOfSupplyState ?? "",
      totals, parentInvoiceId: invoice.invoiceId,
    })
    .returning({ id: schema.invoices.id });
  await tx.insert(schema.orderEvents).values({ tenantId: ctx.tenantId, orderId: must(order.orderId), type: "invoice.credit_note_issued", message: `Credit note ${seq.formatted} issued for a claim of ${rupees(accepted)}${adjustable ? "" : ", without a GST adjustment (past 30 November)"}`, actorType: ctx.actor.type, actorId: staffId(ctx) });
  return must(note).id;
}

export async function decideB2bClaim(rt: Runtime, ctx: TenantContext, input: { claimId: string; decision: "accepted" | "partly_accepted" | "rejected"; acceptedAmount?: number | undefined; note?: string | undefined }) {
  assertPermission(ctx, "orders.write");
  const tenantId = ctx.tenantId;
  const note = input.note?.trim() || null;
  if (input.decision !== "accepted" && !note) throw bad("Tell the buyer why");
  const done = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const [found] = await tx.select().from(schema.b2bClaims).where(and(eq(schema.b2bClaims.tenantId, tenantId), eq(schema.b2bClaims.id, input.claimId))).limit(1);
    if (!found) throw notFound("Claim");
    const order = await orderRow(tx, tenantId, found.b2bOrderId, true);
    const claim = must((await loadClaims(tx, tenantId, order.id)).find((c) => c.id === found.id));
    if (claim.status !== "open") throw bad("This claim has already been answered");
    const accepted = input.decision === "accepted" ? claim.amount : input.decision === "rejected" ? 0 : (input.acceptedAmount ?? 0);
    if (input.decision === "partly_accepted" && (!Number.isInteger(accepted) || accepted < 1 || accepted >= claim.amount)) throw bad(`Enter an amount below ${rupees(claim.amount)}`);
    const delivery = await loadDelivery(tx, tenantId, order.orderId);
    if (!delivery) throw bad("This order has not been placed");
    const creditNoteId = accepted > 0 ? await claimCreditNote(rt, ctx, tx, order, claim.lines as ClaimLine[], claim.amount, accepted) : null;
    await tx.update(schema.b2bClaims).set({ status: input.decision, acceptedAmount: accepted, decisionNote: note, decidedBy: staffId(ctx), decidedAt: new Date(), creditNoteId }).where(and(eq(schema.b2bClaims.tenantId, tenantId), eq(schema.b2bClaims.id, claim.id)));
    const fullyPaid = await syncOrderPayment(tx, tenantId, order);
    await audit(tx, ctx, "b2b.claim_decided", "b2b_order", order.id, { number: order.number, decision: input.decision, claimed: claim.amount, accepted });
    const [buyer] = order.customerId ? await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.id, order.customerId))).limit(1) : [];
    return { order, accepted, claimed: claim.amount, fullyPaid, email: buyer ? String(buyer.email) : null };
  });
  if (done.email) {
    const headline = done.accepted === done.claimed ? "Your claim was accepted" : done.accepted > 0 ? `Your claim was partly accepted: ${rupees(done.accepted)} of ${rupees(done.claimed)}` : "Your claim was not accepted";
    await emailBuyer(rt, tenantId, { toEmail: done.email, subject: `${headline} (${done.order.number})`, lines: [headline, ...(note ? [note] : [])], path: `/account/trade/orders/${done.order.id}`, eventRef: `b2b_claim_decided_${input.claimId}` });
  }
  if (done.fullyPaid && done.order.orderId) await afterFullyPaid(rt, tenantId, done.order.orderId, done.order.customerId);
  return { ok: true as const };
}
