import { and, asc, eq } from "drizzle-orm";
import { schema } from "@bs/db";
import { notFound, rupees, type BalanceDue, type Tx } from "./common.ts";
import { balanceDueDate, computeMoney, istDay, loadClaims, loadDelivery, loadPayments, type B2bOrderRow } from "./money.ts";
import { threadOf } from "./messages.ts";

export type Stage = "draft" | "po_submitted" | "so_sent" | "change_requested" | "expired" | "declined" | "cancelled" | "confirmed" | "dispatched" | "delivered" | "closed";

export function termsText(o: { advancePercent: number; balanceDue: string; balanceDays: number }): string {
  const due = o.balanceDue as BalanceDue;
  const when = due === "before_dispatch" ? "before dispatch" : due === "on_delivery" ? "on delivery" : due === "after_delivery" ? `${o.balanceDays} days after delivery` : `${o.balanceDays} days after invoice`;
  if (o.advancePercent >= 100) return "Full payment before dispatch";
  if (o.advancePercent <= 0) return `Full payment ${when}`;
  return `${o.advancePercent}% in advance, ${100 - o.advancePercent}% ${when}`;
}

/**
 * The buyer may say the goods arrived once everything has left: the order is fully dispatched, or the store already marked
 * it delivered. A part-dispatched order waits, so a confirmation never marks unsent goods as delivered.
 */
export const canConfirmReceipt = (receivedAt: Date | null, orderStatus: string | null) => !receivedAt && (orderStatus === "fulfilled" || orderStatus === "delivered");

export const isExpired = (o: B2bOrderRow, hasMoney: boolean, now = new Date()) => o.status === "so_sent" && !hasMoney && o.validUntil !== null && o.validUntil < now;

export async function orderRow(tx: Tx, tenantId: string, id: string, lock = false): Promise<B2bOrderRow> {
  const query = tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id))).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound("Order");
  return row;
}

export async function orderLines(tx: Tx, tenantId: string, id: string) {
  return tx.select().from(schema.b2bOrderLines).where(and(eq(schema.b2bOrderLines.tenantId, tenantId), eq(schema.b2bOrderLines.b2bOrderId, id))).orderBy(asc(schema.b2bOrderLines.position), asc(schema.b2bOrderLines.id));
}

