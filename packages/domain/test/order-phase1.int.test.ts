import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  archiveOrders,
  createAdminDraftOrder,
  createProduct,
  createRuntime,
  getAdminOrderStats,
  getOrderSettings,
  listAdminOrders,
  placeOrder,
  provisionTenant,
  updateOrderSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { allocateOrderNumber } from "../src/admin/order-settings.ts";
import { addToCart, getOrCreateCart } from "../src/storefront/cart.ts";

import { STORE_PERMISSIONS } from "@bs/auth";

let env: TestDb;
let rt: Runtime;
let rtWeb: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;
let variantAId: string;
let variantA2Id: string;
let variantBId: string;

const buyer = (cartToken: string) => ({
  cartToken,
  idempotencyKey: `idem_${cartToken}_${Date.now()}`,
  email: "buyer@orders-phase1.example",
  phone: "9876543210",
  fullName: "Phase1 Buyer",
  addressLine1: "123 MG Road",
  city: "Bengaluru",
  state: "Karnataka",
  pincode: "560001",
  paymentMethod: "cod" as const,
});

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 10 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 10 });

  // Provision Tenant A
  const tA = await provisionTenant(rt, {
    storeName: "Orders A",
    slug: "orders-a",
    owner: { email: "owner-a@phase1.test", name: "Owner A" },
    planCode: "starter",
    source: "platform_admin",
  });
  ctxA = {
    tenantId: tA.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: tA.ownerId },
    roles: ["store_owner"],
    permissions: [...STORE_PERMISSIONS],
    requestId: "req-a",
  };

  // Provision Tenant B for isolation test
  const tB = await provisionTenant(rt, {
    storeName: "Orders B",
    slug: "orders-b",
    owner: { email: "owner-b@phase1.test", name: "Owner B" },
    planCode: "starter",
    source: "platform_admin",
  });
  ctxB = {
    tenantId: tB.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: tB.ownerId },
    roles: ["store_owner"],
    permissions: [...STORE_PERMISSIONS],
    requestId: "req-b",
  };

  // Create products in Tenant A
  const pA1 = await createProduct(rtWeb, ctxA, {
    title: "Phase One Cotton Shawl",
    status: "active", primaryCategoryId: await primaryCategory(rtWeb, ctxA),
    variants: [{ sku: "SCARF-RED", title: "Default", price: 150000 }],
  });
  variantAId = pA1.variants[0]!.id;

  const pA2 = await createProduct(rtWeb, ctxA, {
    title: "Wool Beanie",
    status: "active", primaryCategoryId: await primaryCategory(rtWeb, ctxA),
    variants: [{ sku: "BEANIE-BLU", title: "Default", price: 80000 }],
  });
  variantA2Id = pA2.variants[0]!.id;

  // Stock inventory for Tenant A
  // Stock inventory for Tenant A
  const locsA = await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) =>
    tx.select().from(schema.locations).where(eq(schema.locations.tenantId, ctxA.tenantId)).limit(1),
  );
  const locA = locsA[0]!;
  await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
    await tx.insert(schema.inventoryLevels).values([
      { tenantId: ctxA.tenantId, locationId: locA.id, variantId: variantAId, onHand: 100 },
      { tenantId: ctxA.tenantId, locationId: locA.id, variantId: variantA2Id, onHand: 100 },
    ]);
  });

  // Create product in Tenant B
  const pB1 = await createProduct(rtWeb, ctxB, {
    title: "Cotton Shirt",
    status: "active", primaryCategoryId: await primaryCategory(rtWeb, ctxB),
    variants: [{ sku: "SHIRT-WHT", title: "Default", price: 120000 }],
  });
  variantBId = pB1.variants[0]!.id;

  const locsB = await withTenant(rtWeb._db.db, ctxB.tenantId, async (tx) =>
    tx.select().from(schema.locations).where(eq(schema.locations.tenantId, ctxB.tenantId)).limit(1),
  );
  const locB = locsB[0]!;
  await withTenant(rtWeb._db.db, ctxB.tenantId, async (tx) => {
    await tx.insert(schema.inventoryLevels).values([
      { tenantId: ctxB.tenantId, locationId: locB.id, variantId: variantBId, onHand: 50 },
    ]);
  });
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("Orders Phase 1: Order Numbering and Settings (Step 0)", () => {
  const CODE = "[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}";

  it("starts with no prefix", async () => {
    expect((await getOrderSettings(rtWeb, ctxA)).prefix).toBe("");
  });

  it("gives checkout orders a short code and applies a new prefix only to later orders", async () => {
    const cart1 = await getOrCreateCart(rtWeb, ctxA, "cart-tok-init-1");
    await addToCart(rtWeb, ctxA, { token: cart1.token, variantId: variantAId, quantity: 1 });
    const order1 = await placeOrder(rtWeb, ctxA, buyer(cart1.token));
    expect(order1.orderNumber).toMatch(new RegExp(`^${CODE}$`));

    await updateOrderSettings(rtWeb, ctxA, { prefix: "PH1-" });
    expect((await getOrderSettings(rtWeb, ctxA)).prefix).toBe("PH1-");

    const cart2 = await getOrCreateCart(rtWeb, ctxA, "cart-tok-init-2");
    await addToCart(rtWeb, ctxA, { token: cart2.token, variantId: variantAId, quantity: 1 });
    const order2 = await placeOrder(rtWeb, ctxA, buyer(cart2.token));
    expect(order2.orderNumber).toMatch(new RegExp(`^PH1-${CODE}$`));

    const [existing1] = await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) =>
      tx.select().from(schema.orders).where(eq(schema.orders.id, order1.orderId)),
    );
    expect(existing1?.number).toBe(order1.orderNumber);
  });

  it("applies the prefix to admin order creation and sets source = 'admin'", async () => {
    const draft = await createAdminDraftOrder(rtWeb, ctxA, {
      email: "staff-cust@example.com",
      phone: "9876500000",
      shippingAddress: {
        line1: "Admin Order St",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
      },
      items: [{ variantId: variantA2Id, quantity: 1 }],
    });
    expect(draft.orderNumber).toMatch(new RegExp(`^PH1-${CODE}$`));

    const [savedDraft] = await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) =>
      tx.select().from(schema.orders).where(eq(schema.orders.id, draft.orderId)),
    );
    expect(savedDraft?.source).toBe("admin");
  });

  it("keeps one store's prefix out of another store", async () => {
    const cartB = await getOrCreateCart(rtWeb, ctxB, "cart-tok-b-1");
    await addToCart(rtWeb, ctxB, { token: cartB.token, variantId: variantBId, quantity: 1 });
    const orderB = await placeOrder(rtWeb, ctxB, buyer(cartB.token));

    expect(orderB.orderNumber).toMatch(new RegExp(`^${CODE}$`));
    expect((await getOrderSettings(rtWeb, ctxB)).prefix).toBe("");
  });

  it("gives different codes under concurrent allocation", async () => {
    const allocations = await Promise.all(
      Array.from({ length: 10 }).map(() =>
        withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => allocateOrderNumber(tx, ctxA.tenantId)),
      ),
    );

    const formatted = allocations.map((a) => a.formatted);
    expect(new Set(formatted).size).toBe(10);
    for (const num of formatted) expect(num).toMatch(new RegExp(`^PH1-${CODE}$`));
  });

  it("enforces assertPermission('settings.write') for order settings updates", async () => {
    const readOnlyCtx: TenantContext = { ...ctxA, permissions: ["settings.read"] };
    await expect(updateOrderSettings(rtWeb, readOnlyCtx, { prefix: "TEST-" })).rejects.toThrow(
      /missing required permission/i,
    );
  });
});

