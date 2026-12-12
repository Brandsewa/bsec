import { and, eq } from "drizzle-orm";
import { schema, QUEUE_NAMES } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { bad, rupees, type Tx } from "./common.ts";

export type B2bOrderRow = typeof schema.b2bOrders.$inferSelect;
export type B2bPaymentRow = typeof schema.b2bPayments.$inferSelect;
export type B2bClaimRow = typeof schema.b2bClaims.$inferSelect;

export interface Money {
  grandTotal: number;
  /** Accepted claim deductions. */
  deducted: number;
  payable: number;
  /** Checked by the store (gateway payments are checked automatically), less refunds. */
  verified: number;
  /** Reported by the buyer, not yet checked. */
  submitted: number;
  owed: number;
  refundDue: number;
  openClaim: number;
  advanceAmount: number;
  /** What the buyer is asked to pay now. */
  dueNow: number;
  /** What must be verified before the goods may leave. */
  dispatchNeeds: number;
}

export const advanceOf = (order: { grandTotal: number; advancePercent: number }) => Math.round((order.grandTotal * order.advancePercent) / 100);

/** The calendar day in India, so "due today" lasts the whole day. */
export const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export function computeMoney(order: B2bOrderRow, payments: readonly B2bPaymentRow[], claims: readonly B2bClaimRow[], orderStatus: string | null, dueOn: Date | null = null): Money {
  const cancelled = orderStatus === "cancelled" || order.status === "cancelled" || order.status === "declined";
  const deducted = claims.reduce((sum, c) => sum + (c.status === "accepted" || c.status === "partly_accepted" ? c.acceptedAmount : 0), 0);
  const payable = cancelled ? 0 : Math.max(0, order.grandTotal - deducted);
  const verified = payments.reduce((sum, p) => sum + (p.status === "verified" ? (p.method === "refund" ? -p.amount : p.amount) : 0), 0);
  const submitted = payments.reduce((sum, p) => sum + (p.status === "submitted" && p.method !== "refund" ? p.amount : 0), 0);
  const owed = Math.max(0, payable - verified);
  const openClaim = claims.reduce((sum, c) => sum + (c.status === "open" ? c.amount : 0), 0);
  const advanceAmount = advanceOf(order);
  // Until the balance falls due only an unpaid advance is asked for. A claim holds back what it disputes.
  const balanceIsDue = order.balanceDue === "before_dispatch" || (dueOn !== null && istDay(dueOn) <= istDay(new Date()));
  const dueNow =
    order.status === "so_sent" ? Math.max(0, advanceAmount - verified - submitted)
    : order.status !== "placed" ? 0
    : balanceIsDue ? Math.max(0, owed - submitted - openClaim)
    : Math.max(0, Math.min(advanceAmount, payable) - verified - submitted);
  return {
    grandTotal: order.grandTotal,
    deducted,
    payable,
    verified,
    submitted,
    owed,
    refundDue: Math.max(0, verified - payable),
    openClaim,
    advanceAmount,
    dueNow,
    dispatchNeeds: order.balanceDue === "before_dispatch" ? order.grandTotal : advanceAmount,
  };
}

export async function loadPayments(tx: Tx, tenantId: string, b2bOrderId: string) {
  return tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.b2bOrderId, b2bOrderId))).orderBy(schema.b2bPayments.createdAt);
}

export async function loadClaims(tx: Tx, tenantId: string, b2bOrderId: string) {
  return tx.select().from(schema.b2bClaims).where(and(eq(schema.b2bClaims.tenantId, tenantId), eq(schema.b2bClaims.b2bOrderId, b2bOrderId))).orderBy(schema.b2bClaims.createdAt);
}

export interface Delivery {
  orderNumber: string;
  orderStatus: string;
  fulfillmentStatus: string;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  invoicedAt: Date | null;
  carrier: string | null;
  awb: string | null;
  trackingUrl: string | null;
}

