import { must } from "./common.ts";
import { issueVoucher } from "./vouchers.ts";
import { and, eq, ne, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { RazorpayProvider } from "@bs/payments";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { isRazorpayCheckoutReady, loadStoreKeys, verifyRazorpaySignature, type SettleInput, type SettleResult } from "../payments/razorpay-checkout.ts";
import { audit, bad, dbOf, emailBuyer, notFound, notifyStore, rupees, staffId, type Tx } from "./common.ts";
import type { Buyer } from "./companies.ts";
import { assertCreditAllowed } from "./credit.ts";
import { afterFullyPaid, balanceDueDate, computeMoney, loadClaims, loadDelivery, loadPayments, syncOrderPayment, type B2bOrderRow } from "./money.ts";
import { assertInStock, placeB2bOrder } from "./place.ts";
import { isExpired, orderRow } from "./views.ts";

export const SHORT_REASONS = ["paying_rest_later", "damaged", "short_delivery", "wrong_item", "other"] as const;
export type ShortReason = (typeof SHORT_REASONS)[number];

export interface BuyerPaymentInput {
  id: string;
  amount: number;
  shortReason?: ShortReason | undefined;
  shortNote?: string | undefined;
}

/** Locks the deal and checks that this amount may be paid on it now. */
async function checkPayment(tx: Tx, tenantId: string, buyer: Buyer, input: BuyerPaymentInput): Promise<B2bOrderRow> {
  const order = await orderRow(tx, tenantId, input.id, true);
  if (order.companyId !== buyer.company.id) throw notFound("Order");
  const payments = await loadPayments(tx, tenantId, order.id);
  const delivery = await loadDelivery(tx, tenantId, order.orderId);
  const money = computeMoney(order, payments, await loadClaims(tx, tenantId, order.id), delivery?.orderStatus ?? null, balanceDueDate(order, delivery));
  const hasMoney = payments.some((p) => p.status === "submitted" || p.status === "verified");
  if (order.status === "so_sent") {
    if (isExpired(order, hasMoney)) throw bad("This sales order has expired. Ask the seller to send it again.");
    // Never take money for goods that cannot be supplied.
    await assertInStock(tx, tenantId, order.id);
  } else if (order.status !== "placed" || delivery?.orderStatus === "cancelled") {
    throw bad("Nothing can be paid on this order right now");
  }
  const left = money.owed - money.submitted;
  if (!Number.isInteger(input.amount) || input.amount < 100) throw bad("Enter an amount of at least ₹1");
  if (input.amount > left) throw bad(`Only ${rupees(Math.max(0, left))} is left to pay`);
  if (order.status === "so_sent" && input.amount < money.dueNow) throw bad(`Pay at least the advance of ${rupees(money.dueNow)} to place this order`);
  if (order.status === "so_sent") await assertCreditAllowed(tx, tenantId, order, input.amount);
  if (order.status === "placed" && input.amount < money.dueNow) {
    if (!input.shortReason || !SHORT_REASONS.includes(input.shortReason) || !input.shortNote?.trim()) throw bad("You are paying less than is due: choose a reason and add a note");
  }
  return order;
}

const shortFields = (input: BuyerPaymentInput) => ({ shortReason: input.shortReason ?? null, shortNote: input.shortNote?.trim().slice(0, 1000) || null });

/** The buyer says they have paid by bank transfer. It places the order, but nothing ships until the store checks it. */
export async function reportBankPayment(rt: Runtime, tenantId: string, buyer: Buyer, input: BuyerPaymentInput & { reference: string }) {
  const reference = input.reference.trim().slice(0, 100);
  if (reference.length < 4) throw bad("Enter the transaction reference (UTR) of your transfer");
  const order = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await checkPayment(tx, tenantId, buyer, input);
    if (!order.allowBankTransfer) throw bad("Bank transfer is not accepted for this order");
    const [used] = await tx
      .select({ id: schema.b2bPayments.id })
      .from(schema.b2bPayments)
      .where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.method, "bank_transfer"), ne(schema.b2bPayments.status, "rejected"), sql`lower(${schema.b2bPayments.reference}) = ${reference.toLowerCase()}`))
      .limit(1);
    if (used) throw bad("This transaction reference has already been used");
    await tx.insert(schema.b2bPayments).values({ tenantId, b2bOrderId: order.id, amount: input.amount, method: "bank_transfer", status: "submitted", reference, submittedBy: "buyer", ...shortFields(input) });
    return order;
  });
  await notifyStore(rt, tenantId, {
    eventKey: "store_b2b_payment",
    eventRef: `b2b_bank_${order.id}_${reference}`,
    title: `Payment to check on ${order.number}`,
    body: `${buyer.company.name} reports a bank transfer of ${rupees(input.amount)} (reference ${reference}).${input.shortNote ? ` Note: ${input.shortNote}` : ""}`,
    b2bOrderId: order.id,
  });
  if (order.status === "so_sent") await placeAfterPayment(rt, tenantId, order);
}

