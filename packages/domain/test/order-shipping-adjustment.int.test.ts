/** The internal shipping adjustment of an order and the tax-inclusive profit card (real database). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import { createAdminDraftOrder, createRuntime, getAdminOrderDetail, getAdminOrderProfit, provisionTenant, setOrderShippingAdjustment, type Runtime, type TenantContext } from "../src/index.ts";
import { createActiveProduct } from "./helpers/factories.ts";

let env: TestDb;
let rtPlatform: Runtime;
let rt: Runtime;
let ctx: TenantContext;
let ctxOther: TenantContext;
let orderId: string;

beforeAll(async () => {
  env = await startTestDb();
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 10 });
  const make = async (slug: string): Promise<TenantContext> => {
    const t = await provisionTenant(rtPlatform, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Owner" }, planCode: "starter", source: "platform_admin" });
    return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}` };
  };
  ctx = await make("ship-adj");
  ctxOther = await make("ship-adj-other");
  const product = await createActiveProduct(rt, ctx, { price: 500_00, stock: 50 });
  const draft = await createAdminDraftOrder(rt, ctx, {
    email: "ship@test.com",
    phone: "+919876543210",
    shippingAddress: { line1: "1 Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
    items: [{ variantId: product.variantId, quantity: 1 }],
  });
  orderId = draft.orderId;
  // The customer paid Rs 100 shipping.
  await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx.update(schema.orders).set({ shippingTotal: 100_00, grandTotal: 600_00 }).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, orderId))),
  );
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtPlatform?.close();
  await env?.stop();
});

describe("shipping adjustment", () => {
  it("starts at nothing: revenue includes tax and shipping, and shipping cost is what was charged", async () => {
    const p = await getAdminOrderProfit(rt, ctx, { id: orderId });
    expect(p).toMatchObject({ revenue: 600_00, shippingCharged: 100_00, shippingAdjustment: 0, shippingCost: 100_00 });
  });

  it("subtracting Rs 20 from Rs 100 makes the shipping cost Rs 80 and raises the profit by Rs 20", async () => {
    const before = await getAdminOrderProfit(rt, ctx, { id: orderId });
    const after = await setOrderShippingAdjustment(rt, ctx, { id: orderId, direction: "subtract", amount: 20_00 });
    expect(after).toMatchObject({ shippingAdjustment: -20_00, shippingCost: 80_00 });
    expect(after.profit - before.profit).toBe(20_00);
  });

  it("adding replaces the earlier adjustment, and 0 clears it", async () => {
    expect((await setOrderShippingAdjustment(rt, ctx, { id: orderId, direction: "add", amount: 30_00 })).shippingCost).toBe(130_00);
    expect((await setOrderShippingAdjustment(rt, ctx, { id: orderId, direction: "add", amount: 0 })).shippingAdjustment).toBe(0);
  });

  it("is audited and noted on the order, but never reaches the customer-facing totals", async () => {
    await setOrderShippingAdjustment(rt, ctx, { id: orderId, direction: "subtract", amount: 10_00 });
    const audits = await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, ctx.tenantId), eq(schema.auditLogs.action, "orders.shipping_adjusted"))));
    expect(audits.length).toBeGreaterThanOrEqual(3);
    const detail = await getAdminOrderDetail(rt, ctx, { id: orderId });
    expect(detail.order.grandTotal).toBe(600_00);
    expect(detail.order.shippingTotal).toBe(100_00);
  });

  it("needs the finance and order write permissions, and cannot reach another store's order", async () => {
    const reader = { ...ctx, permissions: ["orders.read", "finance.read", "orders.write"] } as TenantContext;
    await expect(setOrderShippingAdjustment(rt, reader, { id: orderId, direction: "add", amount: 1 })).rejects.toThrow();
    await expect(setOrderShippingAdjustment(rt, ctxOther, { id: orderId, direction: "add", amount: 1 })).rejects.toThrow(/not found/i);
    await expect(setOrderShippingAdjustment(rt, ctx, { id: orderId, direction: "add", amount: -5 })).rejects.toThrow(/zero or more/);
  });
});
