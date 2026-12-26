import { and, asc, desc, eq, inArray, like, sql, type SQL } from "drizzle-orm";
import { revokeDigitalForOrder } from "../digital/revoke.ts";
import { releaseOrderBookings } from "../bookings/places.ts";
import { QUEUE_NAMES, schema, withTenant, type Db } from "@bs/db";
import { RazorpayProvider, StripeProvider } from "@bs/payments";
import { getTenantPaymentSecrets } from "../payments/credentials.ts";
import { transitionOrder } from "../orders/state-machine.ts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, isStoreAdmin, type TenantContext } from "../context.ts";
import { parseRefundApprovalLimit } from "./order-settings-config.ts";

export const REFUND_STATUSES = ["pending", "processing", "succeeded", "failed", "cancelled"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export interface ListAdminRefundsInput {
  orderId?: string | undefined;
  method?: string | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  status?: RefundStatus | undefined;
  search?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** The refund log (ADR-055): every refund of the store, newest first. */
export async function listAdminRefunds(rt: Runtime, ctx: TenantContext, input: ListAdminRefundsInput = {}) {
  assertPermission(ctx, "orders.read");
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 50));
  const { refunds, orders, paymentIntents } = schema;
  const onOrder = and(eq(orders.tenantId, refunds.tenantId), eq(orders.id, refunds.orderId));

  const conditions: SQL[] = [eq(refunds.tenantId, ctx.tenantId)];
  if (input.orderId) conditions.push(eq(refunds.orderId, input.orderId));
  if (input.status) conditions.push(eq(refunds.status, input.status));
  if (input.method) conditions.push(eq(refunds.method, input.method));
  if (input.dateFrom) conditions.push(sql`${refunds.createdAt} >= ${new Date(input.dateFrom).toISOString()}::timestamptz`);
  if (input.dateTo) conditions.push(sql`${refunds.createdAt} < ${new Date(input.dateTo).toISOString()}::timestamptz`);
  const search = input.search?.trim();
  if (search) {
    const term = `%${search}%`;
    // The RF- code staff read out is the last six characters of the id.
    const code = /^(?:rf-?)?([0-9a-f]{6})$/i.exec(search)?.[1];
    const byCode = code ? sql` OR right(${refunds.id}::text, 6) = ${code.toLowerCase()}` : sql``;
    conditions.push(sql`(${orders.number} ILIKE ${term} OR ${orders.email} ILIKE ${term} OR ${refunds.reference} ILIKE ${term} OR ${refunds.bankReference} ILIKE ${term}${byCode})`);
  }
  const where = and(...conditions);

  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(refunds).innerJoin(orders, onOrder).where(where);
    const rows = await tx
      .select({
        id: refunds.id,
        orderId: refunds.orderId,
        orderNumber: orders.number,
        customerEmail: orders.email,
        amount: refunds.amount,
        currency: orders.currency,
        status: refunds.status,
        method: refunds.method,
        reference: refunds.reference,
        reason: refunds.reason,
        provider: paymentIntents.provider,
        initiatedBy: refunds.initiatedBy,
        createdAt: refunds.createdAt,
        completedAt: refunds.completedAt,
        failureReason: refunds.failureReason,
        reasonCategory: refunds.reasonCategory,
        bankReference: refunds.bankReference,
        approvedAt: refunds.approvedAt,
        // Everything paid or promised on the same order, for the approval limit.
        orderRefunds: sql<string>`(select coalesce(sum(r.amount), 0) from refunds r where r.tenant_id = ${refunds.tenantId} and r.order_id = ${refunds.orderId} and r.status in ('pending', 'processing', 'succeeded'))`,
      })
      .from(refunds)
      .innerJoin(orders, onOrder)
      .leftJoin(paymentIntents, and(eq(paymentIntents.tenantId, refunds.tenantId), eq(paymentIntents.id, refunds.intentId)))
      .where(where)
      .orderBy(desc(refunds.createdAt), desc(refunds.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const limit = await approvalLimit(tx, ctx.tenantId);
    return {
      items: rows.map(({ approvedAt, orderRefunds, ...r }) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
        awaitingApproval: r.status === "pending" && !approvedAt && isOverLimit(limit, r.currency, Number(orderRefunds)),
      })),
      canApprove: isStoreAdmin(ctx),
      total: count?.total ?? 0,
      page,
      pageSize,
    };
  });
}

// ---- Lifecycle (ADR-055) ------------------------------------------------------------------------------------------

/** Statuses that use up the refundable amount: money paid back or promised. */
const OPEN_OR_DONE = ["pending", "processing", "succeeded"];
const PAID_INTENT = ["captured", "partially_refunded", "cod_collected"];
export const OFFLINE_REFUND_METHODS = ["upi", "bank_transfer", "cash", "other"] as const;
export type OfflineRefundMethod = (typeof OFFLINE_REFUND_METHODS)[number];
export const REFUND_REASON_CATEGORIES = ["customer_request", "damaged_or_wrong", "not_delivered", "order_cancelled", "return", "other"] as const;
export type RefundReasonCategory = (typeof REFUND_REASON_CATEGORIES)[number];

