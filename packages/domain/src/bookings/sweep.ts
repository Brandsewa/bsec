/**
 * The bookings job, run every minute (ADR-073): expire unpaid holds, confirm paid ones, keep weekly sessions 90 days
 * ahead, and send what is due: confirmation, reminder, change notice and pass renewal. Each message is claimed before it is
 * sent, so two workers never send it twice.
 */
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import type { Logger } from "../logger.ts";
import { dispatchTransactionalEmailOrThrow } from "../jobs.ts";
import { calendarInvite } from "./ics.ts";
import { confirmBookingsForOrder, releaseExpiredHolds, releaseOrderBookings, type Tx } from "./places.ts";
import { generateAllSessions } from "./sessions.ts";
import { readBookings } from "./settings.ts";
import { formatWhen } from "./time.ts";

const b = () => schema.classBookings;

async function upkeep(tx: Tx, tenantId: string): Promise<void> {
  await releaseExpiredHolds(tx, tenantId);
  const stale = await tx.execute<{ order_id: string; cancelled: boolean }>(sql`
    SELECT DISTINCT cb.order_id, o.status = 'cancelled' AS cancelled FROM class_bookings cb
    JOIN orders o ON o.tenant_id = cb.tenant_id AND o.id = cb.order_id
    WHERE cb.tenant_id = ${tenantId} AND (
      (o.status = 'cancelled' AND cb.status <> 'cancelled')
      OR (o.payment_status IN ('paid', 'partially_refunded') AND o.status <> 'cancelled' AND (cb.status = 'held' OR cb.cancelled_by = 'expired')))
    LIMIT 200`);
  for (const row of stale.rows) {
    if (row.cancelled) await releaseOrderBookings(tx, tenantId, row.order_id, "order");
    else await confirmBookingsForOrder(tx, tenantId, row.order_id);
  }
  if ((await readBookings(tx, tenantId)).active) await generateAllSessions(tx, tenantId);
}

interface Due {
  id: string;
  orderId: string;
  passId: string | null;
  startsAt: Date;
  durationMinutes: number;
  title: string;
  slug: string;
  joinUrl: string;
  timeZone: string;
  status: string;
  notice: string | null;
  moves: number;
  email: string;
}

async function loadDue(tx: Tx, tenantId: string, where: ReturnType<typeof and>): Promise<Due[]> {
  const s = schema.classSessions;
  const c = schema.bookingClasses;
  const p = schema.products;
  return tx
    .select({
      id: b().id, orderId: b().orderId, passId: b().passId, startsAt: s.startsAt, durationMinutes: s.durationMinutes, title: p.title, slug: p.slug, joinUrl: c.joinUrl,
      timeZone: b().shopperTimezone, status: b().status, notice: b().noticeDue, moves: b().rescheduleCount, email: schema.customers.email,
    })
    .from(b())
    .innerJoin(s, and(eq(s.tenantId, b().tenantId), eq(s.id, b().sessionId)))
    .innerJoin(c, and(eq(c.tenantId, s.tenantId), eq(c.id, s.classId)))
    .innerJoin(p, and(eq(p.tenantId, c.tenantId), eq(p.id, c.productId)))
    .innerJoin(schema.customers, and(eq(schema.customers.tenantId, b().tenantId), eq(schema.customers.id, b().customerId)))
    .where(and(eq(b().tenantId, tenantId), where))
    .orderBy(asc(s.startsAt))
    .limit(200);
}

type Kind = "confirmed" | "reminder" | "changed" | "renewal";

