import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  createRuntime,
  provisionTenant,
  createAdminDraftOrder,
  cancelAdminOrder,
  archiveOrders,
  unarchiveOrders,
  deleteOrders,
  listAdminOrders,
  getAdminOrderStats,
  getAdminOrderDetail,
  createAdminOrderInvoice,
  createAdminFulfillment,
  postOrderEvent,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { createActiveProduct, createDeliveredCodOrder } from "./helpers/factories.ts";

let env: TestDb;
let rt: Runtime;
let rtWeb: Runtime;
let ctxOwner: TenantContext;
let ctxRestricted: TenantContext;
let testVariantId: string;
let testLocationId: string;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 10 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 10 });

  const tenant = await provisionTenant(rt, {
    storeName: "Archive Delete Store",
    slug: "archive-delete-store",
    owner: { email: "owner@archive-del.test", name: "Archive Owner" },
    planCode: "starter",
    source: "platform_admin",
  });

  ctxOwner = {
    tenantId: tenant.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: tenant.ownerId },
    roles: ["store_owner"],
    permissions: [...STORE_PERMISSIONS],
    requestId: "req-archive-owner",
  };

  ctxRestricted = {
    tenantId: tenant.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: "staff-restricted-01" },
    roles: ["store_staff"],
    // Has orders.read and orders.write, but NOT orders.delete
    permissions: STORE_PERMISSIONS.filter((p) => p !== "orders.delete"),
    requestId: "req-archive-restricted",
  };

  const prod = await createActiveProduct(rtWeb, ctxOwner, {
    title: "Archive Test Item",
    stock: 1000,
    price: 5000,
  });
  testVariantId = prod.variantId;
  testLocationId = prod.locationId;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("Order Archiving & Unarchiving", () => {
  it("refuses to archive an open order", async () => {
    const draft = await createAdminDraftOrder(rtWeb, ctxOwner, {
      email: "archive-open@test.com",
      phone: "+919876543210",
      shippingAddress: { line1: "123 Main St", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
      items: [{ variantId: testVariantId, quantity: 1 }],
    });

    const res = await archiveOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });
    expect(res.successCount).toBe(0);
    expect(res.skippedCount).toBe(1);
    expect(res.results[0]!.ok).toBe(false);
    expect(res.results[0]!.reason).toContain("Order is still open");
  });

  it("archives a terminal order and reflects in listAdminOrders views and stats", async () => {
    const delivered = await createDeliveredCodOrder(rtWeb, ctxOwner, {
      variantId: testVariantId,
      quantity: 1,
      locationId: testLocationId,
    });

    const initialStats = await getAdminOrderStats(rtWeb, ctxOwner);
    const initialGstInvoices = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) =>
      tx.select().from(schema.invoices).where(eq(schema.invoices.orderId, delivered.orderId)),
    );
    const initialLedgerEntries = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) =>
      tx.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.sourceId, delivered.orderId)),
    );

    // Archive the delivered order
    const archiveRes = await archiveOrders(rtWeb, ctxOwner, { ids: [delivered.orderId] });
    expect(archiveRes.successCount).toBe(1);
    expect(archiveRes.skippedCount).toBe(0);
    expect(archiveRes.results[0]!.ok).toBe(true);

    // Order detail shows archivedAt and archivedBy
    const detail = await getAdminOrderDetail(rtWeb, ctxOwner, { id: delivered.orderId });
    expect(detail.order.archivedAt).not.toBeNull();
    expect(detail.order.archivedBy).toBe(ctxOwner.actor.type === "staff" ? ctxOwner.actor.userId : null);

    // Order is excluded from default/open views
    const openOrders = await listAdminOrders(rtWeb, ctxOwner, { view: "open" });
    expect(openOrders.items.some((o) => o.id === delivered.orderId)).toBe(false);

    // Order appears in archived view
    const archivedOrders = await listAdminOrders(rtWeb, ctxOwner, { view: "archived" });
    const foundArchived = archivedOrders.items.find((o) => o.id === delivered.orderId);
    expect(foundArchived).toBeDefined();
    expect(foundArchived?.archivedAt).not.toBeNull();

    // Stats count active orders (archived_at is null) while preserving grandTotal revenue
    const updatedStats = await getAdminOrderStats(rtWeb, ctxOwner);
    expect(updatedStats.totalOrders).toBe(initialStats.totalOrders - 1);
    expect(updatedStats.totalRevenue).toBe(initialStats.totalRevenue);

    // GST invoice and financial ledger totals remain strictly intact
    const postGstInvoices = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) =>
      tx.select().from(schema.invoices).where(eq(schema.invoices.orderId, delivered.orderId)),
    );
    const postLedgerEntries = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) =>
      tx.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.sourceId, delivered.orderId)),
    );
    expect(postGstInvoices.length).toBe(initialGstInvoices.length);
    expect(postLedgerEntries.length).toBe(initialLedgerEntries.length);

    // Unarchive restores the order
    const unarchiveRes = await unarchiveOrders(rtWeb, ctxOwner, { ids: [delivered.orderId] });
    expect(unarchiveRes.successCount).toBe(1);
    expect(unarchiveRes.skippedCount).toBe(0);

    const restoredDetail = await getAdminOrderDetail(rtWeb, ctxOwner, { id: delivered.orderId });
    expect(restoredDetail.order.archivedAt).toBeNull();
    expect(restoredDetail.order.archivedBy).toBeNull();

    const restoredClosed = await listAdminOrders(rtWeb, ctxOwner, { view: "closed" });
    expect(restoredClosed.items.some((o) => o.id === delivered.orderId)).toBe(true);
  });

  it("skips already archived order gracefully with reason", async () => {
    const draft = await createAdminDraftOrder(rtWeb, ctxOwner, {
      email: "dup-archive@test.com",
      phone: "+919876543210",
      shippingAddress: { line1: "123 Main St", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
      items: [{ variantId: testVariantId, quantity: 1 }],
    });
    await cancelAdminOrder(rtWeb, ctxOwner, { id: draft.orderId, reason: "Cancel for archive" });

    await archiveOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });

    // Attempt archive again
    const reArchive = await archiveOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });
    expect(reArchive.successCount).toBe(0);
    expect(reArchive.skippedCount).toBe(1);
    expect(reArchive.results[0]!.ok).toBe(false);
    expect(reArchive.results[0]!.reason).toContain("already archived");
  });
});

