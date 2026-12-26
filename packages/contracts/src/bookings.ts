/** Shapes shared by the Bookings app (ADR-073): the admin screens, the product page and the server. */
import { oc } from "@orpc/contract";
import { z } from "zod";

export const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 18:30");
export const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date");

export const BookingClassInput = z.object({
  /** Present when editing an existing class; omitted when creating a new one. */
  id: z.string().uuid().optional(),
  productId: z.string().uuid(),
  passVariantId: z.string().uuid().nullable().default(null),
  joinUrl: z.string().trim().url().max(500).refine((u) => u.startsWith("https://"), "The joining link must start with https://"),
  durationMinutes: z.number().int().min(5).max(1440),
  capacity: z.number().int().min(1).max(10_000),
  /** Null for a class with one-off dates only. */
  weekly: z
    .object({
      time: HHMM,
      weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
      startsOn: ISO_DATE,
      endsOn: ISO_DATE.nullable().default(null),
    })
    .nullable()
    .default(null),
});
export type BookingClassInput = z.input<typeof BookingClassInput>;

export const BookingClass = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productTitle: z.string(),
  passVariantId: z.string().uuid().nullable(),
  joinUrl: z.string(),
  durationMinutes: z.number(),
  capacity: z.number(),
  timezone: z.string(),
  weekly: z.object({ time: z.string(), weekdays: z.array(z.number()), startsOn: z.string(), endsOn: z.string().nullable() }).nullable(),
  status: z.string(),
  restored: z.boolean().optional(),
});
export type BookingClass = z.infer<typeof BookingClass>;

export const ClassSession = z.object({
  id: z.string().uuid(),
  classId: z.string().uuid(),
  productTitle: z.string(),
  startsAt: z.string(),
  durationMinutes: z.number(),
  capacity: z.number(),
  taken: z.number(),
  status: z.string(),
});
export type ClassSession = z.infer<typeof ClassSession>;

export const ClassBooking = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  orderId: z.string().uuid(),
  orderNumber: z.string(),
  customerName: z.string(),
  customerEmail: z.string(),
  productTitle: z.string(),
  startsAt: z.string(),
  places: z.number(),
  status: z.string(),
  pass: z.boolean(),
  amount: z.number(),
  currency: z.string(),
  refundStatus: z.string(),
});
export type ClassBooking = z.infer<typeof ClassBooking>;

/** What a shopper chose on the product page; stored on the cart line. */
export const BookingChoice = z.object({
  timeZone: z.string().max(64),
  sessions: z.array(z.object({ id: z.string().uuid(), places: z.number().int().min(1).max(20).default(1) })).min(1).max(20),
});
export type BookingChoice = z.input<typeof BookingChoice>;

/** Store admin procedures of the Bookings app. */
const Ok = z.object({ ok: z.literal(true) });
const Id = z.object({ id: z.string().uuid() });

export const bookingsContract = {
  classes: oc.route({ method: "GET", path: "/admin/bookings/classes" }).output(z.object({ classes: z.array(BookingClass), timezone: z.string() })),
  saveClass: oc.route({ method: "PUT", path: "/admin/bookings/classes" }).input(BookingClassInput).output(BookingClass),
  archiveClass: oc.route({ method: "POST", path: "/admin/bookings/classes/{id}/archive" }).input(Id).output(Ok),
  addSession: oc.route({ method: "POST", path: "/admin/bookings/sessions" }).input(z.object({ classId: z.string().uuid(), date: ISO_DATE, time: HHMM })).output(Id),
  sessions: oc.route({ method: "GET", path: "/admin/bookings/sessions" }).input(z.object({ from: z.string().datetime(), to: z.string().datetime() })).output(z.object({ sessions: z.array(ClassSession) })),
  cancelSession: oc.route({ method: "POST", path: "/admin/bookings/sessions/{id}/cancel" }).input(Id).output(z.object({ cancelledBookings: z.number() })),
  list: oc
    .route({ method: "GET", path: "/admin/bookings" })
    .input(z.object({ sessionId: z.string().uuid().optional(), refunds: z.boolean().optional() }))
    .output(z.object({ bookings: z.array(ClassBooking) })),
  decideRefund: oc.route({ method: "POST", path: "/admin/bookings/{id}/refund" }).input(Id.extend({ approve: z.boolean() })).output(Ok),
};
