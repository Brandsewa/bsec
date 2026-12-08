/** Back-dated orders, costs recorded against an order, and the order's profit (real database). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  createAdminDraftOrder,
  createExpense,
  createRuntime,
  deleteOrders,
  getAdminOrderDetail,
  getAdminOrderProfit,
  listAdminOrders,
  listExpenses,
  provisionTenant,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { createActiveProduct } from "./helpers/factories.ts";

let env: TestDb;
let rtPlatform: Runtime;
let rt: Runtime;
let ctx: TenantContext;
let ctxOther: TenantContext;
let variantId: string;

const order = (extra: Record<string, unknown> = {}) => ({
  email: "past-buyer@test.com",
  phone: "+919876543210",
  shippingAddress: { line1: "1 Old Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
  items: [{ variantId, quantity: 2 }],
  ...extra,
});

const reserved = () =>
  withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [level] = await tx.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, variantId));
    return level!.reserved;
  });

beforeAll(async () => {
  env = await startTestDb();
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 10 });

  const make = async (slug: string): Promise<TenantContext> => {
    const t = await provisionTenant(rtPlatform, {
      storeName: slug,
      slug,
      owner: { email: `owner@${slug}.test`, name: "Owner" },
      planCode: "starter",
      source: "platform_admin",
    });
    return {
      tenantId: t.tenantId,
      storeStatus: "live",
      actor: { type: "staff", userId: t.ownerId },
      roles: ["store_owner"],
      permissions: [...STORE_PERMISSIONS],
      requestId: `req-${slug}`,
    };
  };
  ctx = await make("costs-store");
  ctxOther = await make("costs-other");

  const product = await createActiveProduct(rt, ctx, { price: 500_00, stock: 50 });
  variantId = product.variantId;
  await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx.update(schema.variants).set({ costPrice: 200_00n }).where(eq(schema.variants.id, variantId)),
  );
}, 180_000);

afterAll(async () => {
  await rtPlatform?.close();
  await rt?.close();
  await env?.stop();
});

describe("back-dated orders", () => {
  it("dates the order in the past, marks it delivered and leaves today's stock alone", async () => {
    const before = await reserved();
    const created = await createAdminDraftOrder(rt, ctx, order({ orderDate: "2025-03-14", alreadyDelivered: true, paymentOutcome: "cod" }));
    const detail = await getAdminOrderDetail(rt, ctx, { id: created.orderId });

    expect(detail.order.placedAt).toContain("2025-03-14");
    expect(detail.order.status).toBe("delivered");
    expect(detail.order.paymentStatus).toBe("cod_collected");
    expect(await reserved()).toBe(before);
  });

  it("holds stock when asked to", async () => {
    const before = await reserved();
    await createAdminDraftOrder(rt, ctx, order({ orderDate: "2025-03-14", deductStock: true }));
    expect(await reserved()).toBe(before + 2);
  });

  it("refuses a date in the future", async () => {
    await expect(createAdminDraftOrder(rt, ctx, order({ orderDate: "2999-01-01" }))).rejects.toThrow(/date/i);
  });
});

describe("order costs and profit", () => {
  it("adds a cost to Expenses and takes it off the order's profit", async () => {
    const created = await createAdminDraftOrder(rt, ctx, order({ paymentOutcome: "paid" }));
    const base = await getAdminOrderProfit(rt, ctx, { id: created.orderId });
    expect(base.productCost).toBe(400_00);
    expect(base.costs).toEqual([]);

    const today = new Date().toISOString().slice(0, 10);
    await createExpense(rt._db, ctx, {
      category: "packaging",
      amount: 30_00,
      date: today,
      payee: "Boxes",
      paidFrom: "cash_bank",
      orderId: created.orderId,
    });

    const after = await getAdminOrderProfit(rt, ctx, { id: created.orderId });
    expect(after.extraCosts).toBe(30_00);
    expect(after.profit).toBe(base.profit - 30_00);
    expect(after.costs).toMatchObject([{ category: "packaging", label: "Boxes", amount: 30_00 }]);

    const timeline = (await getAdminOrderDetail(rt, ctx, { id: created.orderId })).events;
    const logged = timeline.find((e) => e.type === "order.cost_added");
    expect(logged?.message).toBe("Additional cost added: Boxes, ₹30");
    expect(logged?.actorName).toBe("Owner");

    const expenses = await listExpenses(rt._db, ctx, { from: today, to: today });
    expect(expenses.items.find((e) => e.orderId === created.orderId)?.orderNumber).toBe(created.orderNumber);

    // Archived directly: this order is still open. Deleting it keeps the money spent on it in Expenses.
    await withTenant(rt._db.db, ctx.tenantId, (tx) =>
      tx.update(schema.orders).set({ archivedAt: new Date() }).where(eq(schema.orders.id, created.orderId)),
    );
    expect((await deleteOrders(rt, ctx, { ids: [created.orderId] })).successCount).toBe(1);
    const kept = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
      tx.select().from(schema.expenses).where(and(eq(schema.expenses.tenantId, ctx.tenantId), eq(schema.expenses.payee, "Boxes"))),
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]!.orderId).toBeNull();
  });

  it("refuses another store's order", async () => {
    const created = await createAdminDraftOrder(rt, ctx, order());
    await expect(getAdminOrderProfit(rt, ctxOther, { id: created.orderId })).rejects.toThrow(/not found/i);
    await expect(
      createExpense(rt._db, ctxOther, { category: "packaging", amount: 100, date: "2026-01-01", paidFrom: "cash_bank", orderId: created.orderId }),
    ).rejects.toThrow(/not found/i);
    const list = await listAdminOrders(rt, ctxOther, {});
    expect(list.items).toHaveLength(0);
  });

  it("needs finance.read to see profit", async () => {
    const created = await createAdminDraftOrder(rt, ctx, order());
    const noFinance: TenantContext = { ...ctx, roles: ["store_staff"], permissions: ["orders.read"] };
    await expect(getAdminOrderProfit(rt, noFinance, { id: created.orderId })).rejects.toThrow(/finance\.read/);
  });
});

describe("order line pictures", () => {
  it("gives each line the product's first picture, and none when there is no picture", async () => {
    const created = await createAdminDraftOrder(rt, ctx, order());
    expect((await getAdminOrderDetail(rt, ctx, { id: created.orderId })).items[0]!.imageUrl).toBeNull();

    process.env.MEDIA_PUBLIC_URL = "https://media.example.test";
    await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
      const [variant] = await tx.select().from(schema.variants).where(eq(schema.variants.id, variantId));
      for (const [key, position] of [["second.jpg", 1], ["first.jpg", 0]] as const) {
        const [media] = await tx.insert(schema.media).values({ tenantId: ctx.tenantId, storageKey: key, mime: "image/jpeg", bytes: 1 }).returning();
        await tx.insert(schema.productMedia).values({ tenantId: ctx.tenantId, productId: variant!.productId, mediaId: media!.id, position });
      }
    });

    const detail = await getAdminOrderDetail(rt, ctx, { id: created.orderId });
    expect(detail.items[0]!.imageUrl).toBe("https://media.example.test/first.jpg");
    delete process.env.MEDIA_PUBLIC_URL;
  });
});
