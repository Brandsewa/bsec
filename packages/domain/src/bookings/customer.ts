/** What a shopper sees and does: dates on the product page, "My bookings", cancel and move. */
import { and, asc, desc, eq, gt, lt, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { cancelBookingRow, releaseExpiredHolds, takePlaces, FULL_MESSAGE, type Tx } from "./places.ts";
import { readBookings } from "./settings.ts";

export interface ClassOffer {
  passVariantId: string | null;
  durationMinutes: number;
  sessions: Array<{ id: string; startsAt: string; free: number }>;
}

/** The open dates of a product's class, or null. The joining link is never part of this. */
export async function getClassOffer(db: Db, tenantId: string, productId: string): Promise<ClassOffer | null> {
  return withTenant(db, tenantId, async (tx) => {
    if (!(await readBookings(tx, tenantId)).active) return null;
    const c = schema.bookingClasses;
    const [cls] = await tx.select().from(c).where(and(eq(c.tenantId, tenantId), eq(c.productId, productId), eq(c.status, "active")));
    if (!cls) return null;
    await releaseExpiredHolds(tx, tenantId);
    const s = schema.classSessions;
    const rows = await tx
      .select({ id: s.id, startsAt: s.startsAt, capacity: s.capacity, taken: s.taken })
      .from(s)
      .where(and(eq(s.tenantId, tenantId), eq(s.classId, cls.id), eq(s.status, "scheduled"), gt(s.startsAt, new Date()), lt(s.startsAt, new Date(Date.now() + 90 * 86_400_000))))
      .orderBy(asc(s.startsAt))
      .limit(120);
    return { passVariantId: cls.passVariantId, durationMinutes: cls.durationMinutes, sessions: rows.map((r) => ({ id: r.id, startsAt: r.startsAt.toISOString(), free: Math.max(0, r.capacity - r.taken) })) };
  });
}

export interface MyBooking {
  id: string;
  classId: string;
  productTitle: string;
  productSlug: string;
  productId: string;
  startsAt: string;
  durationMinutes: number;
  places: number;
  status: "confirmed" | "cancelled" | "pending";
  pass: boolean;
  refundStatus: string;
  /** Only for a confirmed booking that has not ended. */
  joinUrl: string | null;
  /** Whether it may still be cancelled or moved, and until when. */
  canChange: boolean;
  changeUntil: string;
}

export async function listMyBookings(db: Db, tenantId: string, customerId: string): Promise<{ bookings: MyBooking[]; cancelLimitHours: number }> {
  return withTenant(db, tenantId, async (tx) => {
    const { settings } = await readBookings(tx, tenantId);
    const b = schema.classBookings;
    const s = schema.classSessions;
    const c = schema.bookingClasses;
    const p = schema.products;
    const rows = await tx
      .select({ b, startsAt: s.startsAt, durationMinutes: s.durationMinutes, classId: c.id, joinUrl: c.joinUrl, title: p.title, slug: p.slug, productId: p.id })
      .from(b)
      .innerJoin(s, and(eq(s.tenantId, b.tenantId), eq(s.id, b.sessionId)))
      .innerJoin(c, and(eq(c.tenantId, s.tenantId), eq(c.id, s.classId)))
      .innerJoin(p, and(eq(p.tenantId, c.tenantId), eq(p.id, c.productId)))
      // An unpaid order that was dropped never became a booking.
      .where(and(eq(b.tenantId, tenantId), eq(b.customerId, customerId), sql`${b.cancelledBy} IS DISTINCT FROM 'expired'`))
      .orderBy(desc(s.startsAt))
      .limit(200);
    return {
      cancelLimitHours: settings.cancelLimitHours,
      bookings: rows.map((r) => {
        const until = new Date(r.startsAt.getTime() - settings.cancelLimitHours * 3_600_000);
        const confirmed = r.b.status === "confirmed";
        const running = r.startsAt.getTime() + r.durationMinutes * 60_000 > Date.now();
        return {
          id: r.b.id,
          classId: r.classId,
          productTitle: r.title,
          productSlug: r.slug,
          productId: r.productId,
          startsAt: r.startsAt.toISOString(),
          durationMinutes: r.durationMinutes,
          places: r.b.places,
          status: r.b.status === "held" ? ("pending" as const) : (r.b.status as "confirmed" | "cancelled"),
          pass: r.b.passId !== null,
          refundStatus: r.b.refundStatus,
          joinUrl: confirmed && running ? r.joinUrl : null,
          canChange: confirmed && until > new Date(),
          changeUntil: until.toISOString(),
        };
      }),
    };
  });
}

/** The shopper's own confirmed booking, still inside the merchant's limit. */
async function changeable(tx: Tx, tenantId: string, customerId: string, bookingId: string) {
  const b = schema.classBookings;
  const [row] = await tx.select().from(b).where(and(eq(b.tenantId, tenantId), eq(b.id, bookingId), eq(b.customerId, customerId))).for("update");
  if (!row) throw new Error("Not Found: Booking not found");
  const [session] = await tx.select().from(schema.classSessions).where(and(eq(schema.classSessions.tenantId, tenantId), eq(schema.classSessions.id, row.sessionId)));
  if (!session) throw new Error("Not Found: Booking not found");
  const { settings } = await readBookings(tx, tenantId);
  if (row.status !== "confirmed" || session.startsAt.getTime() - settings.cancelLimitHours * 3_600_000 <= Date.now()) {
    throw new Error(`Precondition: Bookings can be changed up to ${settings.cancelLimitHours} hours before the class.`);
  }
  return { row, session: session };
}

/** Cancels, freeing the places. A class paid on its own goes to the merchant for a refund; a pass is not refunded. */
export async function cancelMyBooking(db: Db, tenantId: string, customerId: string, bookingId: string): Promise<{ refundRequested: boolean }> {
  return withTenant(db, tenantId, async (tx) => {
    const { row } = await changeable(tx, tenantId, customerId, bookingId);
    const refundRequested = row.passId === null && row.amount > 0;
    await cancelBookingRow(tx, tenantId, row.id, { cancelledBy: "customer", refundStatus: refundRequested ? "requested" : "none", noticeDue: "cancelled" });
    return { refundRequested };
  });
}

export async function rescheduleMyBooking(db: Db, tenantId: string, customerId: string, bookingId: string, sessionId: string): Promise<{ ok: true }> {
  return withTenant(db, tenantId, async (tx) => {
    const { row, session } = await changeable(tx, tenantId, customerId, bookingId);
    const s = schema.classSessions;
    const [next] = await tx.select().from(s).where(and(eq(s.tenantId, tenantId), eq(s.id, sessionId), eq(s.classId, session.classId)));
    if (!next || next.id === session.id) throw new Error("Bad Request: Choose another date of this class.");
    // A pass stays inside its month.
    if (row.passEndsAt && next.startsAt >= row.passEndsAt) throw new Error("Bad Request: Choose a date within your pass.");
    const [already] = row.passId
      ? await tx.select({ id: schema.classBookings.id }).from(schema.classBookings).where(and(eq(schema.classBookings.tenantId, tenantId), eq(schema.classBookings.passId, row.passId), eq(schema.classBookings.sessionId, next.id), eq(schema.classBookings.status, "confirmed")))
      : [];
    if (already) throw new Error("Bad Request: Your pass already has a place in that class.");
    await releaseExpiredHolds(tx, tenantId, [next.id]);
    // The new place is taken before the old one is given back, in one transaction.
    if (!(await takePlaces(tx, tenantId, next.id, row.places))) throw new Error(FULL_MESSAGE);
    await tx.update(s).set({ taken: sql`greatest(${s.taken} - ${row.places}, 0)` }).where(and(eq(s.tenantId, tenantId), eq(s.id, session.id)));
    await tx
      .update(schema.classBookings)
      .set({ sessionId: next.id, rescheduleCount: sql`${schema.classBookings.rescheduleCount} + 1`, noticeDue: "moved", reminderSentAt: null, updatedAt: new Date() })
      .where(and(eq(schema.classBookings.tenantId, tenantId), eq(schema.classBookings.id, row.id)));
    return { ok: true as const };
  });
}
