import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  advanceAdminOrder,
  cancelAdminOrder,
  createAdminDraftOrder,
  createAdminOrderInvoice,
  createProduct,
  createRuntime,
  getAdminOrderDetail,
  loadOrderInvoicePdfData,
  provisionTenant,
  renderOrderInvoicePdf,
  revertAdminOrderStatus,
  getTaxSettings,
  updateStoreSettings,
  updateTaxSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { STORE_PERMISSIONS } from "@bs/auth";
import { primaryCategory } from "./helpers/primary-category.ts";

/** ADR-054: stepping an order status back, and one tax invoice per order with a downloadable PDF. */

let env: TestDb;
let rt: Runtime;
let ctx: TenantContext;
let other: TenantContext;
let variantId: string;

const address = { fullName: "Revert Test", line1: "12 Test Road", city: "Bengaluru", state: "Karnataka", pincode: "560001" };

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 10 });
  const run = Math.random().toString(36).slice(2, 7);
  const store = async (key: string): Promise<TenantContext> => {
    const t = await provisionTenant(rt, {
      storeName: `Revert ${key} ${run}`,
      slug: `revert-${key}-${run}`,
      owner: { email: `owner-${key}-${run}@revert.test`, name: "Owner" },
      planCode: "starter",
      source: "platform_admin",
    });
    return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-revert-${key}` };
  };
  ctx = await store("a");
  other = await store("b");

  const p = await createProduct(rt, ctx, { title: "Dalle Pickle", status: "active", primaryCategoryId: await primaryCategory(rt, ctx), variants: [{ sku: "DAL-1", title: "200g", price: 29000 }] });
  variantId = p.variants[0]!.id;
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [loc] = await tx.select().from(schema.locations).where(eq(schema.locations.tenantId, ctx.tenantId)).limit(1);
    await tx.insert(schema.inventoryLevels).values({ tenantId: ctx.tenantId, locationId: loc!.id, variantId, onHand: 50 });
  });
}, 180_000);

const order = (paymentOutcome: "cod" | "paid" = "cod") =>
  createAdminDraftOrder(rt, ctx, { email: "buyer@revert.test", phone: "9800000002", shippingAddress: address, items: [{ variantId, quantity: 2 }], paymentOutcome });

const detail = (id: string) => getAdminOrderDetail(rt, ctx, { id });

const onHand = async () =>
  (await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx.select({ onHand: schema.inventoryLevels.onHand }).from(schema.inventoryLevels).where(and(eq(schema.inventoryLevels.tenantId, ctx.tenantId), eq(schema.inventoryLevels.variantId, variantId))),
  ))[0]!.onHand;

describe("revertAdminOrderStatus", () => {
  it("takes a fulfilled order back to unfulfilled, and it can be shipped again without taking stock twice", async () => {
    const o = await order();
    await advanceAdminOrder(rt, ctx, { id: o.orderId, to: "shipped" });
    const stock = await onHand();

    await revertAdminOrderStatus(rt, ctx, { id: o.orderId, to: "unfulfilled" });
    let d = await detail(o.orderId);
    expect(d.order.status).toBe("pending");
    expect(d.order.fulfillmentStatus).toBe("unfulfilled");
    expect(d.items[0]!.fulfilledQty).toBe(0);
    expect(d.fulfillments.every((f) => f.status === "cancelled")).toBe(true);
    expect(d.events.some((e) => e.type === "order.revert")).toBe(true);

    await advanceAdminOrder(rt, ctx, { id: o.orderId, to: "shipped" });
    d = await detail(o.orderId);
    expect(d.order.status).toBe("fulfilled");
    expect(d.items[0]!.fulfilledQty).toBe(2);
    expect(await onHand()).toBe(stock);

    await revertAdminOrderStatus(rt, ctx, { id: o.orderId, to: "in_progress" });
    expect((await detail(o.orderId)).order.status).toBe("confirmed");

    const audit = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
      tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, ctx.tenantId), eq(schema.auditLogs.targetId, o.orderId), eq(schema.auditLogs.action, "order.status_reverted"))),
    );
    expect(audit).toHaveLength(2);
  });

  it("takes delivered back to fulfilled on a prepaid order", async () => {
    const o = await order("paid");
    await advanceAdminOrder(rt, ctx, { id: o.orderId, to: "delivered" });
    await revertAdminOrderStatus(rt, ctx, { id: o.orderId, to: "fulfilled" });
    const d = await detail(o.orderId);
    expect(d.order.status).toBe("fulfilled");
    expect(d.order.fulfillmentStatus).toBe("fulfilled");
    expect(d.fulfillments[0]!.deliveredAt).toBeNull();
  });

  it("refuses once delivery collected cash, and on cancelled orders", async () => {
    const delivered = await order("cod");
    await advanceAdminOrder(rt, ctx, { id: delivered.orderId, to: "delivered" });
    await expect(revertAdminOrderStatus(rt, ctx, { id: delivered.orderId, to: "fulfilled" })).rejects.toThrow(/books/);
    await expect(revertAdminOrderStatus(rt, ctx, { id: delivered.orderId, to: "unfulfilled" })).rejects.toThrow(/Precondition/);

    const cancelled = await order();
    await cancelAdminOrder(rt, ctx, { id: cancelled.orderId, reason: "test" });
    await expect(revertAdminOrderStatus(rt, ctx, { id: cancelled.orderId, to: "unfulfilled" })).rejects.toThrow(/Precondition/);
  });

  it("needs orders.write and cannot reach another store's order", async () => {
    const o = await order();
    await advanceAdminOrder(rt, ctx, { id: o.orderId, to: "shipped" });
    await expect(revertAdminOrderStatus(rt, { ...ctx, permissions: ["orders.read"] }, { id: o.orderId, to: "unfulfilled" })).rejects.toThrow();
    await expect(revertAdminOrderStatus(rt, other, { id: o.orderId, to: "unfulfilled" })).rejects.toThrow(/Not Found/);
    expect((await detail(o.orderId)).order.status).toBe("fulfilled");
  });
});

describe("one tax invoice per order", () => {
  it("returns the same invoice for repeated and simultaneous requests", async () => {
    const o = await order();
    const results = await Promise.all([1, 2, 3].map(() => createAdminOrderInvoice(rt, ctx, { id: o.orderId })));
    const again = await createAdminOrderInvoice(rt, ctx, { id: o.orderId });
    expect(new Set([...results, again].map((r) => r.invoiceNumber)).size).toBe(1);
    expect((await detail(o.orderId)).invoices).toHaveLength(1);
    const audit = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
      tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, ctx.tenantId), eq(schema.auditLogs.targetId, o.orderId), eq(schema.auditLogs.action, "order.invoice_created"))),
    );
    expect(audit).toHaveLength(1);
  });

  it("renders a PDF, also for old rows without line snapshots, and labels earlier duplicates", async () => {
    const o = await order();
    const inv = await createAdminOrderInvoice(rt, ctx, { id: o.orderId });
    const data = await loadOrderInvoicePdfData(rt, ctx, inv.invoiceId);
    expect(data?.lines).toHaveLength(1);
    expect(data?.lines[0]?.variantTitle).toBe("200g");
    expect(data?.billTo).toMatchObject({ name: "Revert Test", email: "buyer@revert.test", phone: "9800000002", state: "Karnataka (29)" });
    expect(data?.shipTo.address).toContain("Bengaluru, Karnataka, 560001");
    // The invoice total is what the buyer pays, COD fee included.
    expect(data?.totals.grandTotal).toBe((await detail(o.orderId)).order.grandTotal);
    expect((await renderOrderInvoicePdf(data!)).subarray(0, 5).toString()).toBe("%PDF-");

    // What a store looked like before this rule: a second invoice, and no line snapshot.
    const duplicateId = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
      const [row] = await tx.select().from(schema.invoices).where(and(eq(schema.invoices.tenantId, ctx.tenantId), eq(schema.invoices.id, inv.invoiceId)));
      const { lines: _lines, ...totals } = row!.totals as Record<string, unknown>;
      const [copy] = await tx
        .insert(schema.invoices)
        .values({ tenantId: ctx.tenantId, orderId: o.orderId, number: `${row!.number}-X`, fy: row!.fy, type: "invoice", totals, createdAt: new Date(row!.createdAt.getTime() + 1000) })
        .returning({ id: schema.invoices.id });
      return copy!.id;
    });
    const old = await loadOrderInvoicePdfData(rt, ctx, duplicateId);
    expect(old?.duplicateOf).toBe(inv.invoiceNumber);
    expect(old?.lines).toHaveLength(1);
    expect((await detail(o.orderId)).invoices.map((i) => i.duplicateOf)).toEqual([null, inv.invoiceNumber]);

    expect(await loadOrderInvoicePdfData(rt, other, inv.invoiceId)).toBeNull();
  });
});

describe("invoice signature", () => {
  it("accepts only this store's own image and survives a general settings save", async () => {
    const addImage = (c: TenantContext) =>
      withTenant(rt._db.db, c.tenantId, async (tx) => {
        const [row] = await tx
          .insert(schema.media)
          .values({ tenantId: c.tenantId, storageKey: `${c.tenantId}/signature.png`, mime: "image/png", bytes: 100 })
          .returning({ id: schema.media.id });
        return row!.id;
      });
    const mine = await addImage(ctx);
    await expect(updateTaxSettings(rt, ctx, { signatureMediaId: await addImage(other) })).rejects.toThrow(/media library/);
    expect((await updateTaxSettings(rt, ctx, { signatureMediaId: mine })).signatureMediaId).toBe(mine);

    await updateStoreSettings(rt, ctx, { legalName: "Revert Traders" });
    expect((await getTaxSettings(rt, ctx)).signatureMediaId).toBe(mine);
  });
});
