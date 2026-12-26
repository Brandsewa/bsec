/** The merchant's side: classes, sessions, attendees and refunds. */
import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { BookingClassInput, type BookingClass, type ClassBooking, type ClassSession } from "@bs/contracts/bookings";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { refundAdminOrder } from "../admin/refunds.ts";
import { cancelBookingRow, type Tx } from "./places.ts";
import { generateSessions } from "./sessions.ts";
import { readBookings } from "./settings.ts";
import { localDate, zonedToUtc } from "./time.ts";

async function assertOn(tx: Tx, tenantId: string) {
  if (!(await readBookings(tx, tenantId)).active) throw new Error("Precondition: Switch the Bookings app on first.");
}

async function audit(tx: Tx, ctx: TenantContext, action: string, targetId: string, diff: Record<string, unknown>) {
  await tx.insert(schema.auditLogs).values({ tenantId: ctx.tenantId, actorType: ctx.actor.type, actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null, action, targetType: "booking", targetId, diff });
}

async function storeZone(tx: Tx, tenantId: string): Promise<string> {
  const [row] = await tx.select({ timezone: schema.storeSettings.timezone }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId));
  return row?.timezone ?? "Asia/Kolkata";
}

const toClass = (c: typeof schema.bookingClasses.$inferSelect, productTitle: string): BookingClass => ({
  id: c.id,
  productId: c.productId,
  productTitle,
  passVariantId: c.passVariantId,
  joinUrl: c.joinUrl,
  durationMinutes: c.durationMinutes,
  capacity: c.capacity,
  timezone: c.timezone,
  weekly: c.weeklyTime && c.startsOn ? { time: c.weeklyTime, weekdays: c.weekdays, startsOn: c.startsOn, endsOn: c.endsOn } : null,
  status: c.status,
});

export async function listBookingClasses(rt: Runtime, ctx: TenantContext): Promise<{ classes: BookingClass[]; timezone: string }> {
  assertPermission(ctx, "products.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({ c: schema.bookingClasses, title: schema.products.title })
      .from(schema.bookingClasses)
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.bookingClasses.tenantId), eq(schema.products.id, schema.bookingClasses.productId)))
      .where(eq(schema.bookingClasses.tenantId, ctx.tenantId))
      .orderBy(desc(schema.bookingClasses.createdAt));
    return { classes: rows.map((r) => toClass(r.c, r.title)), timezone: await storeZone(tx, ctx.tenantId) };
  });
}

/**
 * Creates the product's class or changes it. New weekly times apply to sessions nobody has booked; booked ones keep their
 * date and only take the new places and length.
 */
