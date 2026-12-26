import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { dispatchNotification } from "../notifications/dispatcher.ts";

/**
 * E-mails for a store its owner closed (ADR-075), run hourly by the platform service: a confirmation, reminders 14 and 3 days
 * before the retention period ends, and a last one when it has ended. It only sends e-mail: nothing is ever deleted or queued for
 * deletion here, that is a manual Super Admin action.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** `noticeStage` after each mail, with how long before `retainUntil` it is due. */
const STAGES = [
  { stage: 1, daysBefore: Number.POSITIVE_INFINITY },
  { stage: 2, daysBefore: 14 },
  { stage: 3, daysBefore: 3 },
  { stage: 4, daysBefore: 0 },
] as const;

export function closureNoticeCopy(stage: number, d: { storeName: string; retainUntil: Date }): { eventKey: string; subject: string; lines: string[] } {
  const date = d.retainUntil.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  if (stage === 1)
    return {
      eventKey: "store_closed",
      subject: `${d.storeName} is closed`,
      lines: [`You closed ${d.storeName}. Shoppers now see a "store closed" page and cannot order.`, `We keep your data until at least ${date}. Sign in and choose Reactivate any time before it is deleted.`],
    };
  if (stage === 4)
    return {
      eventKey: "store_closure_reminder",
      subject: `The retention period for ${d.storeName} has ended`,
      lines: [`The 90 days we keep data for ${d.storeName} ended on ${date}. It can now be permanently deleted by our team.`, `If you want to keep the store, sign in and reactivate it now. A deleted store cannot be brought back.`],
    };
  return {
    eventKey: "store_closure_reminder",
    subject: `Your closed store ${d.storeName} will be kept until ${date}`,
    lines: [`${d.storeName} is still closed. We keep its data until ${date}; after that it can be permanently deleted.`, `Sign in to reactivate it, or to export what you need first.`],
  };
}

export async function runStoreClosureNoticeSweep(rt: Runtime, now: Date = new Date(), limit = 200): Promise<{ sent: number }> {
  const db = rt._db.db;
  const rows = await db
    .select({ id: schema.tenantClosures.id, tenantId: schema.tenantClosures.tenantId, retainUntil: schema.tenantClosures.retainUntil, noticeStage: schema.tenantClosures.noticeStage, storeName: schema.tenants.name })
    .from(schema.tenantClosures)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.tenantClosures.tenantId))
    // Only stores that are still closed: one queued for deletion or reopened gets no more of these.
    .where(and(isNull(schema.tenantClosures.reactivatedAt), lt(schema.tenantClosures.noticeStage, 4), eq(schema.tenants.status, "closed")))
    .orderBy(asc(schema.tenantClosures.retainUntil))
    .limit(limit);

  let sent = 0;
  for (const row of rows) {
    // The latest mail that is due; earlier ones that were missed are skipped, not sent in a burst.
    const due = [...STAGES].reverse().find((s) => row.retainUntil.getTime() - now.getTime() <= s.daysBefore * DAY_MS);
    if (!due || due.stage <= row.noticeStage) continue;
    const copy = closureNoticeCopy(due.stage, { storeName: row.storeName, retainUntil: row.retainUntil });
    try {
      await dispatchNotification(db, {
        eventKey: copy.eventKey,
        tenantId: row.tenantId,
        eventRef: `store_closure_${row.id}_${due.stage}`,
        title: copy.subject,
        body: copy.lines[0],
        emailSubject: copy.subject,
        emailLines: copy.lines,
        link: "/",
        ctaLabel: "Open your store",
      });
    } catch {
      continue; // try again on the next sweep
    }
    await db.update(schema.tenantClosures).set({ noticeStage: due.stage }).where(and(eq(schema.tenantClosures.id, row.id), sql`${schema.tenantClosures.noticeStage} < ${due.stage}`));
    sent += 1;
  }
  return { sent };
}