/** Test seams for the provider call (the real gateways are never reached from tests). */
export interface RefundDeps {
  /** A stand-in for Razorpay's client. */
  razorpayClient?: unknown;
  fetchFn?: typeof fetch | undefined;
}

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];
type RefundRow = typeof schema.refunds.$inferSelect;
type IntentRow = typeof schema.paymentIntents.$inferSelect;
interface Gateway {
  provider: "razorpay" | "stripe";
  providerPaymentId: string;
}
/** A refund written inside a caller's transaction, to be finished after it commits. */
export interface OpenedRefund {
  refund: RefundRow;
  gateway: Gateway | null;
  succeeded: boolean;
}

const bad = (message: string) => new Error(`Bad Request: ${message}`);
const gatewayName = (provider: string) => (provider === "stripe" ? "Stripe" : "Razorpay");
const mineWhere = (tenantId: string, refundId: string) => and(eq(schema.refunds.tenantId, tenantId), eq(schema.refunds.id, refundId));

async function audit(tx: Tx, ctx: TenantContext, action: string, refund: RefundRow, diff: Record<string, unknown> = {}) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    action,
    targetType: "order",
    targetId: refund.orderId,
    diff: { refundId: refund.id, amount: refund.amount, ...diff },
  });
}

// ---- Admin approval of large refunds -----------------------------------------------------------------------------

