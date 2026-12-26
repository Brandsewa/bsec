/**
 * Taking and giving back places (ADR-073). `class_sessions.taken` changes only here, by guarded updates inside the
 * caller's transaction, so two shoppers can never have the last place. Kept free of email and job code so checkout,
 * order cancellation and refunds can use it.
 */
import { and, asc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { schema, type withTenant } from "@bs/db";
import { BOOKINGS_APP } from "../apps/registry.ts";
import { readActiveApp } from "../apps/service.ts";
import { addMonth, isTimeZone } from "./time.ts";

export type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

export const PAID_STATUSES = ["paid", "partially_refunded"];
export const FULL_MESSAGE = "Bad Request: That class is full or no longer open. Choose another date.";

export interface BookingLineProps {
  timeZone: string;
  sessions: Array<{ id: string; startsAt: string; places: number }>;
}

export function readBookingProps(properties: unknown): BookingLineProps | null {
  const booking = (properties as { booking?: BookingLineProps } | null)?.booking;
  return booking && Array.isArray(booking.sessions) && booking.sessions.length > 0 ? booking : null;
}

export interface VariantClass {
  classId: string;
  variantId: string;
  isPass: boolean;
  status: string;
}

/** Which of these variants belong to a class. Empty for a store that has none. */
export async function classesForVariants(tx: Tx, tenantId: string, variantIds: string[]): Promise<Map<string, VariantClass>> {
  if (variantIds.length === 0) return new Map();
  const rows = await tx
    .select({ classId: schema.bookingClasses.id, variantId: schema.variants.id, passVariantId: schema.bookingClasses.passVariantId, status: schema.bookingClasses.status })
    .from(schema.variants)
    .innerJoin(schema.bookingClasses, and(eq(schema.bookingClasses.tenantId, schema.variants.tenantId), eq(schema.bookingClasses.productId, schema.variants.productId)))
    .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, variantIds)));
  return new Map(rows.map((r) => [r.variantId, { classId: r.classId, variantId: r.variantId, isPass: r.passVariantId === r.variantId, status: r.status }]));
}

/** Whether the product page offers dates: an active class, in a store with the app on. */
export async function isClassProduct(tx: Tx, tenantId: string, productId: string): Promise<boolean> {
  const c = schema.bookingClasses;
  const [row] = await tx.select({ id: c.id }).from(c).where(and(eq(c.tenantId, tenantId), eq(c.productId, productId), eq(c.status, "active")));
  return Boolean(row) && (await bookingsOn(tx, tenantId));
}

/** Refuses class products where no place can be taken for the buyer (staff-typed and trade orders). */
export async function assertNoClassVariants(tx: Tx, tenantId: string, variantIds: string[]): Promise<void> {
  if ((await classesForVariants(tx, tenantId, variantIds)).size > 0) {
    throw new Error("Bad Request: Classes are booked by the customer on the store, where a place is held for them.");
  }
}

async function bookingsOn(tx: Tx, tenantId: string): Promise<boolean> {
  return (await readActiveApp(tx as never, tenantId, BOOKINGS_APP)).active;
}

async function freePlaces(tx: Tx, tenantId: string, sessionId: string, places: number): Promise<void> {
  await tx
    .update(schema.classSessions)
    .set({ taken: sql`greatest(${schema.classSessions.taken} - ${places}, 0)` })
    .where(and(eq(schema.classSessions.tenantId, tenantId), eq(schema.classSessions.id, sessionId)));
}

/** Unpaid holds past their time give their places back. */
export async function releaseExpiredHolds(tx: Tx, tenantId: string, sessionIds?: string[]): Promise<number> {
  const b = schema.classBookings;
  const released = await tx
    .update(b)
    .set({ status: "cancelled", cancelledBy: "expired", updatedAt: new Date() })
    .where(
      and(
        eq(b.tenantId, tenantId),
        eq(b.status, "held"),
        lt(b.holdExpiresAt, new Date()),
        sessionIds ? inArray(b.sessionId, sessionIds) : undefined,
        sql`NOT EXISTS (SELECT 1 FROM orders o WHERE o.tenant_id = ${tenantId} AND o.id = ${b.orderId} AND o.payment_status IN ('paid', 'partially_refunded'))`,
      ),
    )
    .returning({ sessionId: b.sessionId, places: b.places });
  for (const r of released) await freePlaces(tx, tenantId, r.sessionId, r.places);
  return released.length;
}