export async function saveBookingClass(rt: Runtime, ctx: TenantContext, raw: unknown): Promise<BookingClass> {
  assertPermission(ctx, "products.write");
  const input = BookingClassInput.parse(raw);
  if (input.weekly?.endsOn && input.weekly.endsOn < input.weekly.startsOn) throw new Error("Bad Request: The last date is before the first.");
  const saved = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await assertOn(tx, ctx.tenantId);
    const [product] = await tx.select({ id: schema.products.id, title: schema.products.title, kind: schema.products.kind }).from(schema.products).where(and(eq(schema.products.tenantId, ctx.tenantId), eq(schema.products.id, input.productId)));
    if (!product) throw new Error("Not Found: Product not found");
    if (product.kind === "digital") throw new Error("Bad Request: A digital product cannot also be a class.");
    if (input.passVariantId) {
      const [v] = await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.productId, product.id), eq(schema.variants.id, input.passVariantId)));
      if (!v) throw new Error("Bad Request: Choose a variant of this product for the monthly pass.");
      if (!input.weekly) throw new Error("Bad Request: A monthly pass needs a weekly class.");
    }
    const c = schema.bookingClasses;
    const [before] = input.id
      ? await tx.select().from(c).where(and(eq(c.tenantId, ctx.tenantId), eq(c.id, input.id)))
      : await tx.select().from(c).where(and(eq(c.tenantId, ctx.tenantId), eq(c.productId, product.id)));
    if (input.id && !before) throw new Error("Not Found: Class not found");
    if (input.id && before && before.productId !== product.id) throw new Error("Bad Request: A class stays with its product. Archive it and add a new one instead.");
    if (!input.id && before && before.status === "active") {
      throw new Error("Conflict: This product already has a class. Edit that one instead.");
    }
    const restored = Boolean(!input.id && before && before.status === "archived");
    const timezone = before?.timezone ?? (await storeZone(tx, ctx.tenantId));
    if (input.weekly?.startsOn && input.weekly.startsOn !== before?.startsOn && input.weekly.startsOn < localDate(new Date(), timezone)) {
      throw new Error("Bad Request: The first date cannot be in the past.");
    }
    const values = {
      passVariantId: input.passVariantId,
      joinUrl: input.joinUrl,
      durationMinutes: input.durationMinutes,
      capacity: input.capacity,
      timezone,
      weeklyTime: input.weekly?.time ?? null,
      weekdays: input.weekly ? [...new Set(input.weekly.weekdays)].sort() : [],
      startsOn: input.weekly?.startsOn ?? null,
      endsOn: input.weekly?.endsOn ?? null,
      status: "active",
      updatedAt: new Date(),
    };
    const [row] = before
      ? await tx.update(c).set(values).where(and(eq(c.tenantId, ctx.tenantId), eq(c.id, before.id))).returning()
      : await tx.insert(c).values({ tenantId: ctx.tenantId, productId: product.id, ...values }).returning();
    if (!row) throw new Error("Failed to save the class");
    // A class ships nothing and has no stock to count: its places are the limit.
    await tx.update(schema.products).set({ requiresShipping: false, returnable: false }).where(and(eq(schema.products.tenantId, ctx.tenantId), eq(schema.products.id, product.id)));
    await tx.update(schema.variants).set({ trackInventory: false }).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.productId, product.id)));
    const s = schema.classSessions;
    await tx.execute(sql`DELETE FROM class_sessions cs WHERE cs.tenant_id = ${ctx.tenantId} AND cs.class_id = ${row.id} AND cs.local_date IS NOT NULL AND cs.starts_at > now() AND cs.status = 'scheduled'
      AND NOT EXISTS (SELECT 1 FROM class_bookings b WHERE b.tenant_id = cs.tenant_id AND b.session_id = cs.id)`);
    await tx.update(s).set({ capacity: sql`greatest(${input.capacity}, ${s.taken})`, durationMinutes: input.durationMinutes }).where(and(eq(s.tenantId, ctx.tenantId), eq(s.classId, row.id), gte(s.startsAt, new Date())));
    await generateSessions(tx, ctx.tenantId, row);
    await audit(tx, ctx, before ? "bookings.class_updated" : "bookings.class_created", row.id, { productId: product.id });
    return { ...toClass(row, product.title), ...(restored ? { restored: true } : {}) };
  });
  await invalidateCache(rt, ctx, { type: "markets_changed" });
  return saved;
}

/** Stops selling a class. Sessions already booked still run. */
export async function archiveBookingClass(rt: Runtime, ctx: TenantContext, id: string): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const c = schema.bookingClasses;
    const done = await tx.update(c).set({ status: "archived", updatedAt: new Date() }).where(and(eq(c.tenantId, ctx.tenantId), eq(c.id, id))).returning({ id: c.id });
    if (done.length === 0) throw new Error("Not Found: Class not found");
    await audit(tx, ctx, "bookings.class_archived", id, {});
  });
  await invalidateCache(rt, ctx, { type: "markets_changed" });
  return { ok: true };
}

/** A one-off date, given as the store's local date and time. */
export async function addClassSession(rt: Runtime, ctx: TenantContext, input: { classId: string; date: string; time: string }): Promise<{ id: string }> {
  assertPermission(ctx, "products.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await assertOn(tx, ctx.tenantId);
    const [cls] = await tx.select().from(schema.bookingClasses).where(and(eq(schema.bookingClasses.tenantId, ctx.tenantId), eq(schema.bookingClasses.id, input.classId)));
    if (!cls) throw new Error("Not Found: Class not found");
    const startsAt = zonedToUtc(input.date, input.time, cls.timezone);
    if (startsAt <= new Date()) throw new Error("Bad Request: Choose a date and time in the future.");
    const [row] = await tx.insert(schema.classSessions).values({ tenantId: ctx.tenantId, classId: cls.id, startsAt, durationMinutes: cls.durationMinutes, capacity: cls.capacity }).returning({ id: schema.classSessions.id });
    if (!row) throw new Error("Failed to add the date");
    await audit(tx, ctx, "bookings.session_added", row.id, { startsAt: startsAt.toISOString() });
    return { id: row.id };
  });
}

export async function listClassSessions(rt: Runtime, ctx: TenantContext, input: { from: string; to: string }): Promise<{ sessions: ClassSession[] }> {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const s = schema.classSessions;
    const rows = await tx
      .select({ s, title: schema.products.title })
      .from(s)
      .innerJoin(schema.bookingClasses, and(eq(schema.bookingClasses.tenantId, s.tenantId), eq(schema.bookingClasses.id, s.classId)))
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.bookingClasses.tenantId), eq(schema.products.id, schema.bookingClasses.productId)))
      .where(and(eq(s.tenantId, ctx.tenantId), gte(s.startsAt, new Date(input.from)), lt(s.startsAt, new Date(input.to))))
      .orderBy(asc(s.startsAt))
      .limit(500);
    return { sessions: rows.map((r) => ({ id: r.s.id, classId: r.s.classId, productTitle: r.title, startsAt: r.s.startsAt.toISOString(), durationMinutes: r.s.durationMinutes, capacity: r.s.capacity, taken: r.s.taken, status: r.s.status })) };
  });
}