async function approvalLimit(tx: Tx, tenantId: string) {
  const [tenant] = await tx.select({ currency: schema.tenants.currency }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  const [settings] = await tx.select({ orderSettings: schema.storeSettings.orderSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
  const currency = tenant?.currency ?? "INR";
  return { currency, above: parseRefundApprovalLimit(settings?.orderSettings, currency) };
}

/** The total counts every refund on the order, so splitting one does not get round the limit. */
function isOverLimit(limit: { currency: string; above: number }, orderCurrency: string, orderTotal: number): boolean {
  if (limit.above <= 0) return false;
  // The limit is in the store's currency; an order in another one cannot be compared, so an admin looks at it.
  return orderCurrency !== limit.currency || orderTotal > limit.above;
}

async function orderRefundTotal(tx: Tx, tenantId: string, orderId: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${schema.refunds.amount}), 0)` })
    .from(schema.refunds)
    .where(and(eq(schema.refunds.tenantId, tenantId), eq(schema.refunds.orderId, orderId), inArray(schema.refunds.status, OPEN_OR_DONE)));
  return Number(row?.total ?? 0);
}

/** Money may not leave on a large refund until a store admin has approved it (an admin's own action is the approval). */
async function assertApproved(tx: Tx, ctx: TenantContext, refund: RefundRow) {
  if (isStoreAdmin(ctx) || refund.approvedAt) return;
  const [order] = await tx.select({ currency: schema.orders.currency }).from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, refund.orderId))).limit(1);
  if (isOverLimit(await approvalLimit(tx, ctx.tenantId), order?.currency ?? "INR", await orderRefundTotal(tx, ctx.tenantId, refund.orderId))) {
    throw new Error("Forbidden: This refund is above the store's approval limit. A store admin has to approve it first.");
  }
}

export async function approveRefund(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "orders.refund");
  if (!isStoreAdmin(ctx)) throw new Error("Forbidden: Only a store admin can approve a refund");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, input.id, "pending");
    if (locked.approvedAt) return;
    await tx.update(schema.refunds).set({ approvedAt: new Date(), updatedAt: new Date() }).where(mineWhere(ctx.tenantId, locked.id));
    await audit(tx, ctx, "refund.approved", locked);
  });
  return { success: true };
}

/** Locks the order so two refunds cannot both pass the limit check. */
async function lockOrder(tx: Tx, ctx: TenantContext, orderId: string) {
  const [order] = await tx
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, orderId)))
    .limit(1)
    .for("update");
  if (!order) throw new Error("Order not found");
  return order;
}

async function lockRefund(tx: Tx, ctx: TenantContext, refundId: string, expected: RefundStatus): Promise<RefundRow> {
  const mine = mineWhere(ctx.tenantId, refundId);
  const [found] = await tx.select({ orderId: schema.refunds.orderId }).from(schema.refunds).where(mine).limit(1);
  if (!found) throw new Error("Refund not found");
  await lockOrder(tx, ctx, found.orderId);
  const [refund] = await tx.select().from(schema.refunds).where(mine).limit(1).for("update");
  if (!refund || refund.status !== expected) throw bad(`This refund is no longer ${expected}. Reload and check its status.`);
  return refund;
}

/** The online payment behind an intent, when it can be refunded through Razorpay or Stripe. */
async function gatewayFor(tx: Tx, tenantId: string, intent: IntentRow | null): Promise<Gateway | null> {
  if (!intent || (intent.provider !== "razorpay" && intent.provider !== "stripe") || intent.status === "cod_collected") return null;
  const { paymentAttempts } = schema;
  const [attempt] = await tx
    .select({ providerPaymentId: paymentAttempts.providerPaymentId })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.tenantId, tenantId), eq(paymentAttempts.intentId, intent.id), eq(paymentAttempts.status, "captured")))
    .orderBy(desc(paymentAttempts.createdAt))
    .limit(1);
  return attempt?.providerPaymentId ? { provider: intent.provider, providerPaymentId: attempt.providerPaymentId } : null;
}

/** The only place a refund becomes succeeded: the payment status moves here, never earlier. */
async function complete(rt: Runtime, ctx: TenantContext, tx: Tx, refund: RefundRow, patch: Partial<typeof schema.refunds.$inferInsert>) {
  const { refunds, paymentIntents } = schema;
  if (refund.intentId) {
    const [intent] = await tx
      .select()
      .from(paymentIntents)
      .where(and(eq(paymentIntents.tenantId, ctx.tenantId), eq(paymentIntents.id, refund.intentId)))
      .limit(1)
      .for("update");
    // An intent already marked refunded has nothing left to move.
    if (intent && PAID_INTENT.includes(intent.status)) {
      const [done] = await tx
        .select({ total: sql<string>`coalesce(sum(${refunds.amount}), 0)` })
        .from(refunds)
        .where(and(eq(refunds.tenantId, ctx.tenantId), eq(refunds.intentId, intent.id), eq(refunds.status, "succeeded")));
      const full = Number(done?.total ?? 0) + refund.amount >= Number(intent.amount);
      await transitionOrder(
        { ...rt, _db: { db: tx } } as unknown as Runtime,
        ctx,
        refund.orderId,
        { type: full ? "payment.refund" : "payment.partial_refund", intentId: intent.id, amount: refund.amount, reason: refund.reason ?? "Refund" },
        tx,
      );
      // A fully refunded order no longer owns its downloads (ADR-060). A partial refund leaves access; staff can revoke by hand.
      if (full) await revokeDigitalForOrder(tx, ctx.tenantId, refund.orderId, "refund");
      if (full) await releaseOrderBookings(tx, ctx.tenantId, refund.orderId, "order");
    }
  }
  const now = new Date();
  await tx
    .update(refunds)
    .set({ ...patch, status: "succeeded", completedAt: patch.completedAt ?? now, failureReason: null, updatedAt: now })
    .where(mineWhere(ctx.tenantId, refund.id));
}

async function emailShopper(rt: Runtime, tenantId: string, refund: RefundRow, key: string) {
  await rt._jobs?.send(QUEUE_NAMES.REFUND_PROCESSED, { tenantId, orderId: refund.orderId, refundId: key, refundAmount: refund.amount });
}

/** After commit: the ledger and the shopper's email. */
async function announce(rt: Runtime, ctx: TenantContext, refund: RefundRow) {
  if (!rt._jobs) return;
  await rt._jobs.send(QUEUE_NAMES.FINANCE_POST, { tenantId: ctx.tenantId, kind: "refund", id: refund.id });
  await emailShopper(rt, ctx.tenantId, refund, refund.id);
}

/** A definite "no" from the gateway. Anything else (timeouts, 5xx, rate limits) may still have moved the money. */
function isRefusal(err: unknown): boolean {
  const e = err as { status?: unknown; statusCode?: unknown } | null;
  const status = Number(e?.status ?? e?.statusCode);
  return status >= 400 && status < 500 && status !== 409 && status !== 429;
}

function gatewayMessage(err: unknown): string {
  const e = err as { message?: string; error?: { description?: string } } | null;
  return (e?.error?.description ?? e?.message ?? "no details").slice(0, 160);
}

async function provider(db: Db, tenantId: string, name: "razorpay" | "stripe", deps: RefundDeps) {
  const creds = await getTenantPaymentSecrets(db, tenantId, name);
  return name === "razorpay"
    ? new RazorpayProvider({ keyId: creds.keyId, keySecret: creds.keySecret, client: deps.razorpayClient as never })
    : new StripeProvider({ secretKey: creds.keySecret, fetchFn: deps.fetchFn });
}

/** Calls the gateway for a row already committed as processing, and records the answer. */
async function sendToGateway(rt: Runtime, ctx: TenantContext, refund: RefundRow, gateway: Gateway, deps: RefundDeps): Promise<RefundStatus> {
  const db = rt._db.db;
  const { refunds } = schema;
  const name = gatewayName(gateway.provider);
  const mine = mineWhere(ctx.tenantId, refund.id);
  const fail = async (message: string) => {
    await withTenant(db, ctx.tenantId, async (tx) => {
      await tx.update(refunds).set({ status: "failed", failureReason: message, updatedAt: new Date() }).where(mine);
      await audit(tx, ctx, "refund.failed", refund, { message });
    });
    return bad(`${name} could not refund this payment (${message}). No money was sent; the attempt is in the refund log.`);
  };

  let result;
  try {
    const client = await provider(db, ctx.tenantId, gateway.provider, deps);
    // The refund id is part of the reference so two equal partial refunds do not share Stripe's idempotency key.
    const pay = { intentId: `${refund.intentId}-${refund.id}`, providerPaymentId: gateway.providerPaymentId };
    result = await client.refund({ tenantId: ctx.tenantId }, pay, refund.amount, refund.reason ?? "customer_requested");
  } catch (err) {
    if (isRefusal(err)) throw await fail(gatewayMessage(err));
    const message = `No clear answer from ${name}: ${gatewayMessage(err)}`;
    await withTenant(db, ctx.tenantId, async (tx) => {
      await tx.update(refunds).set({ failureReason: message, updatedAt: new Date() }).where(mine);
      await audit(tx, ctx, "refund.unclear", refund, { message });
    });
    return "processing";
  }
  if (result.status === "failed") throw await fail("the gateway reported the refund as failed");

  const ids = { providerRefundId: result.providerRefundId, reference: result.providerRefundId };
  if (result.status !== "processed") {
    await withTenant(db, ctx.tenantId, async (tx) => {
      await tx.update(refunds).set({ ...ids, updatedAt: new Date() }).where(mine);
      await audit(tx, ctx, "refund.accepted", refund, ids);
    });
    return "processing";
  }
  await withTenant(db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, refund.id, "processing");
    await complete(rt, ctx, tx, locked, ids);
    await audit(tx, ctx, "refund.succeeded", locked, ids);
  });
  await announce(rt, ctx, refund);
  return "succeeded";
}

/**
 * Starts a refund from the order screen. An online Razorpay or Stripe payment is sent back through the gateway with the
 * store's own keys: the row is committed as processing first, so money can never leave without a record. Everything
 * else is recorded as pending until staff mark it paid.
 */
export async function refundAdminOrder(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; amount: number; reason?: string | undefined; reasonCategory?: RefundReasonCategory | undefined },
  deps: RefundDeps = {},
): Promise<{ success: boolean; refundId: string; status: RefundStatus }> {
  assertPermission(ctx, "orders.refund");
  const db = rt._db.db;
  const { refunds, paymentIntents } = schema;
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw bad("Enter an amount greater than zero.");

  const created = await withTenant(db, ctx.tenantId, async (tx) => {
    const order = await lockOrder(tx, ctx, input.id);
    const intents = await tx
      .select()
      .from(paymentIntents)
      .where(and(eq(paymentIntents.tenantId, ctx.tenantId), eq(paymentIntents.orderId, input.id)));
    let intent = intents.find((i) => PAID_INTENT.includes(i.status));
    if (!intent) {
      if (intents.some((i) => i.status === "refunded")) throw bad("This order is already fully refunded.");
      if (!["paid", "captured", "partially_refunded", "cod_collected"].includes(order.paymentStatus)) throw bad("Nothing has been paid on this order yet.");
      [intent] = await tx
        .insert(paymentIntents)
        .values({ tenantId: ctx.tenantId, orderId: input.id, amount: order.grandTotal, currency: order.currency, provider: "manual", status: "captured" })
        .returning();
      if (!intent) throw new Error("Failed to create payment intent for refund");
    }

    const existing = await tx
      .select({ amount: refunds.amount, status: refunds.status })
      .from(refunds)
      .where(and(eq(refunds.tenantId, ctx.tenantId), eq(refunds.orderId, input.id), inArray(refunds.status, OPEN_OR_DONE)));
    const left = Number(intent.amount) - existing.reduce((sum, r) => sum + Number(r.amount), 0);
    if (input.amount > left) throw bad(`Only ${(Math.max(0, left) / 100).toFixed(2)} ${order.currency} is left to refund (refunds not yet paid out count too).`);

    const total = existing.reduce((sum, r) => sum + Number(r.amount), 0) + input.amount;
    const held = !isStoreAdmin(ctx) && isOverLimit(await approvalLimit(tx, ctx.tenantId), order.currency, total);
    // A held refund waits as pending: nothing reaches the gateway before an admin approves.
    const gateway = held ? null : await gatewayFor(tx, ctx.tenantId, intent);
    if (gateway && existing.some((r) => r.status === "processing")) throw bad("A refund for this order is still processing. Wait for it to finish first.");

    const [refund] = await tx
      .insert(refunds)
      .values({
        tenantId: ctx.tenantId,
        orderId: input.id,
        intentId: intent.id,
        amount: input.amount,
        status: gateway ? "processing" : "pending",
        method: gateway ? "original_payment_method" : null,
        reason: input.reason ?? "Admin initiated refund",
        reasonCategory: input.reasonCategory ?? (/^Return /.test(input.reason ?? "") ? "return" : null),
        approvedAt: isStoreAdmin(ctx) ? new Date() : null,
      })
      .returning();
    if (!refund) throw new Error("Failed to insert refund record");
    await audit(tx, ctx, "refund.created", refund, { status: refund.status, ...(held ? { awaitingApproval: true } : {}) });
    return { refund, gateway };
  });

  const { refund, gateway } = created;
  if (!gateway) return { success: true, refundId: refund.id, status: "pending" };
  return { success: true, refundId: refund.id, status: await sendToGateway(rt, ctx, refund, gateway, deps) };
}

/**
 * The return flow's refund, written inside the return's own transaction (the caller has already checked the permission
 * and the limit). "Original payment method" on an online payment goes through the gateway; otherwise the refund is
 * succeeded when staff say the money is handed over, and pending when they do not.
 */
export async function openReturnRefund(
  rt: Runtime,
  ctx: TenantContext,
  tx: Tx,
  input: { orderId: string; intent: IntentRow | null; amount: number; reason: string; method?: string | undefined; reference?: string | undefined; paid: boolean },
): Promise<OpenedRefund> {
  const [order] = await tx.select({ currency: schema.orders.currency }).from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.orderId))).limit(1);
  const total = (await orderRefundTotal(tx, ctx.tenantId, input.orderId)) + input.amount;
  const held = !isStoreAdmin(ctx) && isOverLimit(await approvalLimit(tx, ctx.tenantId), order?.currency ?? "INR", total);
  const gateway = !held && input.method === "original_payment_method" ? await gatewayFor(tx, ctx.tenantId, input.intent) : null;
  const [refund] = await tx
    .insert(schema.refunds)
    .values({
      tenantId: ctx.tenantId,
      orderId: input.orderId,
      intentId: input.intent?.id ?? null,
      amount: input.amount,
      status: gateway ? "processing" : "pending",
      method: input.method ?? null,
      reference: input.reference?.trim() || null,
      reason: input.reason,
      reasonCategory: "return",
      approvedAt: isStoreAdmin(ctx) ? new Date() : null,
    })
    .returning();
  if (!refund) throw new Error("Failed to insert refund record");
  await audit(tx, ctx, "refund.created", refund, { status: refund.status, ...(held ? { awaitingApproval: true } : {}) });
  const succeeded = !held && !gateway && input.paid;
  if (succeeded) {
    await complete(rt, ctx, tx, refund, {});
    await audit(tx, ctx, "refund.succeeded", refund, { method: refund.method, reference: refund.reference });
  }
  return { refund, gateway, succeeded };
}

export async function finishReturnRefund(rt: Runtime, ctx: TenantContext, opened: OpenedRefund, deps: RefundDeps = {}) {
  if (opened.gateway) await sendToGateway(rt, ctx, opened.refund, opened.gateway, deps);
  else if (opened.succeeded) await announce(rt, ctx, opened.refund);
}

/** Sends a pending refund (for example from a cancelled order) back through the gateway. */
export async function sendPendingRefund(rt: Runtime, ctx: TenantContext, input: { id: string }, deps: RefundDeps = {}) {
  assertPermission(ctx, "orders.refund");
  const { refunds, paymentIntents } = schema;
  const opened = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, input.id, "pending");
    await assertApproved(tx, ctx, locked);
    const [intent] = locked.intentId
      ? await tx.select().from(paymentIntents).where(and(eq(paymentIntents.tenantId, ctx.tenantId), eq(paymentIntents.id, locked.intentId))).limit(1)
      : [];
    const gateway = await gatewayFor(tx, ctx.tenantId, intent ?? null);
    if (!gateway) throw bad("This refund has no online payment to send back. Pay it by hand, then mark it as paid.");
    const [busy] = await tx
      .select({ id: refunds.id })
      .from(refunds)
      .where(and(eq(refunds.tenantId, ctx.tenantId), eq(refunds.orderId, locked.orderId), eq(refunds.status, "processing")))
      .limit(1);
    if (busy) throw bad("A refund for this order is still processing. Wait for it to finish first.");
    await tx.update(refunds).set({ status: "processing", method: "original_payment_method", updatedAt: new Date() }).where(mineWhere(ctx.tenantId, locked.id));
    await audit(tx, ctx, "refund.sent", locked);
    return { refund: locked, gateway };
  });
  return { success: true, status: await sendToGateway(rt, ctx, opened.refund, opened.gateway, deps) };
}

/** Records that a pending refund was paid out by hand. The transaction id is optional and can be added later. */
export async function markRefundPaid(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; method: OfflineRefundMethod; reference?: string | undefined; paidOn?: string | undefined },
) {
  assertPermission(ctx, "orders.refund");
  const reference = input.reference?.trim() || null;
  const paidAt = input.paidOn ? new Date(`${input.paidOn}T00:00:00Z`) : new Date();
  if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > Date.now() + 86_400_000) throw bad("Enter a payment date that is not in the future.");

  const refund = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, input.id, "pending");
    await assertApproved(tx, ctx, locked);
    await complete(rt, ctx, tx, locked, { method: input.method, reference, completedAt: paidAt });
    await audit(tx, ctx, "refund.succeeded", locked, { method: input.method, reference });
    return locked;
  });
  await announce(rt, ctx, refund);
  return { success: true };
}

/** Settles a gateway refund by hand, after staff checked it in the gateway's own dashboard. */
export async function resolveProcessingRefund(rt: Runtime, ctx: TenantContext, input: { id: string; outcome: "succeeded" | "failed" }) {
  assertPermission(ctx, "orders.refund");
  const refund = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, input.id, "processing");
    if (input.outcome === "succeeded") await complete(rt, ctx, tx, locked, {});
    else await tx.update(schema.refunds).set({ status: "failed", failureReason: "Marked as failed by staff", updatedAt: new Date() }).where(mineWhere(ctx.tenantId, locked.id));
    await audit(tx, ctx, `refund.${input.outcome}`, locked, { manual: true });
    return locked;
  });
  if (input.outcome === "succeeded") await announce(rt, ctx, refund);
  return { success: true };
}

/** Drops a refund that has not been paid out. */
export async function cancelPendingRefund(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "orders.refund");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, input.id, "pending");
    await tx.update(schema.refunds).set({ status: "cancelled", updatedAt: new Date() }).where(mineWhere(ctx.tenantId, locked.id));
    await audit(tx, ctx, "refund.cancelled", locked);
  });
  return { success: true };
}

async function findRefund(tx: Tx, tenantId: string, id: string): Promise<RefundRow> {
  const [refund] = await tx.select().from(schema.refunds).where(mineWhere(tenantId, id)).limit(1);
  if (!refund) throw new Error("Refund not found");
  return refund;
}

/** Adds or corrects the transaction id, for money handled outside the website (QR code, bank app and so on). */
export async function updateRefundReference(rt: Runtime, ctx: TenantContext, input: { id: string; reference: string }) {
  assertPermission(ctx, "orders.refund");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const refund = await findRefund(tx, ctx.tenantId, input.id);
    // A gateway refund's reference is the gateway's own id.
    if (refund.providerRefundId) throw bad("This reference comes from the payment gateway and cannot be changed.");
    const reference = input.reference.trim() || null;
    await tx.update(schema.refunds).set({ reference, updatedAt: new Date() }).where(mineWhere(ctx.tenantId, refund.id));
    await audit(tx, ctx, "refund.reference", refund, { from: refund.reference, reference });
  });
  return { success: true };
}

export async function addRefundNote(rt: Runtime, ctx: TenantContext, input: { id: string; note: string }) {
  assertPermission(ctx, "orders.refund");
  const note = input.note.trim();
  if (!note) throw bad("Write a note first.");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await audit(tx, ctx, "refund.note", await findRefund(tx, ctx.tenantId, input.id), { note: note.slice(0, 500) });
  });
  return { success: true };
}

export async function resendRefundEmail(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "orders.refund");
  const refund = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const found = await findRefund(tx, ctx.tenantId, input.id);
    if (found.status !== "succeeded") throw bad("The email can be sent once the refund has succeeded.");
    await audit(tx, ctx, "refund.email_requested", found);
    return found;
  });
  // A new key, so the one-email-per-refund guard does not swallow a deliberate resend.
  await emailShopper(rt, ctx.tenantId, refund, `${refund.id}_resend_${Date.now()}`);
  return { success: true };
}

// ---- Gateway status (webhooks and "Check status") ------------------------------------------------------------------

export interface GatewayRefundNews {
  providerRefundId: string;
  status: "processed" | "pending" | "failed";
  bankReference?: string | undefined;
}

/** Reads a refund out of a verified Razorpay or Stripe webhook, or null for any other event. */
export function gatewayRefundNews(providerName: string, payload: Record<string, unknown>): GatewayRefundNews | null {
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  if (providerName === "razorpay" && str(payload.event)?.startsWith("refund.")) {
    const entity = obj(obj(obj(payload.payload).refund).entity);
    const id = str(entity.id);
    if (!id) return null;
    const bank = obj(entity.acquirer_data);
    const status = payload.event === "refund.failed" ? "failed" : payload.event === "refund.processed" || entity.status === "processed" ? "processed" : "pending";
    return { providerRefundId: id, status, bankReference: str(bank.arn) ?? str(bank.rrn) };
  }
  if (providerName === "stripe") {
    const entity = obj(obj(payload.data).object);
    const id = str(entity.id);
    if (entity.object !== "refund" || !id) return null;
    const status = entity.status === "succeeded" ? "processed" : entity.status === "failed" || entity.status === "canceled" ? "failed" : "pending";
    return { providerRefundId: id, status };
  }
  return null;
}

/** Applies what the gateway says to our processing refund. Unknown ids and settled refunds are left alone. */
export async function applyGatewayRefund(db: Db, tenantId: string, news: GatewayRefundNews, jobs?: { send(queue: string, data: object): Promise<unknown> }): Promise<void> {
  const rt = { service: "worker", _db: { db }, _jobs: jobs } as unknown as Runtime;
  const ctx: TenantContext = { tenantId, storeStatus: "live", actor: { type: "system" }, roles: [], permissions: [], requestId: "refund-gateway" };
  const { refunds } = schema;
  const done = await withTenant(db, tenantId, async (tx) => {
    const [found] = await tx
      .select()
      .from(refunds)
      .where(and(eq(refunds.tenantId, tenantId), eq(refunds.providerRefundId, news.providerRefundId)))
      .limit(1);
    if (!found) return null;
    if (news.bankReference && news.bankReference !== found.bankReference) {
      await tx.update(refunds).set({ bankReference: news.bankReference, updatedAt: new Date() }).where(mineWhere(tenantId, found.id));
    }
    if (found.status !== "processing" || news.status === "pending") return null;
    const locked = await lockRefund(tx, ctx, found.id, "processing");
    if (news.status === "failed") {
      await tx.update(refunds).set({ status: "failed", failureReason: "The gateway reported the refund as failed", updatedAt: new Date() }).where(mineWhere(tenantId, locked.id));
      await audit(tx, ctx, "refund.failed", locked, { gateway: true });
      return null;
    }
    await complete(rt, ctx, tx, locked, {});
    await audit(tx, ctx, "refund.succeeded", locked, { gateway: true });
    return locked;
  });
  if (done) await announce(rt, ctx, done);
}

/** Asks the gateway about a refund now. */
export async function checkRefundStatus(rt: Runtime, ctx: TenantContext, input: { id: string }, deps: RefundDeps = {}) {
  assertPermission(ctx, "orders.refund");
  const db = rt._db.db;
  const { refunds, paymentIntents } = schema;
  const found = await withTenant(db, ctx.tenantId, async (tx) => {
    const refund = await findRefund(tx, ctx.tenantId, input.id);
    const [intent] = refund.intentId
      ? await tx.select({ provider: paymentIntents.provider }).from(paymentIntents).where(and(eq(paymentIntents.tenantId, ctx.tenantId), eq(paymentIntents.id, refund.intentId))).limit(1)
      : [];
    return { providerRefundId: refund.providerRefundId, provider: intent?.provider };
  });
  if (!found.providerRefundId || (found.provider !== "razorpay" && found.provider !== "stripe")) {
    throw bad("The gateway gave no refund id for this one. Check its dashboard, then mark the result yourself.");
  }
  let answer;
  try {
    answer = await (await provider(db, ctx.tenantId, found.provider, deps)).getRefund(found.providerRefundId);
  } catch (err) {
    throw bad(`${gatewayName(found.provider)} did not answer (${gatewayMessage(err)}). Try again later.`);
  }
  await applyGatewayRefund(db, ctx.tenantId, { providerRefundId: found.providerRefundId, ...answer }, rt._jobs);
  const status = await withTenant(db, ctx.tenantId, async (tx) => (await tx.select({ status: refunds.status }).from(refunds).where(mineWhere(ctx.tenantId, input.id)))[0]?.status);
  return { success: true, status: (status ?? "processing") as RefundStatus };
}

// ---- Reading ---------------------------------------------------------------------------------------------------------

/** Everything about one refund: the money trail, who did what and when. */
export async function getAdminRefund(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "orders.read");
  const { refunds, orders, paymentIntents, paymentAttempts, auditLogs, orderEvents, emailLog, users } = schema;

  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const refund = await findRefund(tx, ctx.tenantId, input.id);
    const [order] = await tx.select().from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.id, refund.orderId)));
    if (!order) throw new Error("Order not found");
    const [intent] = refund.intentId
      ? await tx.select().from(paymentIntents).where(and(eq(paymentIntents.tenantId, ctx.tenantId), eq(paymentIntents.id, refund.intentId))).limit(1)
      : [];
    const gateway = await gatewayFor(tx, ctx.tenantId, intent ?? null);
    const [attempt] = intent
      ? await tx
          .select({ providerPaymentId: paymentAttempts.providerPaymentId })
          .from(paymentAttempts)
          .where(and(eq(paymentAttempts.tenantId, ctx.tenantId), eq(paymentAttempts.intentId, intent.id), eq(paymentAttempts.status, "captured")))
          .orderBy(desc(paymentAttempts.createdAt))
          .limit(1)
      : [];

    const logged = await tx
      .select({ at: auditLogs.createdAt, action: auditLogs.action, actorType: auditLogs.actorType, name: users.name, diff: auditLogs.diff })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(and(eq(auditLogs.tenantId, ctx.tenantId), eq(auditLogs.targetId, refund.orderId), like(auditLogs.action, "refund.%"), sql`${auditLogs.diff}->>'refundId' = ${refund.id}`))
      .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));

    const who = (actorType: string, name: string | null) => name ?? (actorType === "system" ? "Automatic" : actorType === "platform_support" ? "Platform support" : "Staff");
    const timeline = logged.map((e) => {
      const diff = (e.diff ?? {}) as Record<string, unknown>;
      const detail = [diff["note"], diff["message"], diff["reference"]].find((v): v is string => typeof v === "string" && v.length > 0) ?? null;
      return { at: e.at.toISOString(), action: e.action.slice("refund.".length), by: who(e.actorType, e.name), detail };
    });

    // Refunds made before the audit trail existed: the order's own history may name the person.
    if (!timeline.some((e) => e.action === "created")) {
      const [event] = await tx
        .select({ actorType: orderEvents.actorType, name: users.name })
        .from(orderEvents)
        .leftJoin(users, sql`${users.id}::text = ${orderEvents.actorId}::text`)
        .where(
          and(
            eq(orderEvents.tenantId, ctx.tenantId),
            eq(orderEvents.orderId, refund.orderId),
            inArray(orderEvents.type, ["payment.refund", "payment.partial_refund", "return.refund", "order.cancel"]),
            sql`abs(extract(epoch from (${orderEvents.createdAt} - ${refund.createdAt.toISOString()}::timestamptz))) < 10`,
          ),
        )
        .limit(1);
      timeline.unshift({ at: refund.createdAt.toISOString(), action: "created", by: event ? who(event.actorType, event.name) : refund.initiatedBy === "system" ? "Automatic" : "Not recorded", detail: null });
    }

    const emails = await tx
      .select({ at: emailLog.createdAt, status: emailLog.status })
      .from(emailLog)
      .where(and(eq(emailLog.tenantId, ctx.tenantId), like(emailLog.eventRef, `refund_${refund.orderId}_${refund.id}%`)));
    for (const mail of emails) timeline.push({ at: mail.at.toISOString(), action: "email", by: "Automatic", detail: `Customer email ${mail.status}` });
    timeline.sort((a, b) => a.at.localeCompare(b.at));

    const all = await tx.select({ amount: refunds.amount, status: refunds.status }).from(refunds).where(and(eq(refunds.tenantId, ctx.tenantId), eq(refunds.orderId, order.id)));
    const sum = (statuses: string[]) => all.filter((r) => statuses.includes(r.status)).reduce((t, r) => t + Number(r.amount), 0);
    const paid = Number(intent?.amount ?? order.grandTotal);

    return {
      id: refund.id,
      amount: Number(refund.amount),
      currency: order.currency,
      status: refund.status,
      method: refund.method,
      reference: refund.reference,
      bankReference: refund.bankReference,
      reason: refund.reason,
      reasonCategory: refund.reasonCategory,
      failureReason: refund.failureReason,
      createdAt: refund.createdAt.toISOString(),
      completedAt: refund.completedAt?.toISOString() ?? null,
      provider: intent?.provider ?? null,
      providerPaymentId: attempt?.providerPaymentId ?? null,
      providerRefundId: refund.providerRefundId,
      canSendToGateway: refund.status === "pending" && gateway !== null,
      awaitingApproval: refund.status === "pending" && !refund.approvedAt && isOverLimit(await approvalLimit(tx, ctx.tenantId), order.currency, sum(OPEN_OR_DONE)),
      canApprove: isStoreAdmin(ctx),
      order: {
        id: order.id,
        number: order.number,
        email: order.email,
        paymentStatus: order.paymentStatus,
        status: order.status,
        paid,
        refunded: sum(["succeeded"]),
        open: sum(["pending", "processing"]),
        left: Math.max(0, paid - sum(OPEN_OR_DONE)),
      },
      timeline,
    };
  });
}

/** Totals for the top of the refund list, per currency. */
export async function getAdminRefundSummary(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "orders.read");
  const { refunds, orders } = schema;
  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({
        currency: orders.currency,
        status: refunds.status,
        count: sql<number>`count(*)::int`,
        total: sql<string>`coalesce(sum(${refunds.amount}), 0)`,
        monthCount: sql<number>`(count(*) filter (where coalesce(${refunds.completedAt}, ${refunds.createdAt}) >= date_trunc('month', now())))::int`,
        monthTotal: sql<string>`coalesce(sum(${refunds.amount}) filter (where coalesce(${refunds.completedAt}, ${refunds.createdAt}) >= date_trunc('month', now())), 0)`,
      })
      .from(refunds)
      .innerJoin(orders, and(eq(orders.tenantId, refunds.tenantId), eq(orders.id, refunds.orderId)))
      .where(eq(refunds.tenantId, ctx.tenantId))
      .groupBy(orders.currency, refunds.status);
    return {
      items: rows.map((r) => ({ currency: r.currency, status: r.status, count: r.count, total: Number(r.total), monthCount: r.monthCount, monthTotal: Number(r.monthTotal) })),
    };
  });
}