/** Takes places in one session, or nothing: the single guard against overselling. */
export async function takePlaces(tx: Tx, tenantId: string, sessionId: string, places: number): Promise<boolean> {
  const s = schema.classSessions;
  const taken = await tx
    .update(s)
    .set({ taken: sql`${s.taken} + ${places}` })
    .where(and(eq(s.tenantId, tenantId), eq(s.id, sessionId), eq(s.status, "scheduled"), gt(s.startsAt, new Date()), sql`${s.capacity} - ${s.taken} >= ${places}`))
    .returning({ id: s.id });
  return taken.length === 1;
}

/** Every session a monthly pass starting with `first` covers. */
export async function passSessions(tx: Tx, tenantId: string, classId: string, first: Date) {
  const s = schema.classSessions;
  return tx
    .select({ id: s.id, startsAt: s.startsAt, taken: s.taken, capacity: s.capacity })
    .from(s)
    .where(and(eq(s.tenantId, tenantId), eq(s.classId, classId), eq(s.status, "scheduled"), gte(s.startsAt, first), lt(s.startsAt, addMonth(first))))
    .orderBy(asc(s.startsAt));
}

/**
 * The properties and quantity of a cart line for a class variant, checked against the sessions as they are now. Dates the
 * line already holds are kept. Places are not taken here: that happens when the order is placed.
 */
