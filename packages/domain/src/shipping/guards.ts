/**
 * Actions that change an order must not ignore a parcel that exists, or may exist, with a courier (ADR-067): the courier
 * would still collect it. Kept free of other domain imports so the state machines can use it.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db } from "@bs/db";

const b = schema.courierBookings;

/** A booking whose outcome is not known yet. Nothing else may ship the same units meanwhile. */
export async function assertNoPendingCourierBooking(tx: Db, tenantId: string, orderId: string): Promise<void> {
  const [row] = await tx
    .select({ id: b.id })
    .from(b)
    .where(and(eq(b.tenantId, tenantId), eq(b.orderId, orderId), inArray(b.status, ["booking", "unknown"])))
    .limit(1);
  if (row) throw new Error("Precondition: A courier booking for this order is not finished. Check or release it first");
}

/** A pending booking, or a booked parcel that has not finished its journey. */
export async function assertNoLiveCourierBooking(tx: Db, tenantId: string, orderId: string): Promise<void> {
  await assertNoPendingCourierBooking(tx, tenantId, orderId);
  const [row] = await tx
    .select({ waybill: b.waybill })
    .from(b)
    .innerJoin(schema.fulfillments, and(eq(schema.fulfillments.tenantId, b.tenantId), eq(schema.fulfillments.id, b.fulfillmentId)))
    .where(
      and(
        eq(b.tenantId, tenantId),
        eq(b.orderId, orderId),
        eq(b.status, "booked"),
        sql`${schema.fulfillments.status} not in ('delivered', 'rto_delivered', 'cancelled')`,
      ),
    )
    .limit(1);
  if (row) throw new Error(`Precondition: Parcel ${row.waybill} is booked with the courier. Cancel that booking first`);
}