/** Everything both sides see about one deal. Staff-only fields are added by the merchant view. */
export async function buildOrderView(tx: Tx, tenantId: string, order: B2bOrderRow) {
  const lines = await orderLines(tx, tenantId, order.id);
  const payments = await loadPayments(tx, tenantId, order.id);
  const claims = await loadClaims(tx, tenantId, order.id);
  const delivery = await loadDelivery(tx, tenantId, order.orderId);
  const due = balanceDueDate(order, delivery);
  const money = computeMoney(order, payments, claims, delivery?.orderStatus ?? null, due);
  const hasMoney = payments.some((p) => p.status === "submitted" || p.status === "verified");
  const documents = order.orderId
    ? await tx.select({ id: schema.invoices.id, number: schema.invoices.number, type: schema.invoices.type }).from(schema.invoices).where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.invoices.orderId, order.orderId))).orderBy(asc(schema.invoices.createdAt))
    : [];

  const messages = await threadOf(tx, tenantId, order);

  let stage: Stage;
  if (isExpired(order, hasMoney)) stage = "expired";
  else if (order.status === "placing") stage = "so_sent";
  else if (order.status !== "placed") stage = order.status as Stage;
  else if (delivery?.orderStatus === "cancelled") stage = "cancelled";
  else if (delivery?.deliveredAt) stage = money.owed === 0 && money.refundDue === 0 && money.openClaim === 0 ? "closed" : "delivered";
  else if (delivery?.shippedAt) stage = "dispatched";
  else stage = "confirmed";

  const items = delivery && order.orderId
    ? await tx.select({ id: schema.orderItems.id, productTitle: schema.orderItems.productTitle, variantTitle: schema.orderItems.variantTitle, quantity: schema.orderItems.quantity, total: schema.orderItems.total, discountAmount: schema.orderItems.discountAmount, taxable: schema.orderItems.taxableValuePaise, tax: schema.orderItems.taxPaise }).from(schema.orderItems).where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, order.orderId)))
    : [];
  // What one line was charged including GST: the most a claim on it can be.
  const claimable = items.map((i) => ({
    orderItemId: i.id,
    title: i.variantTitle && i.variantTitle !== "Default Title" ? `${i.productTitle} (${i.variantTitle})` : i.productTitle,
    quantity: i.quantity,
    gross: i.taxable != null ? Number(i.taxable) + Number(i.tax ?? 0) : Number(i.total) - Number(i.discountAmount),
  }));

  return {
    id: order.id,
    // A draft gets its number when it is sent.
    number: order.status === "draft" ? "Draft" : order.number,
    messages,
    companyId: order.companyId,
    stage,
    buyerPoNumber: order.buyerPoNumber,
    buyerNote: order.buyerNote,
    merchantNote: order.merchantNote,
    declineReason: order.declineReason,
    changeNote: order.changeNote,
    version: order.version,
    currency: order.currency,
    lines: lines.map((l) => ({ id: l.id, variantId: l.variantId, productTitle: l.productTitle, variantTitle: l.variantTitle, sku: l.sku, requestedQty: l.requestedQty, quantity: l.quantity, listUnitPrice: l.listUnitPrice, unitPrice: l.unitPrice, priceReason: l.priceReason })),
    shippingAmount: order.shippingAmount,
    packagingAmount: order.packagingAmount,
    otherAmount: order.otherAmount,
    otherLabel: order.otherLabel,
    subtotal: order.subtotal,
    taxTotal: order.taxTotal,
    grandTotal: order.grandTotal,
    termName: order.termName,
    advancePercent: order.advancePercent,
    balanceDue: order.balanceDue as BalanceDue,
    balanceDays: order.balanceDays,
    termsText: termsText(order),
    allowOnline: order.allowOnline,
    allowBankTransfer: order.allowBankTransfer,
    validUntil: order.validUntil?.toISOString() ?? null,
    shippingAddress: order.shippingAddress as Record<string, string>,
    orderId: order.orderId,
    createdAt: order.createdAt.toISOString(),
    money,
    balanceDueOn: due?.toISOString() ?? null,
    receivedAt: order.receivedAt?.toISOString() ?? null,
    canConfirmReceipt: order.status === "placed" && canConfirmReceipt(order.receivedAt, delivery?.orderStatus ?? null),
    overdue: Boolean(due && money.owed - money.openClaim > 0 && istDay(due) < istDay(new Date())),
    documents,
    // Prices include GST when the total is just goods plus charges.
    taxIncluded: order.grandTotal === order.subtotal + order.shippingAmount + order.packagingAmount + order.otherAmount,
    delivery: delivery
      ? { orderNumber: delivery.orderNumber, fulfillmentStatus: delivery.fulfillmentStatus, deliveredAt: delivery.deliveredAt?.toISOString() ?? null, carrier: delivery.carrier, awb: delivery.awb, trackingUrl: delivery.trackingUrl }
      : null,
    payments: payments.filter((p) => p.status !== "started").map((p) => ({ id: p.id, amount: p.amount, method: p.method, status: p.status, reference: p.reference, shortReason: p.shortReason, shortNote: p.shortNote, submittedBy: p.submittedBy, rejectReason: p.rejectReason, voucherNumber: p.voucherNumber, createdAt: p.createdAt.toISOString() })),
    claims: claims.map((c) => ({ id: c.id, type: c.type, lines: c.lines as Array<{ orderItemId: string; title: string; quantity: number; amount: number }>, amount: c.amount, note: c.note, status: c.status, acceptedAmount: c.acceptedAmount, decisionNote: c.decisionNote, createdAt: c.createdAt.toISOString(), photoIds: c.photos })),
    claimable,
  };
}

export type B2bOrderView = Awaited<ReturnType<typeof buildOrderView>>;

export const summaryLine = (v: { number: string; grandTotal: number }) => `${v.number} · ${rupees(v.grandTotal)}`;
