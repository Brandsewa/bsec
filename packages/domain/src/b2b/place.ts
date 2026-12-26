import { must } from "./common.ts";
import { and, eq, sql } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { createAdminDraftOrder } from "../admin/orders.ts";
import { commitReservation } from "../catalog/inventory-reservations.ts";
import { bad, dbOf, systemContext, type Tx } from "./common.ts";
import { advanceOf, afterFullyPaid, computeMoney, loadPayments, syncOrderPayment } from "./money.ts";
import { orderLines, orderRow } from "./views.ts";

/** Variants the company's price list lets be ordered in any quantity (the quantity override), whatever the stock. */
export async function unlimitedStockVariants(tx: Tx, tenantId: string, priceListId: string | null): Promise<Set<string>> {
  if (!priceListId) return new Set();
  const rows = await tx.select({ variantId: schema.priceListItems.variantId }).from(schema.priceListItems).where(and(eq(schema.priceListItems.tenantId, tenantId), eq(schema.priceListItems.priceListId, priceListId), eq(schema.priceListItems.ignoreStock, true)));
  return new Set(rows.map((r) => r.variantId));
}

/** Refuses when a tracked product no longer has the quantity on the sales order (backorders, pre-orders and the quantity override may sell). */
export async function assertInStock(tx: Tx, tenantId: string, id: string): Promise<void> {
  const [company] = await tx
    .select({ priceListId: schema.b2bCompanies.priceListId })
    .from(schema.b2bOrders)
    .innerJoin(schema.b2bCompanies, and(eq(schema.b2bCompanies.tenantId, schema.b2bOrders.tenantId), eq(schema.b2bCompanies.id, schema.b2bOrders.companyId)))
    .where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id)))
    .limit(1);
  const unlimited = await unlimitedStockVariants(tx, tenantId, company?.priceListId ?? null);
  const lines = (await orderLines(tx, tenantId, id)).filter((l) => l.quantity > 0 && l.variantId && !unlimited.has(l.variantId));
  const wanted = new Map<string, number>();
  for (const line of lines) wanted.set(must(line.variantId), (wanted.get(must(line.variantId)) ?? 0) + line.quantity);
  for (const line of lines) {
    const [variant] = await tx.select({ track: schema.variants.trackInventory, backorder: schema.variants.allowBackorder, preorder: schema.variants.preorderEnabled }).from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.id, must(line.variantId)))).limit(1);
    if (!variant?.track || variant.backorder || variant.preorder) continue;
    const [level] = await tx.select({ free: sql<number>`coalesce(sum(${schema.inventoryLevels.available}), 0)::int` }).from(schema.inventoryLevels).where(and(eq(schema.inventoryLevels.tenantId, tenantId), eq(schema.inventoryLevels.variantId, must(line.variantId))));
    if (Number(level?.free ?? 0) < must(wanted.get(must(line.variantId)))) throw bad(`${line.productTitle} is out of stock. Ask the seller to revise the sales order.`);
  }
}

/**
 * Turns an accepted sales order into an ordinary order at exactly the agreed prices. Runs once: the status is claimed
 * first, and the B2B record is updated inside the order's own transaction. Returns the order id.
 */