const groups = (rows: Due[], key: (r: Due) => string) => {
  const out = new Map<string, Due[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return [...out.values()];
};

async function send(db: Db, log: Logger, tenantId: string, kind: Kind, rows: Due[]): Promise<void> {
  const [first] = rows;
  if (!first) return;
  const column = { confirmed: "confirmationSentAt", reminder: "reminderSentAt", renewal: "renewalSentAt", changed: "noticeDue" } as const;
  const ids = rows.map((r) => r.id);
  const claim = async (value: Date | string | null, onlyUnclaimed: boolean) =>
    withTenant(db, tenantId, async (tx) => {
      const col = b()[column[kind]];
      const guard = onlyUnclaimed ? (kind === "changed" ? isNotNull(col) : isNull(col)) : undefined;
      return tx.update(b()).set({ [column[kind]]: value }).where(and(eq(b().tenantId, tenantId), inArray(b().id, ids), guard)).returning({ id: b().id });
    });
  if ((await claim(kind === "changed" ? null : new Date(), true)).length === 0) return;
  const cancelled = kind === "changed" && first.notice === "cancelled";
  const lines = rows.map((r) => ({ title: r.title, when: formatWhen(r.startsAt, r.timeZone), joinUrl: r.status === "confirmed" ? r.joinUrl : null }));
  const subject = {
    confirmed: `Your booking is confirmed: ${first.title}`,
    reminder: `Reminder: ${first.title}`,
    changed: cancelled ? `Cancelled: ${first.title}` : `New date: ${first.title}`,
    renewal: `Your monthly pass is ending: ${first.title}`,
  }[kind];
  try {
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      toEmail: first.email,
      template: `booking_${kind === "renewal" ? "pass_renewal" : kind}`,
      subject,
      data: { bookingLines: lines, bookingCancelled: cancelled, productPath: `/products/${first.slug}` },
      eventRef: `${kind}:${first.id}:${first.moves}:${first.status}`,
      ...(kind === "renewal"
        ? {}
        : {
            attachments: [{
              filename: "class.ics",
              contentType: "text/calendar; charset=utf-8; method=PUBLISH",
              content: calendarInvite(rows.map((r) => ({ uid: r.id, start: r.startsAt, durationMinutes: r.durationMinutes, title: r.title, url: r.status === "confirmed" ? r.joinUrl : null, sequence: r.moves + (r.status === "cancelled" ? 1 : 0), cancelled: r.status === "cancelled" }))),
            }],
          }),
    });
  } catch (err) {
    await claim(kind === "changed" ? first.notice : null, false);
    throw err;
  }
}

export async function runBookingSweep(db: Db, log: Logger, tenantId?: string): Promise<{ sent: number }> {
  const stores = tenantId ? [{ id: tenantId }] : await db.select({ id: schema.tenants.id }).from(schema.tenants);
  let sent = 0;
  for (const { id } of stores) {
    try {
      const due = await withTenant(db, id, async (tx) => {
        const [any] = await tx.select({ id: schema.bookingClasses.id }).from(schema.bookingClasses).where(eq(schema.bookingClasses.tenantId, id)).limit(1);
        if (!any) return null;
        await upkeep(tx, id);
        const { settings } = await readBookings(tx, id);
        const s = schema.classSessions;
        const soon = new Date(Date.now() + settings.reminderHours * 3_600_000);
        const confirmed = await loadDue(tx, id, and(eq(b().status, "confirmed"), isNull(b().confirmationSentAt), gt(s.startsAt, new Date())));
        const reminders = await loadDue(tx, id, and(eq(b().status, "confirmed"), isNotNull(b().confirmationSentAt), isNull(b().reminderSentAt), gt(s.startsAt, new Date()), lt(s.startsAt, soon)));
        const changed = await loadDue(tx, id, isNotNull(b().noticeDue));
        const renewal = await loadDue(tx, id, and(eq(b().status, "confirmed"), isNull(b().renewalSentAt), gt(b().passEndsAt, new Date()), lt(b().passEndsAt, new Date(Date.now() + 3 * 86_400_000))));
        return { confirmed, reminders, changed, renewal };
      });
      if (!due) continue;
      const jobs: Array<[Kind, Due[]]> = [
        ...groups(due.confirmed, (r) => r.orderId).map((g) => ["confirmed", g] as [Kind, Due[]]),
        ...due.reminders.map((r) => ["reminder", [r]] as [Kind, Due[]]),
        ...due.changed.map((r) => ["changed", [r]] as [Kind, Due[]]),
        ...groups(due.renewal, (r) => r.passId ?? r.id).map((g) => ["renewal", g] as [Kind, Due[]]),
      ];
      for (const [kind, rows] of jobs) {
        await send(db, log, id, kind, rows);
        sent++;
      }
    } catch (err) {
      log.error({ err, tenantId: id }, "bookings.sweep failed for a store");
    }
  }
  return { sent };
}