export async function loadDelivery(tx: Tx, tenantId: string, orderId: string | null): Promise<Delivery | null> {
  if (!orderId) return null;
  const [order] = await tx.select({ number: schema.orders.number, status: schema.orders.status, fulfillmentStatus: schema.orders.fulfillmentStatus, updatedAt: schema.orders.updatedAt }).from(schema.orders).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId))).limit(1);
  if (!order) return null;
  const fulfillments = await tx.select().from(schema.fulfillments).where(and(eq(schema.fulfillments.tenantId, tenantId), eq(schema.fulfillments.orderId, orderId)));
  const [invoice] = await tx.select({ issuedAt: schema.invoices.issuedAt }).from(schema.invoices).where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.invoices.orderId, orderId), eq(schema.invoices.type, "invoice"))).limit(1);
  const latest = (dates: Array<Date | null>) => dates.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);
  const delivered = order.status === "delivered" || order.status === "returned";
  const last = fulfillments.at(-1);
  return {
    orderNumber: order.number,
    orderStatus: order.status,
    fulfillmentStatus: order.fulfillmentStatus,
    shippedAt: latest(fulfillments.map((f) => f.shippedAt)),
    deliveredAt: delivered ? (latest(fulfillments.map((f) => f.deliveredAt)) ?? order.updatedAt) : null,
    invoicedAt: invoice?.issuedAt ?? null,
    carrier: last?.carrier ?? null,
    awb: last?.awb ?? null,
    trackingUrl: last?.trackingUrl ?? null,
  };
}

/** When the balance falls due, or null while the clock has not started. */
export function balanceDueDate(order: B2bOrderRow, delivery: Delivery | null): Date | null {
  if (!delivery) return null;
  const addDays = (d: Date | null) => (d ? new Date(d.getTime() + order.balanceDays * 86_400_000) : null);
  if (order.balanceDue === "on_delivery") return delivery.deliveredAt;
  if (order.balanceDue === "after_delivery") return addDays(delivery.deliveredAt);
  if (order.balanceDue === "after_invoice") return addDays(delivery.invoicedAt ?? delivery.deliveredAt);
  return null;
}

/**
 * Keeps the ordinary order's payment status in step with the B2B ledger. Returns true when this call made it fully paid,
 * so the caller can post it to finance after committing.
 */
export async function syncOrderPayment(tx: Tx, tenantId: string, order: B2bOrderRow): Promise<boolean> {
  if (!order.orderId) return false;
  const [row] = await tx.select({ status: schema.orders.status, paymentStatus: schema.orders.paymentStatus }).from(schema.orders).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, order.orderId))).for("update");
  // Refunds move the status through the order's own refund flow; never overwrite those.
  if (!row || row.status === "cancelled" || row.paymentStatus.includes("refunded")) return false;
  const money = computeMoney(order, await loadPayments(tx, tenantId, order.id), await loadClaims(tx, tenantId, order.id), row.status);
  const next = money.owed === 0 ? "paid" : money.verified > 0 ? "partially_paid" : "pending";
  if (next === row.paymentStatus) return false;
  await tx.update(schema.orders).set({ paymentStatus: next, updatedAt: new Date() }).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, order.orderId)));
  await tx.update(schema.paymentIntents).set({ status: next === "paid" ? "captured" : "created", updatedAt: new Date() }).where(and(eq(schema.paymentIntents.tenantId, tenantId), eq(schema.paymentIntents.orderId, order.orderId), eq(schema.paymentIntents.provider, "manual")));
  return next === "paid";
}

export async function afterFullyPaid(rt: Runtime, tenantId: string, orderId: string, customerId: string | null) {
  await rt._jobs?.send(QUEUE_NAMES.FINANCE_POST, { tenantId, kind: "order", id: orderId });
  if (customerId) await rt._jobs?.send(QUEUE_NAMES.CUSTOMERS_REFRESH_METRICS, { tenantId, customerId });
}

/**
 * Stops a B2B order leaving before the money its terms require has been checked (plan section 2.4). Called inside the
 * fulfilment transaction; orders that are not B2B pass straight through.
 */
export async function assertB2bDispatchAllowed(tx: Tx, tenantId: string, orderId: string): Promise<boolean> {
  const [order] = await tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.orderId, orderId))).limit(1);
  if (!order) return false;
  const money = computeMoney(order, await loadPayments(tx, tenantId, order.id), [], null);
  if (money.verified < money.dispatchNeeds) {
    throw bad(`This trade order cannot be dispatched yet: ${rupees(money.verified)} of the ${rupees(money.dispatchNeeds)} due before dispatch is confirmed. Check the payments under B2B > ${order.number}.`);
  }
  return true;
}
