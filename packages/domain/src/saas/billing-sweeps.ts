import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { nextPlatformInvoiceNumber } from "./billing.ts";

/**
 * Two small platform sweeps that close gaps in the subscription lifecycle (billing audit, 2026-12-06). Both run on the platform
 * connection next to the dunning sweep and are safe to re-run: every write is guarded by the state it expects.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** A paid period that ended this long ago with no renewal event is treated as a missed payment. Covers gateway retries and delays. */
const OVERDUE_GRACE_DAYS = 3;

/**
 * An `active` subscription whose paid period ended days ago and was never renewed has a lost or missing renewal event (a webhook
 * that never arrived, or PayPal, whose one-time Orders do not renew). Nothing else would ever end it, so the store would keep its
 * plan for free. It is moved to `past_due` with `past_due_since` stamped, and the dunning sweep takes over: notice, reminder, then
 * the restricted tier after the grace period. A real payment later restores it (webhook).
 * Subscriptions with a scheduled cancellation, or no gateway link (set up by Super Admin), are left alone.
 */
export async function markOverdueSubscriptionsPastDue(rt: Runtime, now: Date = new Date(), limit = 200): Promise<{ marked: number }> {
  const db = rt._db.db;
  const cutoff = new Date(now.getTime() - OVERDUE_GRACE_DAYS * DAY_MS);
  const due = await db
    .select({ id: schema.subscriptions.id, tenantId: schema.subscriptions.tenantId, provider: schema.subscriptions.provider, periodEnd: schema.subscriptions.currentPeriodEnd })
    .from(schema.subscriptions)
    .where(
      and(
        eq(schema.subscriptions.status, "active"),
        isNotNull(schema.subscriptions.providerSubscriptionId),
        isNotNull(schema.subscriptions.currentPeriodEnd),
        lt(schema.subscriptions.currentPeriodEnd, cutoff),
        isNull(schema.subscriptions.cancelAt),
      ),
    )
    .limit(limit);

  let marked = 0;
  for (const sub of due) {
    await db.transaction(async (tx) => {
      const upd = await tx
        .update(schema.subscriptions)
        .set({ status: "past_due", pastDueSince: now, dunningStage: 0, updatedAt: now })
        .where(and(eq(schema.subscriptions.id, sub.id), eq(schema.subscriptions.status, "active"), lt(schema.subscriptions.currentPeriodEnd, cutoff)))
        .returning({ id: schema.subscriptions.id });
      if (upd.length === 0) return;
      await tx.insert(schema.platformAuditLogs).values({
        actorType: "system",
        action: "billing.period_overdue",
        targetType: "tenant",
        targetId: sub.tenantId,
        tenantId: sub.tenantId,
        diff: { subscriptionId: sub.id, gateway: sub.provider, periodEnd: sub.periodEnd?.toISOString() ?? null },
      });
      marked += 1;
    });
  }
  return { marked };
}

/** A trial must be longer than this to get statements (a standard short trial has nothing to bill). */
const TRIAL_STATEMENT_AFTER_DAYS = 7;
/** Then one statement per 30 days of the trial. */
const TRIAL_STATEMENT_EVERY_DAYS = 30;
const MAX_STATEMENTS_PER_SUB = 12;

/**
 * No-charge monthly statements for a store that stays on a trial or a free promotional period (owner request, 2026-12-06).
 * Once a trial has run for more than 7 days, a statement for the plan is issued, then one every 30 days while it lasts, so the
 * merchant (Plan and billing, Invoices) and Super Admin both have a record of the free period and what the plan is worth.
 * A statement is an invoice row with status `trial`, amount 0 and no tax. It has its own number series (`BS-T/yy-yy/nnnnn`) so
 * the GST series stays gapless, and one row per (subscription, month) through `provider_payment_id`, so a re-run adds nothing.
 */
export async function issueTrialStatements(rt: Runtime, now: Date = new Date(), limit = 200): Promise<{ issued: number }> {
  const db = rt._db.db;
  const subs = await db
    .select({
      id: schema.subscriptions.id,
      tenantId: schema.subscriptions.tenantId,
      createdAt: schema.subscriptions.createdAt,
      periodEnd: schema.subscriptions.currentPeriodEnd,
      country: schema.tenants.country,
    })
    .from(schema.subscriptions)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.subscriptions.tenantId))
    .where(and(eq(schema.subscriptions.status, "trialing"), isNotNull(schema.subscriptions.planId), isNotNull(schema.subscriptions.currentPeriodEnd)))
    .limit(limit);

  let issued = 0;
  for (const sub of subs) {
    const elapsedDays = (now.getTime() - sub.createdAt.getTime()) / DAY_MS;
    const trialLengthDays = ((sub.periodEnd?.getTime() ?? 0) - sub.createdAt.getTime()) / DAY_MS;
    if (trialLengthDays <= TRIAL_STATEMENT_AFTER_DAYS || elapsedDays <= TRIAL_STATEMENT_AFTER_DAYS) continue;
    const due = Math.min(MAX_STATEMENTS_PER_SUB, Math.floor((elapsedDays - TRIAL_STATEMENT_AFTER_DAYS) / TRIAL_STATEMENT_EVERY_DAYS) + 1);
    for (let n = 1; n <= due; n += 1) {
      const key = `trial:${sub.id}:${n}`;
      // Issued on the day it fell due, so a sweep that was down still dates each statement correctly.
      const issuedAt = new Date(sub.createdAt.getTime() + (TRIAL_STATEMENT_AFTER_DAYS + (n - 1) * TRIAL_STATEMENT_EVERY_DAYS) * DAY_MS);
      await db.transaction(async (tx) => {
        const [exists] = await tx.select({ id: schema.platformInvoices.id }).from(schema.platformInvoices).where(eq(schema.platformInvoices.providerPaymentId, key)).limit(1);
        if (exists) return;
        await tx.insert(schema.platformInvoices).values({
          tenantId: sub.tenantId,
          subscriptionId: sub.id,
          number: await nextPlatformInvoiceNumber(tx, issuedAt, "trial"),
          amountPaise: 0,
          taxPaise: 0,
          currency: sub.country && sub.country !== "IN" ? "USD" : "INR",
          status: "trial",
          issuedAt,
          providerPaymentId: key,
        });
        issued += 1;
      });
    }
  }
  return { issued };
}
