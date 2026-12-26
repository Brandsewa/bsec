import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import { createRuntime, provisionTenant, type Runtime, type TenantContext } from "../src/index.ts";
import { reserveInventory } from "../src/catalog/inventory-reservations.ts";
import { deleteHeldOrder } from "../src/orders/held-orders.ts";
import { createActiveProduct } from "./helpers/factories.ts";

let env: TestDb;
let rt: Runtime;
let rtWeb: Runtime;
let ctxA: TenantContext;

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

const levelOf = async (p: { variantId: string; locationId: string }) => {
  const [level] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
    tx.select().from(schema.inventoryLevels).where(and(eq(schema.inventoryLevels.variantId, p.variantId), eq(schema.inventoryLevels.locationId, p.locationId))),
  );
  return level!;
};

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
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("removing an unpaid online order", () => {
  it("puts its held stock back on sale", async () => {
    const p = await product("HELD-1");
    const orderId = await order("PEND-held1", "Asha Rao");
    await hold(p, 3, orderId);
    expect((await levelOf(p)).reserved).toBe(3);

    await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => deleteHeldOrder(tx, ctxA.tenantId, orderId));

    expect((await levelOf(p)).reserved).toBe(0);
  });
});