/** Cancels one date: everyone booked is told, and paid places wait for the merchant's refund decision. */
export async function cancelClassSession(rt: Runtime, ctx: TenantContext, id: string): Promise<{ cancelledBookings: number }> {
  assertPermission(ctx, "orders.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const s = schema.classSessions;
    const done = await tx.update(s).set({ status: "cancelled" }).where(and(eq(s.tenantId, ctx.tenantId), eq(s.id, id), eq(s.status, "scheduled"))).returning({ id: s.id });
    if (done.length === 0) throw new Error("Not Found: That date is not open");
    const b = schema.classBookings;
    const rows = await tx.select().from(b).where(and(eq(b.tenantId, ctx.tenantId), eq(b.sessionId, id), sql`${b.status} <> 'cancelled'`));
    for (const row of rows) {
      const paid = row.status === "confirmed" && row.amount > 0;
      await cancelBookingRow(tx, ctx.tenantId, row.id, { cancelledBy: "store", refundStatus: paid ? "requested" : "none", noticeDue: row.status === "confirmed" ? "cancelled" : null });
    }
    await audit(tx, ctx, "bookings.session_cancelled", id, { bookings: rows.length });
    return { cancelledBookings: rows.length };
  });
}

export async function listClassBookings(rt: Runtime, ctx: TenantContext, input: { sessionId?: string | undefined; refunds?: boolean | undefined }): Promise<{ bookings: ClassBooking[] }> {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const b = schema.classBookings;
    const s = schema.classSessions;
    const rows = await tx
      .select({ b, startsAt: s.startsAt, title: schema.products.title, number: schema.orders.number, currency: schema.orders.currency, name: schema.customers.name, email: schema.customers.email })
      .from(b)
      .innerJoin(s, and(eq(s.tenantId, b.tenantId), eq(s.id, b.sessionId)))
      .innerJoin(schema.bookingClasses, and(eq(schema.bookingClasses.tenantId, s.tenantId), eq(schema.bookingClasses.id, s.classId)))
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.bookingClasses.tenantId), eq(schema.products.id, schema.bookingClasses.productId)))
      .innerJoin(schema.orders, and(eq(schema.orders.tenantId, b.tenantId), eq(schema.orders.id, b.orderId)))
      .innerJoin(schema.customers, and(eq(schema.customers.tenantId, b.tenantId), eq(schema.customers.id, b.customerId)))
      .where(and(eq(b.tenantId, ctx.tenantId), input.sessionId ? eq(b.sessionId, input.sessionId) : undefined, input.refunds ? eq(b.refundStatus, "requested") : undefined))
      .orderBy(desc(b.createdAt))
      .limit(300);
    return {
      bookings: rows.map((r) => ({
        id: r.b.id,
        sessionId: r.b.sessionId,
        orderId: r.b.orderId,
        orderNumber: r.number,
        customerName: r.name,
        customerEmail: r.email,
        productTitle: r.title,
        startsAt: r.startsAt.toISOString(),
        places: r.b.places,
        status: r.b.status,
        pass: r.b.passId !== null,
        amount: r.b.amount,
        currency: r.currency,
        refundStatus: r.b.refundStatus,
      })),
    };
  });
}

/** The merchant's answer to a waiting refund. Approving pays it through the order's ordinary refund flow. */
export async function decideBookingRefund(rt: Runtime, ctx: TenantContext, input: { id: string; approve: boolean }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.refund");
  const b = schema.classBookings;
  const set = (status: "approved" | "declined" | "requested", from: string) =>
    withTenant(rt._db.db, ctx.tenantId, async (tx) => {
      const [row] = await tx.update(b).set({ refundStatus: status, updatedAt: new Date() }).where(and(eq(b.tenantId, ctx.tenantId), eq(b.id, input.id), eq(b.refundStatus, from))).returning();
      return row;
    });
  // Claimed first, so two clicks cannot pay twice.
  const row = await set(input.approve ? "approved" : "declined", "requested");
  if (!row) throw new Error("Precondition: This refund has already been decided.");
  if (input.approve) {
    try {
      await refundAdminOrder(rt, ctx, { id: row.orderId, amount: row.amount, reason: "Class booking cancelled" });
    } catch (err) {
      await set("requested", "approved");
      throw err;
    }
  }
  await withTenant(rt._db.db, ctx.tenantId, (tx) => audit(tx, ctx, input.approve ? "bookings.refund_approved" : "bookings.refund_declined", row.id, { amount: row.amount, orderId: row.orderId }));
  return { ok: true };
}