/** Places the order once the advance is in; if it cannot (stock, settings), the payment stays and the store is told. */
async function placeAfterPayment(rt: Runtime, tenantId: string, order: B2bOrderRow) {
  try {
    await placeB2bOrder(rt, tenantId, order.id);
  } catch (err) {
    const message = err instanceof Error ? err.message.replace(/^Bad Request:\s*/, "") : "Unknown error";
    await notifyStore(rt, tenantId, { eventKey: "store_b2b_payment", eventRef: `b2b_place_failed_${order.id}_${Date.now()}`, title: `${order.number} is paid but not yet an order`, body: message, b2bOrderId: order.id });
  }
}

/** Opens a Razorpay payment for part or all of what is owed, on the store's own account. */
export async function startB2bOnlinePayment(rt: Runtime, tenantId: string, buyer: Buyer, input: BuyerPaymentInput) {
  const db = dbOf(rt);
  if (!(await isRazorpayCheckoutReady(db, tenantId))) throw bad("Online payment is not available for this store");
  const keys = await loadStoreKeys(db, tenantId);
  if (!keys) throw bad("Online payment is not available for this store");
  const order = await withTenant(db, tenantId, async (tx) => {
    const order = await checkPayment(tx, tenantId, buyer, input);
    if (!order.allowOnline) throw bad("Online payment is not accepted for this order");
    return order;
  });
  const provider = new RazorpayProvider({ keyId: keys.keyId, keySecret: keys.keySecret });
  const created = await provider.createIntent({ tenantId }, { id: order.id, number: order.number, currency: order.currency, grandTotal: input.amount, email: buyer.email, phone: buyer.phone });
  await withTenant(db, tenantId, (tx) =>
    tx.insert(schema.b2bPayments).values({ tenantId, b2bOrderId: order.id, amount: input.amount, method: "online", status: "started", providerOrderId: created.providerOrderId, submittedBy: "buyer", ...shortFields(input) }),
  );
  return { keyId: keys.keyId, orderId: created.providerOrderId, amount: input.amount, currency: order.currency, name: order.number, email: buyer.email, phone: buyer.phone };
}

/**
 * Records a gateway payment on a B2B order. Called by the browser return and the signed webhook, so it is idempotent
 * and accepts only the amount the store asked for.
 */
export async function settleB2bOnlinePayment(db: Db, tenantId: string, input: SettleInput): Promise<SettleResult> {
  const outcome = await withTenant(db, tenantId, async (tx) => {
    const [found] = await tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.providerOrderId, input.providerOrderId))).limit(1);
    if (!found) return { result: "ignored" as const };
    const order = await orderRow(tx, tenantId, found.b2bOrderId, true);
    const [payment] = await tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.id, found.id))).for("update");
    if (!payment || payment.status === "verified") return { result: "already_paid" as const };
    if ((input.amount !== undefined && input.amount !== payment.amount) || (input.currency && input.currency.toUpperCase() !== order.currency)) return { result: "ignored" as const };
    await tx.update(schema.b2bPayments).set({ status: "verified", providerPaymentId: input.providerPaymentId, reference: input.providerPaymentId, verifiedAt: new Date() }).where(eq(schema.b2bPayments.id, payment.id));
    await issueVoucher(tx, tenantId, order, payment.id);
    const fullyPaid = await syncOrderPayment(tx, tenantId, order);
    return { result: "paid" as const, order, amount: payment.amount, fullyPaid };
  });
  if (outcome.result !== "paid") return outcome.result;
  const rt = { _db: { db }, _jobs: input.jobs } as unknown as Runtime;
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_payment", eventRef: `b2b_online_${input.providerPaymentId}`, title: `Payment received on ${outcome.order.number}`, body: `${rupees(outcome.amount)} paid online.`, b2bOrderId: outcome.order.id });
  if (outcome.order.status === "so_sent") await placeAfterPayment(rt, tenantId, outcome.order);
  else if (outcome.fullyPaid && outcome.order.orderId) await afterFullyPaid(rt, tenantId, outcome.order.orderId, outcome.order.customerId);
  return "paid";
}

/** The browser's return from Razorpay: only a signature made with the store's secret is trusted. */
export async function confirmB2bOnlinePayment(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) {
  const db = dbOf(rt);
  const keys = await loadStoreKeys(db, tenantId);
  if (!keys) throw bad("Online payment is not set up for this store");
  await withTenant(db, tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, input.id);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    const [payment] = await tx.select({ id: schema.b2bPayments.id }).from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.b2bOrderId, order.id), eq(schema.b2bPayments.providerOrderId, input.razorpayOrderId))).limit(1);
    if (!payment) throw bad("This payment does not belong to the order");
  });
  if (!verifyRazorpaySignature(keys.keySecret, input.razorpayOrderId, input.razorpayPaymentId, input.razorpaySignature)) throw bad("The payment could not be verified");
  await settleB2bOnlinePayment(db, tenantId, { providerOrderId: input.razorpayOrderId, providerPaymentId: input.razorpayPaymentId, source: "browser", jobs: rt._jobs });
}

