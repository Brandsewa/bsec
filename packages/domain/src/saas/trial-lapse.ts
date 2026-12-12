import { and, eq, isNotNull } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { escapeHtml } from "../system/email-templates.ts";
import { dispatchNotification } from "../notifications/dispatcher.ts";
import { assertCanTransitionTenant } from "../system/tenant-lifecycle.ts";

/**
 * After a free trial (docs/SIGNUP-FLOW-PLAN.md, simple billing): the trial sweep (`runTrialExpirySweep`) marks the end, starts the
 * grace clock and makes the admin ask for a plan. This sweep, run hourly by the platform service:
 *   - tells the owner the trial ended and when the storefront will pause,
 *   - reminds them two days before,
 *   - when the grace period (Super Admin, Platform billing, "Grace period", 7 days by default) runs out with no plan, pauses the store:
 *     tenant `suspended` (storefront "temporarily unavailable", checkout off, admin read-only except billing) with a reason that the
 *     billing webhook recognises, so the first successful payment reopens it. Nothing is deleted.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_DAYS_BEFORE = 2;
/** Ends every reason this sweep (and the promotion sweep) writes; the billing webhook reopens a store whose reason ends this way. */
export const PAUSED_FOR_PLAN_SUFFIX = "Choose a plan to continue.";
export const TRIAL_PAUSE_REASON = `Free trial ended. ${PAUSED_FOR_PLAN_SUFFIX}`;

export type TrialLapseKind = "ended" | "reminder" | "paused";

export interface TrialLapseSweepResult {
  noticed: number;
  reminded: number;
  paused: number;
}

export function renderTrialLapseEmail(kind: TrialLapseKind, d: { storeName: string; pauseDate: Date; billingUrl: string }): { subject: string; lines: string[]; html: string; text: string } {
  const date = d.pauseDate.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  const copy: Record<TrialLapseKind, { subject: string; lines: string[] }> = {
    ended: {
      subject: `Your free trial for ${d.storeName} has ended`,
      lines: [
        `Your free trial for ${d.storeName} is over. Choose a plan to keep your store active.`,
        `Your storefront stays online until ${date}. After that it is paused until you choose a plan. Nothing is deleted.`,
      ],
    },
    reminder: {
      subject: `Action needed: ${d.storeName} will be paused on ${date}`,
      lines: [
        `You have not chosen a plan for ${d.storeName} yet.`,
        `On ${date} the storefront is paused and customers cannot order. Choose a plan now to keep it online.`,
      ],
    },
    paused: {
      subject: `${d.storeName} is paused`,
      lines: [
        `Your storefront for ${d.storeName} is paused because no plan was chosen after the free trial. Your data is safe.`,
        `Choose a plan and your store opens again right away.`,
      ],
    },
  };
  const c = copy[kind];
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;line-height:1.5;color:#16201b">${c.lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}<p><a href="${escapeHtml(d.billingUrl)}" style="display:inline-block;background:#0b6b42;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Choose a plan</a></p><p style="color:#667;font-size:12px">Brand Sewa</p></div>`;
  return { subject: c.subject, lines: c.lines, html, text: `${c.lines.join("\n\n")}\n\nChoose a plan: ${d.billingUrl}` };
}

function adminUrl(): string {
  const root = process.env.PLATFORM_DOMAIN?.trim() || "bcom.si";
  const local = root.includes("localhost") || root.includes("127.0.0.1");
  const host = process.env.ADMIN_HOST?.trim() || (local ? "localhost:5173" : `admin.${root}`);
  return `${local ? "http" : "https"}://${host}`;
}

async function notify(rt: Runtime, tenantId: string, kind: TrialLapseKind, pauseDate: Date): Promise<boolean> {
  const db = rt._db.db;
  const [settings] = await db.select({ storeName: schema.storeSettings.storeName }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
  const mail = renderTrialLapseEmail(kind, { storeName: settings?.storeName ?? "your store", pauseDate, billingUrl: adminUrl() });
  try {
    // One notice per kind and pause date: a re-run of the sweep sends nothing twice.
    const res = await dispatchNotification(db, {
      eventKey: `billing_trial_${kind}`,
      tenantId,
      eventRef: `billing_trial_${kind}_${tenantId}_${pauseDate.toISOString().slice(0, 10)}`,
      title: mail.subject,
      body: mail.lines[0] ?? "",
      emailSubject: mail.subject,
      emailLines: mail.lines,
      link: "/",
      ctaLabel: "Choose a plan",
    });
    return res.emailed + res.inApp > 0;
  } catch {
    return false;
  }
}

export async function runTrialLapseSweep(rt: Runtime, now: Date = new Date(), limit = 200): Promise<TrialLapseSweepResult> {
  const db = rt._db.db;
  const [settings] = await db.select({ graceDays: schema.platformBillingSettings.graceDays }).from(schema.platformBillingSettings).where(eq(schema.platformBillingSettings.id, "default")).limit(1);
  const graceDays = settings?.graceDays ?? 7;

  // Stores whose trial ended with no payment set up. (A store that approved automatic payment is a dunning case instead.)
  const subs = await db
    .select({ id: schema.subscriptions.id, tenantId: schema.subscriptions.tenantId, since: schema.subscriptions.pastDueSince, tenantStatus: schema.tenants.status })
    .from(schema.subscriptions)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.subscriptions.tenantId))
    .where(and(eq(schema.subscriptions.status, "past_due"), eq(schema.subscriptions.paymentRequired, true), isNotNull(schema.subscriptions.pastDueSince)))
    .limit(limit);

  const result: TrialLapseSweepResult = { noticed: 0, reminded: 0, paused: 0 };
  for (const sub of subs) {
    if (!sub.since) continue;
    if (!["active", "trial", "past_due"].includes(sub.tenantStatus)) continue; // already paused, archived or being deleted
    const pauseAt = new Date(sub.since.getTime() + graceDays * DAY_MS);

    if (now >= pauseAt) {
      const paused = await db.transaction(async (tx) => {
        const [tenant] = await tx.select({ status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, sub.tenantId)).for("update").limit(1);
        if (!tenant) return false;
        try {
          assertCanTransitionTenant(tenant.status, "suspended");
        } catch {
          return false;
        }
        if (tenant.status === "suspended") return false;
        await tx.update(schema.tenants).set({ status: "suspended", suspendedReason: TRIAL_PAUSE_REASON, updatedAt: now }).where(eq(schema.tenants.id, sub.tenantId));
        await tx.insert(schema.platformAuditLogs).values({
          actorType: "system",
          action: "billing.store_paused_trial_ended",
          targetType: "tenant",
          targetId: sub.tenantId,
          tenantId: sub.tenantId,
          diff: { subscriptionId: sub.id, trialEndedAt: sub.since?.toISOString() ?? null, graceDays },
        });
        return true;
      });
      if (paused) {
        result.paused += 1;
        await notify(rt, sub.tenantId, "paused", pauseAt);
      }
      continue;
    }

    if (await notify(rt, sub.tenantId, "ended", pauseAt)) result.noticed += 1;
    if (now.getTime() >= pauseAt.getTime() - REMINDER_DAYS_BEFORE * DAY_MS && (await notify(rt, sub.tenantId, "reminder", pauseAt))) result.reminded += 1;
  }
  return result;
}
