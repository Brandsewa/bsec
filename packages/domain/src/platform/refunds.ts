import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";
import { cancelTenantSubscription, financialYearSeries, type SubscriptionBillingProvider } from "../saas/billing.ts";
import { platformRefundGateway, RefundRefusedError, type GatewayRefundAnswer, type GatewayRefundRequest, type RefundGateway } from "../saas/refund-gateways.ts";
import { dispatchNotification } from "../notifications/dispatcher.ts";
import type { BillingProviderId } from "./billing-settings.ts";

/**
 * Platform refunds (ADR-068): money the platform took from a store and gives back, whole or part, for any platform invoice
 * (plans today; recharges and paid apps later, which only have to raise a platform invoice to be refundable here).
 *
 * The invoice is never edited. A refund is written as `pending` before the gateway is called, so it counts against what is
 * left to refund even if the answer is lost; when the gateway confirms, it gets a GST credit note number. Owner only.
 */

export const REFUND_REASONS = ["duplicate_payment", "accidental_charge", "plan_change", "service_issue", "test_payment", "goodwill", "other"] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export type PlatformRefundStatus = "pending" | "processed" | "failed";

export interface RefundView {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  tenantId: string;
  storeName: string;
  amountPaise: number;
  currency: string;
  reason: RefundReason;
  note: string | null;
  method: "gateway" | "manual";
  reference: string | null;
  status: PlatformRefundStatus;
  failureReason: string | null;
  creditNoteNumber: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface RefundableInvoice {
  invoiceId: string;
  number: string;
  tenantId: string;
  storeName: string;
  issuedAt: string;
  amountPaise: number;
  currency: string;
  /** Pending and processed refunds together: what can no longer be refunded. */
  refundedPaise: number;
  gateway: BillingProviderId | null;
}

export interface PlatformRefundDeps {
  gateway?: RefundGateway | undefined;
  billing?: SubscriptionBillingProvider | undefined;
}

type Invoice = typeof schema.platformInvoices.$inferSelect;
type Refund = typeof schema.platformRefunds.$inferSelect;

async function staffRole(rt: Runtime, staffUserId: string, min: PlatformRole, action: string): Promise<void> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role as PlatformRole, min, action);
}

/** The gateway that took a payment; older invoices did not record it, so it is read from the payment id's shape. */
export function gatewayOfInvoice(inv: Pick<Invoice, "gateway" | "providerPaymentId">): BillingProviderId | null {
  if (inv.gateway === "razorpay" || inv.gateway === "cashfree" || inv.gateway === "paypal") return inv.gateway;
  const id = inv.providerPaymentId;
  if (!id || id.startsWith("trial:")) return null;
  if (id.startsWith("pay_")) return "razorpay";
  return /^\d+$/.test(id) ? "cashfree" : "paypal";
}

async function heldByInvoice(db: Db, invoiceIds: string[]): Promise<Map<string, number>> {
  if (invoiceIds.length === 0) return new Map();
  const rows = await db
    .select({ id: schema.platformRefunds.invoiceId, total: sql<string>`sum(${schema.platformRefunds.amountPaise})` })
    .from(schema.platformRefunds)
    .where(and(inArray(schema.platformRefunds.invoiceId, invoiceIds), sql`${schema.platformRefunds.status} <> 'failed'`))
    .groupBy(schema.platformRefunds.invoiceId);
  return new Map(rows.map((r) => [r.id, Number(r.total)]));
}

export async function listRefundableInvoices(rt: Runtime, staffUserId: string): Promise<RefundableInvoice[]> {
  await staffRole(rt, staffUserId, "platform_support", "viewing refunds");
  const db = rt._db.db;
  const rows = await db
    .select({ inv: schema.platformInvoices, name: schema.tenants.name })
    .from(schema.platformInvoices)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.platformInvoices.tenantId))
    .where(and(eq(schema.platformInvoices.status, "paid"), sql`${schema.platformInvoices.amountPaise} > 0`))
    .orderBy(desc(schema.platformInvoices.issuedAt))
    .limit(200);
  const held = await heldByInvoice(db, rows.map((r) => r.inv.id));
  return rows.map(({ inv, name }) => ({
    invoiceId: inv.id,
    number: inv.number,
    tenantId: inv.tenantId,
    storeName: name,
    issuedAt: inv.issuedAt.toISOString(),
    amountPaise: inv.amountPaise,
    currency: inv.currency,
    refundedPaise: held.get(inv.id) ?? 0,
    gateway: gatewayOfInvoice(inv),
  }));
}