describe("Order deletion rules", () => {
  it("refuses to delete order that is NOT archived", async () => {
    const draft = await createAdminDraftOrder(rtWeb, ctxOwner, {
      email: "not-archived@test.com",
      phone: "+919876543210",
      shippingAddress: { line1: "123 Main St", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
      items: [{ variantId: testVariantId, quantity: 1 }],
    });
    await cancelAdminOrder(rtWeb, ctxOwner, { id: draft.orderId, reason: "Cancel test" });

    const delRes = await deleteOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });
    expect(delRes.successCount).toBe(0);
    expect(delRes.skippedCount).toBe(1);
    expect(delRes.results[0]!.reason).toBe("Order must be archived before it can be deleted");
  });

  it("denies orders.delete to staff without orders.delete permission", async () => {
    const draft = await createAdminDraftOrder(rtWeb, ctxOwner, {
      email: "denied-delete@test.com",
      phone: "+919876543210",
      shippingAddress: { line1: "123 Main St", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
      items: [{ variantId: testVariantId, quantity: 1 }],
    });
    await cancelAdminOrder(rtWeb, ctxOwner, { id: draft.orderId, reason: "Cancelled" });
    await archiveOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });

    await expect(deleteOrders(rtWeb, ctxRestricted, { ids: [draft.orderId] })).rejects.toThrow(
      /Forbidden.*orders\.delete/,
    );
  });
});