async function buyerEmail(tx: Tx, tenantId: string, order: B2bOrderRow) {
  if (!order.customerId) return null;
  const [row] = await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.id, order.customerId))).limit(1);
  return row ? String(row.email) : null;
}

/** The store confirms or rejects a payment the buyer reported. */
export async function verifyB2bPayment(rt: Runtime, ctx: TenantContext, input: { paymentId: string; approve: boolean; reason?: string | undefined }) {
  assertPermission(ctx, "orders.write");
  if (!input.approve && !input.reason?.trim()) throw bad("Tell the buyer why the payment was not accepted");
  const tenantId = ctx.tenantId;
  const done = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const [found] = await tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.id, input.paymentId))).limit(1);
    if (!found) throw notFound("Payment");
    const order = await orderRow(tx, tenantId, found.b2bOrderId, true);
    const [payment] = await tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.id, found.id))).for("update");
    if (!payment || payment.status !== "submitted") throw bad("This payment has already been dealt with");
    await tx.update(schema.b2bPayments).set({ status: input.approve ? "verified" : "rejected", rejectReason: input.approve ? null : must(input.reason).trim(), verifiedBy: staffId(ctx), verifiedAt: new Date() }).where(eq(schema.b2bPayments.id, payment.id));
    if (input.approve) await issueVoucher(tx, tenantId, order, payment.id);
    const fullyPaid = await syncOrderPayment(tx, tenantId, order);
    await audit(tx, ctx, input.approve ? "b2b.payment_verified" : "b2b.payment_rejected", "b2b_order", order.id, { number: order.number, amount: payment.amount, reference: payment.reference });
    return { order, amount: payment.amount, fullyPaid, email: await buyerEmail(tx, tenantId, order) };
  });
  if (done.email && !input.approve) {
    await emailBuyer(rt, tenantId, { toEmail: done.email, subject: `Payment not found for ${done.order.number}`, lines: [`We could not confirm your payment of ${rupees(done.amount)}.`, must(input.reason).trim()], path: `/account/trade/orders/${done.order.id}`, eventRef: `b2b_rejected_${input.paymentId}` });
  }
  if (input.approve && done.order.status === "so_sent") await placeAfterPayment(rt, tenantId, done.order);
  if (done.fullyPaid && done.order.orderId) await afterFullyPaid(rt, tenantId, done.order.orderId, done.order.customerId);
  return { ok: true as const };
}

/** Money the store received (or refunded) outside the gateway. It counts at once: the store is the one vouching for it. */
export async function recordB2bPayment(rt: Runtime, ctx: TenantContext, input: { id: string; amount: number; method: "bank_transfer" | "cash" | "cheque" | "other" | "refund"; reference?: string | undefined }) {
  assertPermission(ctx, input.method === "refund" ? "orders.refund" : "orders.write");
  const tenantId = ctx.tenantId;
  if (!Number.isInteger(input.amount) || input.amount < 1) throw bad("Enter the amount");
  const done = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, input.id, true);
    if (order.status !== "so_sent" && order.status !== "placed" && input.method !== "refund") throw bad("Send the sales order before recording a payment");
    const delivery = await loadDelivery(tx, tenantId, order.orderId);
    const money = computeMoney(order, await loadPayments(tx, tenantId, order.id), await loadClaims(tx, tenantId, order.id), delivery?.orderStatus ?? null);
    const limit = input.method === "refund" ? money.refundDue : money.owed;
    if (input.amount > limit) throw bad(input.method === "refund" ? `Only ${rupees(limit)} is due back to the buyer` : `Only ${rupees(limit)} is owed`);
    const [recorded] = await tx.insert(schema.b2bPayments).values({ tenantId, b2bOrderId: order.id, amount: input.amount, method: input.method, status: "verified", reference: input.reference?.trim().slice(0, 100) || null, submittedBy: "merchant", verifiedBy: staffId(ctx), verifiedAt: new Date() }).returning({ id: schema.b2bPayments.id });
    await issueVoucher(tx, tenantId, order, must(recorded).id);
    const fullyPaid = await syncOrderPayment(tx, tenantId, order);
    await audit(tx, ctx, "b2b.payment_recorded", "b2b_order", order.id, { number: order.number, amount: input.amount, method: input.method });
    return { order, fullyPaid };
  });
  if (done.order.status === "so_sent" && input.method !== "refund") await placeAfterPayment(rt, tenantId, done.order);
  if (done.fullyPaid && done.order.orderId) await afterFullyPaid(rt, tenantId, done.order.orderId, done.order.customerId);
  return { ok: true as const };
}