describe("Orders Phase 1: All Orders Upgrades (Step 1)", () => {
  it("filters orders by source ('admin' vs 'web')", async () => {
    const adminOrders = await listAdminOrders(rtWeb, ctxA, { source: "admin" });
    expect(adminOrders.items.length).toBeGreaterThanOrEqual(1);
    for (const item of adminOrders.items) {
      // In the database these have source = 'admin'
      const [o] = await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) =>
        tx.select({ source: schema.orders.source }).from(schema.orders).where(eq(schema.orders.id, item.id)),
      );
      expect(o?.source).toBe("admin");
    }

    const webOrders = await listAdminOrders(rtWeb, ctxA, { source: "web" });
    expect(webOrders.items.length).toBeGreaterThanOrEqual(1);
    for (const item of webOrders.items) {
      const [o] = await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) =>
        tx.select({ source: schema.orders.source }).from(schema.orders).where(eq(schema.orders.id, item.id)),
      );
      expect(o?.source).toBe("web");
    }
  });

  it("partitions orders by view ('open' vs 'closed' vs 'archived')", async () => {
    const openOrders = await listAdminOrders(rtWeb, ctxA, { view: "open" });
    for (const item of openOrders.items) {
      expect(["pending", "confirmed", "processing", "partially_fulfilled"]).toContain(item.status);
    }

    // Cancel one order to test closed view
    const toCancel = openOrders.items[0]!;
    await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
      await tx.update(schema.orders).set({ status: "cancelled" }).where(eq(schema.orders.id, toCancel.id));
    });

    const closedOrders = await listAdminOrders(rtWeb, ctxA, { view: "closed" });
    const cancelledFound = closedOrders.items.find((o) => o.id === toCancel.id);
    expect(cancelledFound).toBeDefined();
    for (const item of closedOrders.items) {
      expect(["delivered", "cancelled", "returned"]).toContain(item.status);
    }

    // Archive the order to test archived view
    await archiveOrders(rtWeb, ctxA, { ids: [toCancel.id] });
    const archivedOrders = await listAdminOrders(rtWeb, ctxA, { view: "archived" });
    const archivedFound = archivedOrders.items.find((o) => o.id === toCancel.id);
    expect(archivedFound).toBeDefined();
    expect(archivedFound?.archivedAt).not.toBeNull();
  });

  it("returns firstItemTitle for orders in the list", async () => {
    const list = await listAdminOrders(rtWeb, ctxA, { limit: 10 });
    expect(list.items.length).toBeGreaterThan(0);
    const withItems = list.items.filter((item) => item.itemsCount > 0);
    expect(withItems.length).toBeGreaterThan(0);
    for (const item of withItems) {
      expect(item.firstItemTitle).toBeTruthy();
      expect(typeof item.firstItemTitle).toBe("string");
    }
  });

  it("calculates accurate stats in getAdminOrderStats", async () => {
    const stats = await getAdminOrderStats(rtWeb, ctxA);
    expect(stats.totalOrders).toBeGreaterThanOrEqual(2);
    expect(stats.openOrders).toBeGreaterThanOrEqual(1);
    expect(typeof stats.totalRevenue).toBe("number");
    expect(typeof stats.avgOrderValue).toBe("number");
    expect(stats.paidOrders).toBeGreaterThanOrEqual(0);
  });
});
