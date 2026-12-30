import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import { clearUnlinkedReserved, createRuntime, listReservedStock, provisionTenant, type Runtime, type TenantContext } from "../src/index.ts";
import { reserveInventory } from "../src/catalog/inventory-reservations.ts";
import { createActiveProduct } from "./helpers/factories.ts";

let env: TestDb;
let rt: Runtime;
let rtWeb: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;

async function store(label: string): Promise<TenantContext> {
  const rand = Math.random().toString(36).slice(2, 7);
  const t = await provisionTenant(rt, {
    storeName: `Reserved ${label}`,
    slug: `reserved-${label}-${rand}`,
    owner: { email: `owner-${rand}@reserved.test`, name: "Owner" },
    planCode: "starter",
    source: "platform_admin",
  });
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${label}` };
}

/** A fresh product with stock, so each test reads only its own holds. */
async function product(sku: string) {
  const { variantId } = await createActiveProduct(rtWeb, ctxA, { title: `Item ${sku}`, sku, price: 10000, stock: 50 });
  const [level] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, variantId)));
  return { variantId, locationId: level!.locationId };
}

async function order(number: string, fullName: string) {
  return await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
    const [row] = await tx
      .insert(schema.orders)
      .values({ tenantId: ctxA.tenantId, number, email: `${number}@reserved.test`, phone: "+919876543210", subtotal: 100, grandTotal: 100, shippingAddress: { fullName } })
      .returning({ id: schema.orders.id });
    return row!.id;
  });
}

const hold = (p: { variantId: string; locationId: string }, qty: number, orderId?: string) =>
  reserveInventory(rtWeb._db.db, ctxA.tenantId, [{ variantId: p.variantId, locationId: p.locationId, qty }], orderId ? { orderId } : {});

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  ctxA = await store("a");
  ctxB = await store("b");
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("what holds reserved stock", () => {
  it("lists each hold with its order, customer and quantity, and reports stock no hold explains", async () => {
    const p = await product("LIST-1");
    const first = await order("ORD-R1", "Asha Rao");
    const second = await order("PEND-r2", "Vikram Shah");
    await hold(p, 2, first);
    await hold(p, 1, second);
    await hold(p, 4);
    // Reserved without any hold row: what a past bug would leave behind.
    await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.update(schema.inventoryLevels).set({ reserved: 12 }).where(eq(schema.inventoryLevels.variantId, p.variantId)));

    const res = await listReservedStock(rtWeb, ctxA, p);
    expect(res).toMatchObject({ reserved: 12, held: 7, unlinked: 5, total: 3 });
    expect(res.items.map((i) => [i.quantity, i.order?.number ?? null, i.order?.customerName ?? null, i.order?.paymentPending ?? null])).toEqual([
      [2, "ORD-R1", "Asha Rao", false],
      [1, "PEND-r2", "Vikram Shah", true],
      [4, null, null, null],
    ]);

    const page = await listReservedStock(rtWeb, ctxA, { ...p, limit: 2, offset: 2 });
    expect(page).toMatchObject({ total: 3, held: 7 });
    expect(page.items).toHaveLength(1);
  });

  it("leaves out holds that are over and needs both product and order access", async () => {
    const p = await product("LIST-2");
    await hold(p, 2, await order("ORD-R3", "Meera Nair"));
    await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.update(schema.inventoryReservations).set({ status: "committed" }).where(eq(schema.inventoryReservations.variantId, p.variantId)));
    expect(await listReservedStock(rtWeb, ctxA, p)).toMatchObject({ total: 0, held: 0, items: [] });

    await expect(listReservedStock(rtWeb, { ...ctxA, permissions: ["products.read"] }, p)).rejects.toThrow(/orders\.read/);
    await expect(listReservedStock(rtWeb, { ...ctxA, permissions: ["orders.read"] }, p)).rejects.toThrow(/products\.read/);
  });

  it("shows another store nothing", async () => {
    const p = await product("LIST-3");
    await hold(p, 2, await order("ORD-R4", "Meera Nair"));
    expect(await listReservedStock(rtWeb, ctxB, p)).toMatchObject({ reserved: 0, held: 0, total: 0, items: [] });
  });

  it("clears only the units no order accounts for, records it, and needs the stock permission", async () => {
    const p = await product("CLEAR-1");
    await hold(p, 2, await order("ORD-C1", "Asha Rao"));
    await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.update(schema.inventoryLevels).set({ reserved: 5 }).where(eq(schema.inventoryLevels.variantId, p.variantId)));

    await expect(clearUnlinkedReserved(rtWeb, { ...ctxA, permissions: ["products.read", "orders.read"] }, p)).rejects.toThrow(/inventory\.write/);
    expect(await clearUnlinkedReserved(rtWeb, ctxA, p)).toEqual({ released: 3, reserved: 2 });
    expect(await listReservedStock(rtWeb, ctxA, p)).toMatchObject({ reserved: 2, held: 2, unlinked: 0, total: 1 });
    // Nothing left over: a second press changes nothing.
    expect(await clearUnlinkedReserved(rtWeb, ctxA, p)).toEqual({ released: 0, reserved: 2 });

    const audit = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "inventory.reserved_cleared")));
    expect(audit).toHaveLength(1);
    expect(audit[0]!.diff).toMatchObject({ reserved: { before: 5, after: 2 } });
    await expect(clearUnlinkedReserved(rtWeb, ctxB, p)).rejects.toThrow(/Not Found/);
  });
});