export async function placeB2bOrder(rt: Runtime, tenantId: string, id: string): Promise<string> {
  const db = dbOf(rt);
  const ready = await withTenant(db, tenantId, async (tx) => {
    const order = await orderRow(tx, tenantId, id, true);
    if (order.status === "placed" && order.orderId) return { done: order.orderId };
    if (order.status !== "so_sent") throw bad("This sales order is not waiting to be placed");
    const money = computeMoney(order, await loadPayments(tx, tenantId, id), [], null);
    if (money.verified + money.submitted < advanceOf(order)) throw bad("The advance has not been paid yet");
    const lines = (await orderLines(tx, tenantId, id)).filter((l) => l.quantity > 0);
    if (lines.length === 0) throw bad("There is nothing left to order");
    if (lines.some((l) => !l.variantId)) throw bad("A product on this sales order no longer exists. The seller needs to send it again.");
    const [buyer] = order.customerId
      ? await tx.select({ email: schema.customers.email, phone: schema.customers.phone }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.id, order.customerId))).limit(1)
      : [];
    if (!buyer) throw bad("The buyer's account no longer exists");
    await tx.update(schema.b2bOrders).set({ status: "placing", updatedAt: new Date() }).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id)));
    return { order, lines, buyer };
  });
  if ("done" in ready) return must(ready.done);

  const { order, lines, buyer } = ready;
  const shippingAddress = order.shippingAddress as Record<string, unknown>;
  const billing = (order.billingAddress as Record<string, unknown> | null) ?? shippingAddress;
  const [company] = await withTenant(db, tenantId, (tx) => tx.select({ name: schema.b2bCompanies.name, gstin: schema.b2bCompanies.gstin, priceListId: schema.b2bCompanies.priceListId }).from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, order.companyId))).limit(1));
  const charges = order.shippingAmount + order.packagingAmount + order.otherAmount;
  let fullyPaid = false;
  let orderId = "";
  try {
    await createAdminDraftOrder(
      rt,
      systemContext(tenantId),
      {
        customerId: order.customerId,
        email: String(buyer.email),
        phone: buyer.phone ?? (shippingAddress.phone as string | undefined) ?? "",
        shippingAddress,
        // The buyer's business name and GSTIN go on the invoice.
        billingAddress: { ...billing, companyName: company?.name, ...(company?.gstin ? { taxId: company.gstin } : {}) },
        items: lines.map((l) => ({ variantId: must(l.variantId), quantity: l.quantity, unitPriceOverride: l.unitPrice, unitPriceOverrideReason: `B2B ${order.number}` })),
        shippingOverride: { amount: charges, reason: `B2B ${order.number}: freight and other charges` },
        paymentOutcome: "pending",
        notes: [`B2B order ${order.number}`, order.buyerPoNumber ? `Buyer PO ${order.buyerPoNumber}` : ""].filter(Boolean).join(". "),
        tags: ["b2b"],
      },
      {
        source: "b2b",
        contactOnFile: true,
        unlimitedStockVariantIds: await withTenant(db, tenantId, (tx) => unlimitedStockVariants(tx, tenantId, company?.priceListId ?? null)),
        extraCharges: [
          { label: "Packaging", amount: order.packagingAmount },
          { label: order.otherLabel?.trim() || "Other charges", amount: order.otherAmount },
        ],
        maxShippingPaise: 1_000_000_000,
        onCreated: async (tx, created) => {
          if (created.grandTotal !== order.grandTotal) throw bad("Tax or price settings changed since this sales order was sent. The seller needs to send it again.");
          orderId = created.id;
          await commitReservation(tx, tenantId, { orderId: created.id });
          await tx.update(schema.orders).set({ status: "confirmed", updatedAt: new Date() }).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, created.id)));
          const [updated] = await tx.update(schema.b2bOrders).set({ status: "placed", orderId: created.id, placedAt: new Date(), updatedAt: new Date() }).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id))).returning();
          fullyPaid = await syncOrderPayment(tx, tenantId, must(updated));
        },
      },
    );
  } catch (err) {
    await withTenant(db, tenantId, (tx) => tx.update(schema.b2bOrders).set({ status: "so_sent", updatedAt: new Date() }).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id), eq(schema.b2bOrders.status, "placing"))));
    const message = err instanceof Error ? err.message : "";
    if (message.startsWith("Bad Request")) throw err;
    if (/stock/i.test(message)) throw bad("Some items no longer have enough stock. The seller needs to revise the sales order.");
    throw err;
  }

  await rt._jobs?.send(QUEUE_NAMES.ORDER_CREATED, { orderId, tenantId });
  if (fullyPaid) await afterFullyPaid(rt, tenantId, orderId, order.customerId);
  return orderId;
}
