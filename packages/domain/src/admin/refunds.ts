import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { QUEUE_NAMES, schema, withTenant } from "@bs/db";
import { RazorpayProvider, StripeProvider } from "@bs/payments";
import { getTenantPaymentSecrets } from "../payments/credentials.ts";
import { transitionOrder } from "../orders/state-machine.ts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";

export const REFUND_STATUSES = ["pending", "processing", "succeeded", "failed", "cancelled"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export interface ListAdminRefundsInput {
  orderId?: string | undefined;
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
  const search = input.search?.trim();
  if (search) {
    const term = `%${search}%`;
    conditions.push(sql`(${orders.number} ILIKE ${term} OR ${orders.email} ILIKE ${term} OR ${refunds.reference} ILIKE ${term})`);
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
      })
      .from(refunds)
      .innerJoin(orders, onOrder)
      .leftJoin(paymentIntents, and(eq(paymentIntents.tenantId, refunds.tenantId), eq(paymentIntents.id, refunds.intentId)))
      .where(where)
      .orderBy(desc(refunds.createdAt), desc(refunds.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    return {
      items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), completedAt: r.completedAt?.toISOString() ?? null })),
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

/** Test seams for the provider call (the real gateways are never reached from tests). */
export interface RefundDeps {
  /** A stand-in for Razorpay's client. */
  razorpayClient?: unknown;
  fetchFn?: typeof fetch | undefined;
}

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];
type RefundRow = typeof schema.refunds.$inferSelect;

const bad = (message: string) => new Error(`Bad Request: ${message}`);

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
  const mine = and(eq(schema.refunds.tenantId, ctx.tenantId), eq(schema.refunds.id, refundId));
  const [found] = await tx.select({ orderId: schema.refunds.orderId }).from(schema.refunds).where(mine).limit(1);
  if (!found) throw new Error("Refund not found");
  await lockOrder(tx, ctx, found.orderId);
  const [refund] = await tx.select().from(schema.refunds).where(mine).limit(1).for("update");
  if (!refund || refund.status !== expected) throw bad(`This refund is no longer ${expected}. Reload and check its status.`);
  return refund;
}

/** The only place a refund from this service becomes succeeded: the payment status moves here, never earlier. */
async function complete(rt: Runtime, ctx: TenantContext, tx: Tx, refund: RefundRow, patch: Partial<typeof schema.refunds.$inferInsert>) {
  const { refunds, paymentIntents } = schema;
  if (refund.intentId) {
    const [intent] = await tx
      .select()
      .from(paymentIntents)
      .where(and(eq(paymentIntents.tenantId, ctx.tenantId), eq(paymentIntents.id, refund.intentId)))
      .limit(1)
      .for("update");
    // An intent already marked refunded (the order was cancelled meanwhile) has nothing left to move.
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
    }
  }
  const now = new Date();
  await tx
    .update(refunds)
    .set({ ...patch, status: "succeeded", completedAt: patch.completedAt ?? now, failureReason: null, updatedAt: now })
    .where(and(eq(refunds.tenantId, ctx.tenantId), eq(refunds.id, refund.id)));
}

