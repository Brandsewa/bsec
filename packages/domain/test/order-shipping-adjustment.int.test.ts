/** Order adjustments (shipping, damage and claims, other) and the tax-inclusive profit card (real database). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import { addOrderAdjustment, createAdminDraftOrder, createRuntime, getAdminOrderDetail, getAdminOrderProfit, provisionTenant, removeOrderAdjustment, type Runtime, type TenantContext } from "../src/index.ts";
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

const ledgerFor = (adjustmentId: string) =>
  withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select().from(schema.ledgerEntries).where(and(eq(schema.ledgerEntries.tenantId, ctx.tenantId), eq(schema.ledgerEntries.sourceId, adjustmentId))));

describe("order adjustments", () => {
  it("starts at nothing: revenue includes tax and shipping, and shipping cost is what was charged", async () => {
    expect(await getAdminOrderProfit(rt, ctx, { id: orderId })).toMatchObject({ revenue: 600_00, shippingCharged: 100_00, shippingAdjustment: 0, shippingCost: 100_00, adjustments: [] });
  });

  it("subtracting Rs 20 from a Rs 100 shipping makes the shipping cost Rs 80, with its remarks, and reaches the books", async () => {
    const before = await getAdminOrderProfit(rt, ctx, { id: orderId });
    const after = await addOrderAdjustment(rt, ctx, { id: orderId, type: "shipping", direction: "subtract", amount: 20_00, remarks: "Courier charged less" });
    expect(after).toMatchObject({ shippingAdjustment: -20_00, shippingCost: 80_00 });
    expect(after.adjustments).toEqual([expect.objectContaining({ type: "shipping", amount: -20_00, remarks: "Courier charged less" })]);
    expect(after.profit - before.profit).toBe(20_00);
    const entries = await ledgerFor(after.adjustments[0]!.id);
    expect(entries).toHaveLength(1);
    expect(Number(entries[0]!.amount)).toBe(20_00);
  });

  it("damage and claims and other are order costs, not shipping; adding lowers profit", async () => {
    const before = await getAdminOrderProfit(rt, ctx, { id: orderId });
    const after = await addOrderAdjustment(rt, ctx, { id: orderId, type: "damage_claims", direction: "add", amount: 30_00, remarks: "Broken jar refunded" });
    expect(after.extraCosts - before.extraCosts).toBe(30_00);
    expect(after.shippingCost).toBe(before.shippingCost);
    expect(before.profit - after.profit).toBe(30_00);
    await expect(addOrderAdjustment(rt, ctx, { id: orderId, type: "other", direction: "add", amount: 10_00 })).rejects.toThrow(/what this adjustment is for/);
    const other = await addOrderAdjustment(rt, ctx, { id: orderId, type: "other", direction: "subtract", amount: 5_00, remarks: "Supplier rebate" });
    expect(other.adjustments).toHaveLength(3);
  });

  it("removing one takes it out of the profit and reverses the books", async () => {
    const p = await getAdminOrderProfit(rt, ctx, { id: orderId });
    const shipping = p.adjustments.find((a) => a.type === "shipping")!;
    const after = await removeOrderAdjustment(rt, ctx, { id: orderId, adjustmentId: shipping.id });
    expect(after.shippingAdjustment).toBe(0);
    const entries = await ledgerFor(shipping.id);
    expect(entries).toHaveLength(2);
    // The two entries cancel out.
    const net = entries.reduce((n, e) => n + (e.debit === entries[0]!.debit ? Number(e.amount) : -Number(e.amount)), 0);
    expect(net).toBe(0);
  });

  it("is audited, noted on the order, and never reaches the customer-facing totals", async () => {
    const audits = await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, ctx.tenantId), eq(schema.auditLogs.action, "orders.adjustment_added"))));
    expect(audits.length).toBeGreaterThanOrEqual(3);
    const detail = await getAdminOrderDetail(rt, ctx, { id: orderId });
    expect(detail.order.grandTotal).toBe(600_00);
    expect(detail.order.shippingTotal).toBe(100_00);
  });

  it("needs finance and order write permissions, and cannot reach another store's order", async () => {
    const reader = { ...ctx, permissions: ["orders.read", "finance.read", "orders.write"] } as TenantContext;
    await expect(addOrderAdjustment(rt, reader, { id: orderId, type: "shipping", direction: "add", amount: 1 })).rejects.toThrow();
    await expect(addOrderAdjustment(rt, ctxOther, { id: orderId, type: "shipping", direction: "add", amount: 1 })).rejects.toThrow(/not found/i);
    await expect(addOrderAdjustment(rt, ctx, { id: orderId, type: "shipping", direction: "add", amount: 0 })).rejects.toThrow(/above zero/);
  });
});
