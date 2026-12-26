import { sql } from "drizzle-orm";
import { bigint, check, date, index, integer, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { products } from "./catalog.ts";
import { customers } from "./customers.ts";

/**
 * Bookings app (ADR-073, docs/BOOKINGS-PLAN.md). A class hangs off a product; sessions are dated sittings; a class booking
 * takes places in one session. `class_sessions.taken` changes only through guarded updates, so a session cannot be
 * oversold.
 */
export const bookingClasses = tenantTable(
  "booking_classes",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    productId: uuid("product_id").notNull(),
    /** The variant sold as a month's pass; every other variant books one class. No foreign key: a deleted one stops matching. */
    passVariantId: uuid("pass_variant_id"),
    joinUrl: text("join_url").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    capacity: integer("capacity").notNull(),
    /** IANA zone the weekly wall-clock time is in. */
    timezone: text("timezone").notNull(),
    /** Set for a weekly class: the local time "HH:MM" and the first and (optional) last local date. */
    weeklyTime: text("weekly_time"),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
    /** A weekly class runs on these ISO weekdays (1 = Monday). */
    weekdays: integer("weekdays").array().notNull().default(sql`'{}'::integer[]`),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("booking_classes_tenant_id_uniq").on(t.tenantId, t.id),
    unique("booking_classes_tenant_product_uniq").on(t.tenantId, t.productId),
    check("booking_classes_status_chk", sql`${t.status} in ('active', 'archived')`),
    check("booking_classes_numbers_chk", sql`${t.capacity} between 1 and 10000 and ${t.durationMinutes} between 5 and 1440`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.productId, target: products, name: "booking_classes_product_fk", onDelete: "cascade" }),
  ],
);

export const classSessions = tenantTable(
  "class_sessions",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    classId: uuid("class_id").notNull(),
    /** The local date a weekly session was generated for, so it is never generated twice. Null for one added by hand. */
    localDate: date("local_date"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    capacity: integer("capacity").notNull(),
    taken: integer("taken").notNull().default(0),
    status: text("status").notNull().default("scheduled"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("class_sessions_tenant_id_uniq").on(t.tenantId, t.id),
    unique("class_sessions_weekly_uniq").on(t.tenantId, t.classId, t.localDate),
    index("class_sessions_tenant_start_idx").on(t.tenantId, t.startsAt),
    check("class_sessions_status_chk", sql`${t.status} in ('scheduled', 'cancelled')`),
    check("class_sessions_taken_chk", sql`${t.taken} >= 0`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.classId, target: bookingClasses, name: "class_sessions_class_fk", onDelete: "cascade" }),
  ],
);

export const classBookings = tenantTable(
  "class_bookings",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    sessionId: uuid("session_id").notNull(),
    /** No foreign keys to the order: a dropped unpaid order releases its places in the same transaction. */
    orderId: uuid("order_id").notNull(),
    orderItemId: uuid("order_item_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    places: integer("places").notNull().default(1),
    /** held (awaiting payment) | confirmed | cancelled */
    status: text("status").notNull().default("held"),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    /** Shared by the bookings of one monthly pass; its first and last day, for the renewal reminder. */
    passId: uuid("pass_id"),
    passEndsAt: timestamp("pass_ends_at", { withTimezone: true }),
    /** What this booking cost, in minor units: what a refund of it would return. */
    amount: bigint("amount", { mode: "number" }).notNull().default(0),
    shopperTimezone: text("shopper_timezone").notNull(),
    /** none | requested | approved | declined */
    refundStatus: text("refund_status").notNull().default("none"),
    cancelledBy: text("cancelled_by"),
    rescheduleCount: integer("reschedule_count").notNull().default(0),
    confirmationSentAt: timestamp("confirmation_sent_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    /** A cancellation or move the shopper has not been told about yet. */
    noticeDue: text("notice_due"),
    renewalSentAt: timestamp("renewal_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("class_bookings_tenant_id_uniq").on(t.tenantId, t.id),
    index("class_bookings_session_idx").on(t.tenantId, t.sessionId),
    index("class_bookings_order_idx").on(t.tenantId, t.orderId),
    index("class_bookings_customer_idx").on(t.tenantId, t.customerId),
    check("class_bookings_status_chk", sql`${t.status} in ('held', 'confirmed', 'cancelled')`),
    check("class_bookings_refund_chk", sql`${t.refundStatus} in ('none', 'requested', 'approved', 'declined')`),
    check("class_bookings_places_chk", sql`${t.places} > 0`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.sessionId, target: classSessions, name: "class_bookings_session_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.customerId, target: customers, name: "class_bookings_customer_fk", onDelete: "cascade" }),
  ],
);
