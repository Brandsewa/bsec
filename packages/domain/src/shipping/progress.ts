/**
 * Applies what the courier reports to a shipment and its order (ADR-067). Every step goes through the state machines;
 * it only ever moves forward, and "delivered" does what the staff "Mark delivered" does, including cash on delivery.
 */
import { and, eq, sql } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { CourierProgress } from "@bs/shipping";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { transitionFulfillment, type FulfillmentTransitionEvent } from "../orders/fulfillment-state-machine.ts";
import { collectCashOnDelivery, walkOrder } from "../orders/manual-lifecycle.ts";

const E = {
  pickUp: { type: "fulfillment.pick_up" },
  transit: { type: "fulfillment.transit" },
  out: { type: "fulfillment.out_for_delivery" },
  deliver: { type: "fulfillment.deliver" },
  rto: { type: "fulfillment.rto" },
  rtoDone: { type: "fulfillment.rto_deliver" },
  cancel: { type: "fulfillment.cancel", reason: "Cancelled with the courier" },
} as const satisfies Record<string, FulfillmentTransitionEvent>;

/** The missing steps from where we are to where the courier says the parcel is; empty when that would go backwards. */
export function stepsTo(current: string, target: CourierProgress): FulfillmentTransitionEvent[] {
  const toTransit: Record<string, FulfillmentTransitionEvent[]> = { label_created: [E.pickUp, E.transit], picked_up: [E.transit] };
  const moving = current === "in_transit" || current === "out_for_delivery";
  const lead = toTransit[current] ?? [];
  const reachable = moving || lead.length > 0;
  switch (target) {
    case "label_created":
      return [];
    case "in_transit":
      return lead;
    case "out_for_delivery":
      return current === "out_for_delivery" || !reachable ? [] : [...lead, E.out];
    case "delivered":
      return reachable ? [...lead, E.deliver] : [];
    case "rto":
      return reachable ? [...lead, E.rto] : [];
    case "rto_delivered":
      if (current === "rto") return [E.rtoDone];
      return reachable ? [...lead, E.rto, E.rtoDone] : [];
    case "cancelled":
      return current === "label_created" ? [E.cancel] : [];
  }
}

export async function applyCourierProgress(
  rt: Runtime,
  ctx: TenantContext,
  tx: Db,
  input: { orderId: string; fulfillmentId: string; target: CourierProgress; notify: boolean; hasScans: boolean },
): Promise<void> {
  const [f] = await tx
    .select({ status: schema.fulfillments.status })
    .from(schema.fulfillments)
    .where(and(eq(schema.fulfillments.tenantId, ctx.tenantId), eq(schema.fulfillments.id, input.fulfillmentId)));
  if (!f) return;
  const steps = stepsTo(f.status, input.target);
  if (steps.length === 0) return;
  for (const step of steps) {
    // One "your order has shipped" email, at pick-up.
    await transitionFulfillment(rt, ctx, input.fulfillmentId, step, tx, {
      notify: input.notify && step.type === "fulfillment.pick_up",
      recordScan: !input.hasScans,
    });
  }
  if (input.target === "cancelled") return releaseUnits(tx, ctx.tenantId, input.fulfillmentId);
  if (input.target === "rto" || input.target === "rto_delivered") return;

  const [order] = await tx
    .select({ status: schema.orders.status })
    .from(schema.orders)
    .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.orderId)));
  if (!order || order.status === "cancelled" || order.status === "returned") return;
  const parcels = (
    await tx
      .select({ status: schema.fulfillments.status })
      .from(schema.fulfillments)
      .where(and(eq(schema.fulfillments.tenantId, ctx.tenantId), eq(schema.fulfillments.orderId, input.orderId)))
  ).filter((p) => p.status !== "cancelled");
  const [units] = await tx
    .select({
      ordered: sql<number>`coalesce(sum(${schema.orderItems.quantity}), 0)::int`,
      shipped: sql<number>`coalesce(sum(${schema.orderItems.fulfilledQty}), 0)::int`,
    })
    .from(schema.orderItems)
    .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, input.orderId)));
  const everyUnit = !!units && units.shipped >= units.ordered;
  const gone = parcels.every((p) => ["picked_up", "in_transit", "out_for_delivery", "delivered"].includes(p.status));
  const delivered = everyUnit && parcels.every((p) => p.status === "delivered");
  await walkOrder(rt, ctx, tx, input.orderId, order.status, delivered ? "delivered" : everyUnit && gone ? "fulfilled" : "partially_fulfilled");
  if (delivered) await collectCashOnDelivery(rt, ctx, tx, input.orderId);
}

/** A cancelled parcel's units are free to be shipped again. */
export async function releaseUnits(tx: Db, tenantId: string, fulfillmentId: string): Promise<void> {
  const lines = await tx
    .select()
    .from(schema.fulfillmentItems)
    .where(and(eq(schema.fulfillmentItems.tenantId, tenantId), eq(schema.fulfillmentItems.fulfillmentId, fulfillmentId)));
  for (const l of lines) {
    await tx
      .update(schema.orderItems)
      .set({ fulfilledQty: sql`greatest(${schema.orderItems.fulfilledQty} - ${l.quantity}, 0)` })
      .where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.id, l.orderItemId)));
  }
}