export async function listRefunds(rt: Runtime, staffUserId: string): Promise<RefundView[]> {
  await staffRole(rt, staffUserId, "platform_support", "viewing refunds");
  const rows = await rt._db.db
    .select({ r: schema.platformRefunds, number: schema.platformInvoices.number, name: schema.tenants.name })
    .from(schema.platformRefunds)
    .innerJoin(schema.platformInvoices, eq(schema.platformInvoices.id, schema.platformRefunds.invoiceId))
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.platformRefunds.tenantId))
    .orderBy(desc(schema.platformRefunds.createdAt))
    .limit(200);
  return rows.map(({ r, number, name }) => view(r, number, name));
}

function view(r: Refund, invoiceNumber: string, storeName: string): RefundView {
  return {
    id: r.id,
    invoiceId: r.invoiceId,
    invoiceNumber,
    tenantId: r.tenantId,
    storeName,
    amountPaise: r.amountPaise,
    currency: r.currency,
    reason: r.reason as RefundReason,
    note: r.note,
    method: r.method as RefundView["method"],
    reference: r.reference,
    status: r.status as PlatformRefundStatus,
    failureReason: r.failureReason,
    creditNoteNumber: r.creditNoteNumber,
    createdAt: r.createdAt.toISOString(),
    processedAt: r.processedAt?.toISOString() ?? null,
  };
}

async function readView(db: Db, id: string): Promise<RefundView> {
  const [row] = await db
    .select({ r: schema.platformRefunds, number: schema.platformInvoices.number, name: schema.tenants.name })
    .from(schema.platformRefunds)
    .innerJoin(schema.platformInvoices, eq(schema.platformInvoices.id, schema.platformRefunds.invoiceId))
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.platformRefunds.tenantId))
    .where(eq(schema.platformRefunds.id, id))
    .limit(1);
  if (!row) throw new Error("Not Found: refund not found");
  return view(row.r, row.number, row.name);
}