/** After commit: the ledger and the shopper's email. */
async function announce(rt: Runtime, ctx: TenantContext, refund: RefundRow) {
  if (!rt._jobs) return;
  await rt._jobs.send(QUEUE_NAMES.FINANCE_POST, { tenantId: ctx.tenantId, kind: "refund", id: refund.id });
  await rt._jobs.send(QUEUE_NAMES.REFUND_PROCESSED, { tenantId: ctx.tenantId, orderId: refund.orderId, refundId: refund.id, refundAmount: refund.amount });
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

/**
 * Starts a refund from the order screen. An online Razorpay or Stripe payment is sent back through the gateway with the
 * store's own keys: the row is committed as processing first, so money can never leave without a record. Everything
 * else is recorded as pending until staff mark it paid.
 */
export async function refundAdminOrder(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; amount: number; reason?: string | undefined },
  deps: RefundDeps = {},
): Promise<{ success: boolean; refundId: string; status: RefundStatus }> {
  assertPermission(ctx, "orders.refund");
  const db = rt._db.db;
  const { refunds, paymentIntents, paymentAttempts } = schema;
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

    let gateway: { provider: "razorpay" | "stripe"; providerPaymentId: string } | null = null;
    if ((intent.provider === "razorpay" || intent.provider === "stripe") && intent.status !== "cod_collected") {
      const [attempt] = await tx
        .select({ providerPaymentId: paymentAttempts.providerPaymentId })
        .from(paymentAttempts)
        .where(and(eq(paymentAttempts.tenantId, ctx.tenantId), eq(paymentAttempts.intentId, intent.id), eq(paymentAttempts.status, "captured")))
        .orderBy(desc(paymentAttempts.createdAt))
        .limit(1);
      if (attempt?.providerPaymentId) gateway = { provider: intent.provider, providerPaymentId: attempt.providerPaymentId };
    }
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
      })
      .returning();
    if (!refund) throw new Error("Failed to insert refund record");
    await audit(tx, ctx, "refund.created", refund, { status: refund.status });
    return { refund, intentId: intent.id, gateway };
  });

  const { refund, gateway } = created;
  if (!gateway) return { success: true, refundId: refund.id, status: "pending" };

  const name = gateway.provider === "stripe" ? "Stripe" : "Razorpay";
  const mine = and(eq(refunds.tenantId, ctx.tenantId), eq(refunds.id, refund.id));
  const fail = async (message: string) => {
    await withTenant(db, ctx.tenantId, async (tx) => {
      await tx.update(refunds).set({ status: "failed", failureReason: message, updatedAt: new Date() }).where(mine);
      await audit(tx, ctx, "refund.failed", refund, { message });
    });
    return bad(`${name} could not refund this payment (${message}). No money was sent; the attempt is in the refund log.`);
  };

  let result;
  try {
    const creds = await getTenantPaymentSecrets(db, ctx.tenantId, gateway.provider);
    // The refund id is part of the reference so two equal partial refunds do not share Stripe's idempotency key.
    const pay = { intentId: `${created.intentId}-${refund.id}`, providerPaymentId: gateway.providerPaymentId };
    const reason = input.reason ?? "customer_requested";
    result =
      gateway.provider === "razorpay"
        ? await new RazorpayProvider({ keyId: creds.keyId, keySecret: creds.keySecret, client: deps.razorpayClient as never }).refund({ tenantId: ctx.tenantId }, pay, input.amount, reason)
        : await new StripeProvider({ secretKey: creds.keySecret, fetchFn: deps.fetchFn }).refund({ tenantId: ctx.tenantId }, pay, input.amount, reason);
  } catch (err) {
    if (isRefusal(err)) throw await fail(gatewayMessage(err));
    await withTenant(db, ctx.tenantId, (tx) => tx.update(refunds).set({ failureReason: `No clear answer from ${name}: ${gatewayMessage(err)}`, updatedAt: new Date() }).where(mine));
    return { success: true, refundId: refund.id, status: "processing" };
  }
  if (result.status === "failed") throw await fail("the gateway reported the refund as failed");

  const ids = { providerRefundId: result.providerRefundId, reference: result.providerRefundId };
  if (result.status !== "processed") {
    await withTenant(db, ctx.tenantId, (tx) => tx.update(refunds).set({ ...ids, updatedAt: new Date() }).where(mine));
    return { success: true, refundId: refund.id, status: "processing" };
  }
  await withTenant(db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, refund.id, "processing");
    await complete(rt, ctx, tx, locked, ids);
    await audit(tx, ctx, "refund.succeeded", locked, ids);
  });
  await announce(rt, ctx, refund);
  return { success: true, refundId: refund.id, status: "succeeded" };
}

/** Records that a pending refund was paid out by hand. */
export async function markRefundPaid(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; method: OfflineRefundMethod; reference?: string | undefined; paidOn?: string | undefined },
) {
  assertPermission(ctx, "orders.refund");
  const reference = input.reference?.trim() || null;
  if (input.method !== "cash" && !reference) throw bad("Enter the transaction reference.");
  const paidAt = input.paidOn ? new Date(`${input.paidOn}T00:00:00Z`) : new Date();
  if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > Date.now() + 86_400_000) throw bad("Enter a payment date that is not in the future.");

  const refund = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const locked = await lockRefund(tx, ctx, input.id, "pending");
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
    else {
      await tx
        .update(schema.refunds)
        .set({ status: "failed", failureReason: "Marked as failed by staff", updatedAt: new Date() })
        .where(and(eq(schema.refunds.tenantId, ctx.tenantId), eq(schema.refunds.id, locked.id)));
    }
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
    await tx
      .update(schema.refunds)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(and(eq(schema.refunds.tenantId, ctx.tenantId), eq(schema.refunds.id, locked.id)));
    await audit(tx, ctx, "refund.cancelled", locked);
  });
  return { success: true };
}
