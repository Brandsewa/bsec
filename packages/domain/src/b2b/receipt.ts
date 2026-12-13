import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { createLogger } from "../logger.ts";
import { advanceAdminOrder } from "../orders/manual-lifecycle.ts";
import { bad, dbOf, notFound, notifyStore, systemContext } from "./common.ts";
import type { Buyer } from "./companies.ts";
import { loadDelivery } from "./money.ts";
import { canConfirmReceipt, orderRow } from "./views.ts";

const logger = createLogger("b2b-receipt");

/**
 * The buyer confirms the goods arrived (plan section 2.2). Recorded once, with who said so, and the store is told. If the
 * store had not marked the order delivered yet, it is marked now, which starts the claim window and any "on delivery" or
 * "after delivery" due date. No money moves.
 */
export async function confirmGoodsReceived(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string }): Promise<void> {
  const done = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, input.id, true);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    // A second press, or a second contact of the company, changes nothing.
    if (order.receivedAt) return null;
    const delivery = await loadDelivery(tx, tenantId, order.orderId);
    if (order.status !== "placed" || !order.orderId || !canConfirmReceipt(null, delivery?.orderStatus ?? null)) {
      throw bad("You can confirm receipt once the whole order has been dispatched");
    }
    await tx.update(schema.b2bOrders).set({ receivedAt: new Date(), receivedBy: buyer.customerId, updatedAt: new Date() }).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, order.id)));
    await tx.insert(schema.orderEvents).values({ tenantId, orderId: order.orderId, type: "b2b.receipt_confirmed", message: "The buyer confirmed the goods were received", actorType: "customer", actorId: null });
    await tx.insert(schema.auditLogs).values({ tenantId, actorType: "customer", actorId: null, action: "b2b.receipt_confirmed", targetType: "b2b_order", targetId: order.id, diff: { number: order.number, customerId: buyer.customerId } });
    return { number: order.number, orderId: order.orderId, markDelivered: delivery?.orderStatus === "fulfilled" };
  });
  if (!done) return;
  if (done.markDelivered) {
    // The confirmation stands even if the order cannot be moved on; the store can still mark it delivered itself.
    await advanceAdminOrder(rt, systemContext(tenantId), { id: done.orderId, to: "delivered" }).catch((err: unknown) => {
      logger.warn({ err, tenantId, orderId: done.orderId }, "b2b receipt confirmed but the order was not marked delivered");
    });
  }
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_reply", eventRef: `b2b_received_${input.id}`, title: `${done.number} was received`, body: `${buyer.company.name} confirmed the goods arrived.`, b2bOrderId: input.id });
}