/** Credit notes have their own gapless series per financial year: "BS-CN/26-27/00001". */
async function nextCreditNoteNumber(tx: Db, at: Date): Promise<string> {
  const fy = financialYearSeries(at);
  const res = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO platform_invoice_counters (series, last_number) VALUES (${`CN${fy}`}, 1)
    ON CONFLICT (series) DO UPDATE SET last_number = platform_invoice_counters.last_number + 1
    RETURNING last_number;
  `);
  const n = res.rows[0]?.last_number;
  if (!n) throw new Error("Failed to issue a credit note number");
  return `BS-CN/${fy}/${String(n).padStart(5, "0")}`;
}

/** Applies the gateway's answer. A refund that is already settled is never changed again. */
async function applyAnswer(rt: Runtime, refundId: string, answer: GatewayRefundAnswer): Promise<void> {
  const settled = await rt._db.db.transaction(async (tx) => {
    const [r] = await tx.select().from(schema.platformRefunds).where(eq(schema.platformRefunds.id, refundId)).for("update").limit(1);
    if (!r || r.status !== "pending") return null;
    const now = new Date();
    await tx
      .update(schema.platformRefunds)
      .set({
        gatewayRefundId: answer.gatewayRefundId ?? r.gatewayRefundId,
        status: answer.status,
        failureReason: answer.status === "failed" ? (answer.reason ?? "The payment provider could not complete the refund") : null,
        ...(answer.status === "processed" ? { processedAt: now, creditNoteNumber: await nextCreditNoteNumber(tx, now) } : {}),
      })
      .where(eq(schema.platformRefunds.id, refundId));
    return answer.status === "processed" ? r : null;
  });
  if (settled) await tellStore(rt, settled);
}

async function tellStore(rt: Runtime, r: Refund): Promise<void> {
  const amount = new Intl.NumberFormat(r.currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency: r.currency }).format(r.amountPaise / 100);
  const line = `We have refunded ${amount} to the payment method you used. Banks usually take 5 to 7 working days to show it. The credit note is under Plan and billing, Invoices.`;
  try {
    await dispatchNotification(rt._db.db, {
      eventKey: "billing_refunded",
      tenantId: r.tenantId,
      eventRef: `billing_refunded_${r.id}`,
      title: `Refund of ${amount}`,
      body: line,
      emailSubject: `Your refund of ${amount}`,
      emailLines: [line],
      link: "/settings/plan-and-billing",
      ctaLabel: "Plan and billing",
    });
  } catch (err) {
    console.error("[refunds] could not notify the store", { refundId: r.id, message: err instanceof Error ? err.message : String(err) });
  }
}

async function gatewayRequest(db: Db, r: Refund): Promise<{ req: GatewayRefundRequest; mode: string | null }> {
  const [inv] = await db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.id, r.invoiceId)).limit(1);
  if (!inv?.providerPaymentId) throw new RefundRefusedError("This invoice has no gateway payment");
  let subscriptionId = inv.gatewaySubscriptionId;
  if (!subscriptionId && inv.subscriptionId) {
    const [sub] = await db.select({ id: schema.subscriptions.providerSubscriptionId }).from(schema.subscriptions).where(eq(schema.subscriptions.id, inv.subscriptionId)).limit(1);
    subscriptionId = sub?.id ?? null;
  }
  return {
    mode: inv.gatewayMode,
    req: {
      refundId: r.id,
      gateway: r.gateway as BillingProviderId,
      paymentId: inv.providerPaymentId,
      subscriptionId,
      gatewayPaymentId: inv.gatewayPaymentId,
      amountMinor: r.amountPaise,
      currency: r.currency,
      gatewayRefundId: r.gatewayRefundId,
    },
  };
}

/**
 * Sends (or checks) one pending gateway refund. A clear refusal fails it; anything uncertain leaves it pending, to be checked
 * again with the same idempotency key.
 */
async function drive(rt: Runtime, refundId: string, deps: PlatformRefundDeps): Promise<void> {
  const db = rt._db.db;
  const [r] = await db.select().from(schema.platformRefunds).where(eq(schema.platformRefunds.id, refundId)).limit(1);
  if (!r || r.status !== "pending" || r.method !== "gateway") return;
  try {
    const { req, mode } = await gatewayRequest(db, r);
    const gateway = deps.gateway ?? platformRefundGateway(db, mode);
    const answer = req.gatewayRefundId ? await gateway.fetch(req) : await gateway.create(req);
    await applyAnswer(rt, refundId, answer);
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    if (err instanceof RefundRefusedError && !r.gatewayRefundId) await applyAnswer(rt, refundId, { status: "failed", gatewayRefundId: null, reason: message });
    else await db.update(schema.platformRefunds).set({ failureReason: `Not confirmed yet: ${message}` }).where(eq(schema.platformRefunds.id, refundId));
  }
}

export interface CreateRefundInput {
  invoiceId: string;
  amountPaise: number;
  reason: RefundReason;
  note?: string | undefined;
  method: "gateway" | "manual";
  /** Required for a manual refund: how it was paid back (bank reference, UPI id). */
  reference?: string | undefined;
  /** Also stop the store's automatic payment, so it is not charged again. */
  cancelSubscription?: boolean | undefined;
}

export async function createRefund(rt: Runtime, staffUserId: string, input: CreateRefundInput, meta?: AuditMeta, deps: PlatformRefundDeps = {}): Promise<RefundView & { subscriptionError: string | null }> {
  await staffRole(rt, staffUserId, "platform_owner", "refunding a payment");
  if (!REFUND_REASONS.includes(input.reason)) throw new Error("Bad Request: choose a reason");
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 100) throw new Error("Bad Request: the smallest refund is 1.00");
  if (input.method === "manual" && !input.reference?.trim()) throw new Error("Bad Request: enter the reference of the payment you made");

  const created = await rt._db.db.transaction(async (tx) => {
    // The lock makes two refunds of one invoice queue, so together they can never exceed it.
    const [inv] = await tx.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.id, input.invoiceId)).for("update").limit(1);
    if (!inv) throw new Error("Not Found: invoice not found");
    if (inv.status !== "paid" || inv.amountPaise <= 0) throw new Error("Bad Request: only a paid invoice can be refunded");
    const held = (await heldByInvoice(tx, [inv.id])).get(inv.id) ?? 0;
    const left = inv.amountPaise - held;
    if (input.amountPaise > left) throw new Error(left <= 0 ? "Conflict: this invoice is already fully refunded" : `Conflict: only ${(left / 100).toFixed(2)} is left to refund on this invoice`);
    const gateway = gatewayOfInvoice(inv);
    if (input.method === "gateway" && !gateway) throw new Error("Bad Request: this payment did not come through a gateway. Record a manual refund");
    // The tax share of this part; the last part takes the remainder so the parts add up to the invoice's tax exactly.
    const [done] = await tx
      .select({ tax: sql<string>`coalesce(sum(${schema.platformRefunds.taxPaise}), 0)` })
      .from(schema.platformRefunds)
      .where(and(eq(schema.platformRefunds.invoiceId, inv.id), sql`${schema.platformRefunds.status} <> 'failed'`));
    const taxPaise = input.amountPaise === left ? Math.max(0, inv.taxPaise - Number(done?.tax ?? 0)) : Math.round((input.amountPaise * inv.taxPaise) / inv.amountPaise);
    const [row] = await tx
      .insert(schema.platformRefunds)
      .values({
        invoiceId: inv.id,
        tenantId: inv.tenantId,
        amountPaise: input.amountPaise,
        taxPaise: Math.min(taxPaise, input.amountPaise),
        currency: inv.currency,
        reason: input.reason,
        note: input.note?.trim() || null,
        method: input.method,
        reference: input.reference?.trim() || null,
        gateway: input.method === "gateway" ? gateway : null,
        requestedBy: staffUserId,
      })
      .returning();
    if (!row) throw new Error("Failed to create the refund");
    await writePlatformAudit(tx, staffUserId, "billing.refund_requested", "invoice", inv.id, inv.tenantId, { refundId: row.id, number: inv.number, amountPaise: input.amountPaise, reason: input.reason, method: input.method }, meta);
    return row;
  });

  if (created.method === "manual") await applyAnswer(rt, created.id, { status: "processed", gatewayRefundId: null });
  else await drive(rt, created.id, deps);

  let subscriptionError: string | null = null;
  if (input.cancelSubscription) {
    try {
      await cancelTenantSubscription(rt, created.tenantId, deps.billing);
    } catch (err) {
      subscriptionError = err instanceof Error ? err.message : String(err);
    }
  }
  return { ...(await readView(rt._db.db, created.id)), subscriptionError };
}

/** Asks the gateway about a pending refund (or sends it again, safely, if it never got an answer). */
export async function checkRefund(rt: Runtime, staffUserId: string, refundId: string, meta?: AuditMeta, deps: PlatformRefundDeps = {}): Promise<RefundView> {
  await staffRole(rt, staffUserId, "platform_owner", "checking a refund");
  const before = await readView(rt._db.db, refundId);
  await writePlatformAudit(rt._db.db, staffUserId, "billing.refund_checked", "invoice", before.invoiceId, before.tenantId, { refundId }, meta);
  await drive(rt, refundId, deps);
  return readView(rt._db.db, refundId);
}

/** Settles refunds still pending (run by the platform service). */
export async function syncPendingRefunds(rt: Runtime, deps: PlatformRefundDeps = {}, limit = 50): Promise<{ checked: number }> {
  const rows = await rt._db.db
    .select({ id: schema.platformRefunds.id })
    .from(schema.platformRefunds)
    .where(and(eq(schema.platformRefunds.status, "pending"), eq(schema.platformRefunds.method, "gateway"), sql`${schema.platformRefunds.createdAt} < now() - interval '2 minutes'`))
    .orderBy(asc(schema.platformRefunds.createdAt))
    .limit(limit);
  for (const row of rows) await drive(rt, row.id, deps);
  return { checked: rows.length };
}