describe("Deleting archived orders whatever their status", () => {
  const archivedDraft = async (email: string, extra: Record<string, unknown> = {}) =>
    createAdminDraftOrder(rtWeb, ctxOwner, {
      email,
      phone: "+919876543210",
      shippingAddress: { line1: "123 Main St", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
      items: [{ variantId: testVariantId, quantity: 1 }],
      ...extra,
    });

  it("deletes a paid, delivered, invoiced order and nets its finance entries to zero", async () => {
    const delivered = await createDeliveredCodOrder(rtWeb, ctxOwner, {
      variantId: testVariantId,
      quantity: 1,
      locationId: testLocationId,
    });
    await createAdminOrderInvoice(rtWeb, ctxOwner, { id: delivered.orderId });
    await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) => postOrderEvent(tx, ctxOwner.tenantId, delivered.orderId));
    const where = and(
      eq(schema.ledgerEntries.tenantId, ctxOwner.tenantId),
      eq(schema.ledgerEntries.sourceId, delivered.orderId),
    );
    const before = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) => tx.select().from(schema.ledgerEntries).where(where));
    expect(before.length).toBeGreaterThan(0);

    await archiveOrders(rtWeb, ctxOwner, { ids: [delivered.orderId] });
    const res = await deleteOrders(rtWeb, ctxOwner, { ids: [delivered.orderId] });
    expect(res.results).toEqual([{ id: delivered.orderId, ok: true }]);

    await expect(getAdminOrderDetail(rtWeb, ctxOwner, { id: delivered.orderId })).rejects.toThrow(/Order not found/);
    const after = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) => tx.select().from(schema.ledgerEntries).where(where));
    expect(after).toHaveLength(before.length * 2);
    const net = new Map<string, number>();
    for (const e of after) {
      net.set(e.debit, (net.get(e.debit) ?? 0) + Number(e.amount));
      net.set(e.credit, (net.get(e.credit) ?? 0) - Number(e.amount));
    }
    expect([...net.values()].every((v) => v === 0)).toBe(true);
    const invoices = await withTenant(rtWeb._db.db, ctxOwner.tenantId, (tx) =>
      tx.select().from(schema.invoices).where(eq(schema.invoices.orderId, delivered.orderId)),
    );
    expect(invoices).toHaveLength(0);
  });

  it("deletes orders that have a shipment, a return, discounts and payment records", async () => {
    const draft = await archivedDraft("everything@test.com", { paymentOutcome: "paid" });
    await createAdminFulfillment(rtWeb, ctxOwner, { id: draft.orderId, carrier: "Delhivery", awb: `AWB-${Date.now()}` });
    await cancelAdminOrder(rtWeb, ctxOwner, { id: draft.orderId, reason: "Cancelled with shipment" });
    await withTenant(rtWeb._db.db, ctxOwner.tenantId, async (tx) => {
      await tx.insert(schema.returns).values({
        tenantId: ctxOwner.tenantId,
        orderId: draft.orderId,
        number: `RET-${Date.now()}`,
        status: "requested",
        reason: "Defective item",
        resolution: "refund",
      });
      const [disc] = await tx
        .insert(schema.discounts)
        .values({ tenantId: ctxOwner.tenantId, code: "TESTSAVE10", title: "Test 10 Off", type: "fixed", value: 1000 })
        .returning();
      await tx.insert(schema.discountRedemptions).values({ tenantId: ctxOwner.tenantId, discountId: disc!.id, orderId: draft.orderId, amount: 1000 });
      const [intent] = await tx
        .insert(schema.paymentIntents)
        .values({ tenantId: ctxOwner.tenantId, orderId: draft.orderId, provider: "razorpay", amount: 4000, status: "failed" })
        .returning();
      await tx.insert(schema.paymentAttempts).values({ tenantId: ctxOwner.tenantId, intentId: intent!.id, method: "card", status: "failed" });
    });
    await archiveOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });

    const res = await deleteOrders(rtWeb, ctxOwner, { ids: [draft.orderId] });
    expect(res.results).toEqual([{ id: draft.orderId, ok: true }]);

    await withTenant(rtWeb._db.db, ctxOwner.tenantId, async (tx) => {
      for (const table of [schema.discountRedemptions, schema.paymentIntents, schema.returns, schema.fulfillments]) {
        const rows = await tx.select().from(table).where(and(eq(table.tenantId, ctxOwner.tenantId), eq(table.orderId, draft.orderId)));
        expect(rows).toHaveLength(0);
      }
      const logs = await tx
        .select()
        .from(schema.auditLogs)
        .where(and(eq(schema.auditLogs.tenantId, ctxOwner.tenantId), eq(schema.auditLogs.action, "order.deleted"), eq(schema.auditLogs.targetId, draft.orderId)));
      expect(logs).toHaveLength(1);
    });
  });

  it("deletes the archived orders of a mixed selection and skips the rest", async () => {
    const d1 = await archivedDraft("mixed-1@test.com");
    await cancelAdminOrder(rtWeb, ctxOwner, { id: d1.orderId, reason: "Cancelled" });
    await archiveOrders(rtWeb, ctxOwner, { ids: [d1.orderId] });
    const d2 = await archivedDraft("mixed-2@test.com");

    const res = await deleteOrders(rtWeb, ctxOwner, { ids: [d1.orderId, d2.orderId] });
    expect(res.results).toEqual([
      { id: d1.orderId, ok: true },
      { id: d2.orderId, ok: false, reason: "Order must be archived before it can be deleted" },
    ]);
  });
});