export async function prepareBookingLine(
  tx: Tx,
  tenantId: string,
  cls: VariantClass,
  requested: unknown,
  existing: unknown,
): Promise<{ properties: { booking: BookingLineProps }; quantity: number }> {
  if (cls.status !== "active" || !(await bookingsOn(tx, tenantId))) throw new Error("Bad Request: This class is not open for booking.");
  const asked = readBookingProps(requested);
  if (!asked) throw new Error("Bad Request: Choose a date for this class on its product page.");
  const kept = cls.isPass ? [] : (readBookingProps(existing)?.sessions ?? []);
  const wanted = new Map(kept.map((s) => [s.id, s.places]));
  for (const s of cls.isPass ? asked.sessions.slice(0, 1) : asked.sessions) {
    const places = cls.isPass ? 1 : Math.floor(Number(s.places) || 1);
    if (places < 1 || places > 20) throw new Error("Bad Request: You can book 1 to 20 places at a time.");
    wanted.set(s.id, places);
  }
  await releaseExpiredHolds(tx, tenantId, [...wanted.keys()]);
  const s = schema.classSessions;
  const rows = await tx
    .select({ id: s.id, startsAt: s.startsAt, capacity: s.capacity, taken: s.taken, status: s.status })
    .from(s)
    .where(and(eq(s.tenantId, tenantId), eq(s.classId, cls.classId), inArray(s.id, [...wanted.keys()])));
  const sessions = rows
    .filter((r) => r.status === "scheduled" && r.startsAt > new Date())
    .map((r) => ({ id: r.id, startsAt: r.startsAt.toISOString(), places: wanted.get(r.id) ?? 0, free: r.capacity - r.taken }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  // A date the line already held that has since passed is simply dropped; one asked for now must be open.
  for (const a of asked.sessions.slice(0, cls.isPass ? 1 : undefined)) {
    const found = sessions.find((x) => x.id === a.id);
    if (!found || found.free < found.places) throw new Error(FULL_MESSAGE);
  }
  if (cls.isPass) {
    const month = await passSessions(tx, tenantId, cls.classId, new Date(sessions[0]?.startsAt ?? 0));
    if (month.some((m) => m.capacity - m.taken < 1)) throw new Error("Bad Request: One of the classes in that month is full. Choose a later start date.");
  }
  const booking = { timeZone: isTimeZone(asked.timeZone) ? asked.timeZone : "UTC", sessions: sessions.map(({ id, startsAt, places }) => ({ id, startsAt, places })) };
  return { properties: { booking }, quantity: booking.sessions.reduce((n, x) => n + x.places, 0) };
}

export interface BookingOrderLine {
  orderItemId: string;
  variantId: string;
  quantity: number;
  /** What the shopper pays for the line after discounts, minor units. */
  amount: number;
  properties: unknown;
}

/** Holds the places for an order's class lines, inside the order's transaction. Throws, and so rolls back, when full. */
export async function holdPlacesForOrder(
  tx: Tx,
  tenantId: string,
  input: { orderId: string; customerId: string; holdMinutes: number; lines: BookingOrderLine[] },
): Promise<void> {
  const classes = await classesForVariants(tx, tenantId, input.lines.map((l) => l.variantId));
  if (classes.size === 0) return;
  if (!(await bookingsOn(tx, tenantId))) throw new Error("Bad Request: This class is not open for booking.");
  const wanted: Array<{ sessionId: string; places: number; line: BookingOrderLine; amount: number; passId: string | null; passEndsAt: Date | null; timeZone: string }> = [];
  for (const line of input.lines) {
    const cls = classes.get(line.variantId);
    if (!cls) continue;
    const props = readBookingProps(line.properties);
    if (!props || cls.status !== "active") throw new Error("Bad Request: Choose a date for your class again.");
    let sessions = props.sessions.map((s) => ({ id: s.id, places: s.places }));
    let passId: string | null = null;
    let passEndsAt: Date | null = null;
    if (cls.isPass) {
      const [first] = await tx.select({ startsAt: schema.classSessions.startsAt }).from(schema.classSessions).where(and(eq(schema.classSessions.tenantId, tenantId), eq(schema.classSessions.id, props.sessions[0]?.id ?? ""), eq(schema.classSessions.classId, cls.classId)));
      if (!first) throw new Error(FULL_MESSAGE);
      sessions = (await passSessions(tx, tenantId, cls.classId, first.startsAt)).map((s) => ({ id: s.id, places: 1 }));
      passId = crypto.randomUUID();
      passEndsAt = addMonth(first.startsAt);
    } else if (sessions.reduce((n, s) => n + s.places, 0) !== line.quantity) {
      throw new Error("Bad Request: Your class dates changed. Remove the class from your cart and book it again.");
    }
    if (sessions.length === 0) throw new Error(FULL_MESSAGE);
    const units = sessions.reduce((n, s) => n + s.places, 0);
    sessions.forEach((s, i) => {
      // The line's price shared over its places; the first takes the rounding.
      const share = Math.floor(line.amount / units) * s.places + (i === 0 ? line.amount % units : 0);
      wanted.push({ sessionId: s.id, places: s.places, line, amount: share, passId, passEndsAt, timeZone: props.timeZone });
    });
  }
  // One order of sessions for everyone, so two carts holding the same two classes cannot deadlock.
  wanted.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
  await releaseExpiredHolds(tx, tenantId, wanted.map((w) => w.sessionId));
  const holdExpiresAt = new Date(Date.now() + input.holdMinutes * 60_000);
  for (const w of wanted) {
    // The class must also be the line's own: a session id from another class takes nothing.
    const [own] = await tx.select({ classId: schema.classSessions.classId }).from(schema.classSessions).where(and(eq(schema.classSessions.tenantId, tenantId), eq(schema.classSessions.id, w.sessionId)));
    if (own?.classId !== classes.get(w.line.variantId)?.classId || !(await takePlaces(tx, tenantId, w.sessionId, w.places))) throw new Error(FULL_MESSAGE);
    await tx.insert(schema.classBookings).values({
      tenantId,
      sessionId: w.sessionId,
      orderId: input.orderId,
      orderItemId: w.line.orderItemId,
      customerId: input.customerId,
      places: w.places,
      holdExpiresAt,
      passId: w.passId,
      passEndsAt: w.passEndsAt,
      amount: w.amount,
      shopperTimezone: w.timeZone,
    });
  }
}

/**
 * Gives back every place an order holds (dropped, cancelled or fully refunded). Returns each line's choice, so an unpaid
 * order's lines can go back into the cart as they were.
 */
export async function releaseOrderBookings(tx: Tx, tenantId: string, orderId: string, by: "expired" | "order"): Promise<Map<string, { booking: BookingLineProps }>> {
  const b = schema.classBookings;
  const rows = await tx
    .update(b)
    .set({ status: "cancelled", cancelledBy: by, updatedAt: new Date() })
    .where(and(eq(b.tenantId, tenantId), eq(b.orderId, orderId), sql`${b.status} <> 'cancelled'`))
    .returning({ sessionId: b.sessionId, places: b.places });
  for (const r of rows) await freePlaces(tx, tenantId, r.sessionId, r.places);
  const choices = new Map<string, { booking: BookingLineProps }>();
  if (by !== "expired") return choices;
  // Everything a dropped order held, including holds that had already run out, so its cart lines keep their dates.
  const held = await tx
    .select({ sessionId: b.sessionId, places: b.places, orderItemId: b.orderItemId, timeZone: b.shopperTimezone })
    .from(b)
    .where(and(eq(b.tenantId, tenantId), eq(b.orderId, orderId), eq(b.cancelledBy, "expired")));
  for (const r of held) {
    const [s] = await tx.select({ startsAt: schema.classSessions.startsAt }).from(schema.classSessions).where(and(eq(schema.classSessions.tenantId, tenantId), eq(schema.classSessions.id, r.sessionId)));
    if (!s) continue;
    const entry = choices.get(r.orderItemId) ?? { booking: { timeZone: r.timeZone, sessions: [] } };
    entry.booking.sessions.push({ id: r.sessionId, startsAt: s.startsAt.toISOString(), places: r.places });
    choices.set(r.orderItemId, entry);
  }
  for (const c of choices.values()) c.booking.sessions.sort((a, x) => a.startsAt.localeCompare(x.startsAt));
  return choices;
}

/** Releases one booking's places. False when it was already cancelled. */
export async function cancelBookingRow(tx: Tx, tenantId: string, id: string, patch: { cancelledBy: string; refundStatus?: "requested" | "none"; noticeDue?: string | null }): Promise<boolean> {
  const b = schema.classBookings;
  const [row] = await tx
    .update(b)
    .set({ status: "cancelled", updatedAt: new Date(), ...patch })
    .where(and(eq(b.tenantId, tenantId), eq(b.id, id), sql`${b.status} <> 'cancelled'`))
    .returning({ sessionId: b.sessionId, places: b.places });
  if (row) await freePlaces(tx, tenantId, row.sessionId, row.places);
  return Boolean(row);
}

/**
 * Confirms a paid order's places (idempotent). A payment that arrives after its hold ran out takes the places again; if
 * the class filled up meanwhile, the booking stays cancelled and a refund is put to the merchant.
 */
export async function confirmBookingsForOrder(tx: Tx, tenantId: string, orderId: string): Promise<void> {
  const [order] = await tx.select({ paymentStatus: schema.orders.paymentStatus, status: schema.orders.status }).from(schema.orders).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)));
  if (!order || order.status === "cancelled" || !PAID_STATUSES.includes(order.paymentStatus)) return;
  const b = schema.classBookings;
  await tx.update(b).set({ status: "confirmed", holdExpiresAt: null, updatedAt: new Date() }).where(and(eq(b.tenantId, tenantId), eq(b.orderId, orderId), eq(b.status, "held")));
  const late = await tx.select().from(b).where(and(eq(b.tenantId, tenantId), eq(b.orderId, orderId), eq(b.status, "cancelled"), eq(b.cancelledBy, "expired"))).for("update");
  for (const row of late) {
    const got = await takePlaces(tx, tenantId, row.sessionId, row.places);
    await tx
      .update(b)
      .set(got ? { status: "confirmed", cancelledBy: null, holdExpiresAt: null, updatedAt: new Date() } : { cancelledBy: "full", refundStatus: "requested", noticeDue: "cancelled", updatedAt: new Date() })
      .where(and(eq(b.tenantId, tenantId), eq(b.id, row.id)));
    if (!got) {
      await tx.insert(schema.orderEvents).values({ tenantId, orderId, type: "booking.full", message: "Payment arrived after the class filled up. A refund is waiting for your approval in Bookings.", actorType: "system", data: {} });
    }
  }
  // Confirmed places are the delivery: the class lines count as fulfilled, as digital ones do.
  await tx.execute(sql`UPDATE order_items i SET fulfilled_qty = i.quantity WHERE i.tenant_id = ${tenantId} AND i.order_id = ${orderId}
    AND EXISTS (SELECT 1 FROM class_bookings cb WHERE cb.tenant_id = i.tenant_id AND cb.order_item_id = i.id AND cb.status = 'confirmed')`);
  await tx.execute(sql`UPDATE orders o SET fulfillment_status = 'fulfilled', updated_at = now() WHERE o.tenant_id = ${tenantId} AND o.id = ${orderId} AND o.fulfillment_status <> 'fulfilled'
    AND EXISTS (SELECT 1 FROM class_bookings cb WHERE cb.tenant_id = o.tenant_id AND cb.order_id = o.id AND cb.status = 'confirmed')
    AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id AND i.fulfilled_qty < i.quantity)`);
}
