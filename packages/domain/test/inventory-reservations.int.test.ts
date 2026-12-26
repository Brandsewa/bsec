import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import {
  createDb,
  type DbHandle,
  inventoryLevels,
  inventoryMovements,
  inventoryReservations,
  orderEvents,
  withTenant,
} from "@bs/db";
import { bootstrapRoles } from "@bs/db/bootstrap";
import { runMigrations } from "@bs/db/migrate";
import {
  reserveInventory,
  commitReservation,
  releaseReservation,
  expireOldReservations,
  InsufficientInventoryError,
} from "../src/catalog/inventory-reservations.ts";

const PW = { owner: "o_test", rw: "rw_test", platform: "p_test" };
let container: StartedPostgreSqlContainer | undefined;
let superUrl: string;
let rwDb: DbHandle;

function as(role: "app_owner" | "app_rw" | "app_platform", password: string): string {
  const u = new URL(superUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

const orgId = "0199a0c3-0000-7000-8000-000000000000";
const tenantId = "0199a0c3-0000-7000-8000-000000000001";
const locationId = "0199a0c3-0000-7000-8000-000000000010";
const productId = "0199a0c3-0000-7000-8000-000000000020";
const variantId = "0199a0c3-0000-7000-8000-000000000030";

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL_SUPERUSER) {
    superUrl = process.env.TEST_DATABASE_URL_SUPERUSER;
  } else {
    container = await new PostgreSqlContainer("postgres:18").withReuse().start();
    superUrl = container.getConnectionUri();
  }
  await bootstrapRoles(superUrl, PW);
  await runMigrations(as("app_owner", PW.owner));
  rwDb = createDb(as("app_rw", PW.rw), { max: 30 });

  const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
  await pgClient.connect();
  await pgClient.query("SET session_replication_role = 'replica'");
  await pgClient.query(`
    DELETE FROM inventory_reservations WHERE tenant_id = '${tenantId}';
    DELETE FROM inventory_movements WHERE tenant_id = '${tenantId}';
  `);
  await pgClient.query("SET session_replication_role = 'origin'");
  await pgClient.query(`
    INSERT INTO organizations (id, name) VALUES ('${orgId}', 'Test Org') ON CONFLICT DO NOTHING;
    INSERT INTO tenants (id, organization_id, slug, name) VALUES ('${tenantId}', '${orgId}', 'test-store-c3', 'Test Store') ON CONFLICT DO NOTHING;
    SELECT set_config('app.tenant_id', '${tenantId}', false);
    INSERT INTO locations (id, tenant_id, name) VALUES ('${locationId}', '${tenantId}', 'Main Warehouse') ON CONFLICT DO NOTHING;
    INSERT INTO products (id, tenant_id, title, slug) VALUES ('${productId}', '${tenantId}', 'Test Product', 'test-prod') ON CONFLICT DO NOTHING;
    INSERT INTO variants (id, tenant_id, product_id, sku, title, price) VALUES ('${variantId}', '${tenantId}', '${productId}', 'SKU-100', 'Default', 5000) ON CONFLICT DO NOTHING;
    INSERT INTO inventory_levels (id, tenant_id, variant_id, location_id, on_hand, reserved)
    VALUES ('0199a0c3-0000-7000-8000-000000000040', '${tenantId}', '${variantId}', '${locationId}', 100, 0)
    ON CONFLICT (tenant_id, variant_id, location_id) DO UPDATE SET on_hand = 100, reserved = 0;
  `);
  await pgClient.end();
}, 180_000);

afterAll(async () => {
  await rwDb?.close();
  await container?.stop();
});

describe("PLAN §11.3 Guarded Inventory Reservation & Concurrency Proof", () => {
  it("PLAN §11.3 Concurrency Proof: 500 concurrent attempts against stock of 100 -> exactly 100 reservations, 0 oversold", async () => {
    const totalAttempts = 500;

    const attempts = Array.from({ length: totalAttempts }, async (_, idx) => {
      try {
        const reservations = await reserveInventory(
          rwDb.db,
          tenantId,
          [{ variantId, locationId, qty: 1 }],
          { cartId: `0199a0c3-0000-7000-8000-${String(idx).padStart(12, "0")}` }
        );
        return { success: true, reservations };
      } catch (err) {
        if (err instanceof InsufficientInventoryError) {
          return { success: false, error: err.message };
        }
        throw err;
      }
    });

    const results = await Promise.all(attempts);

    const successful = results.filter((r) => r.success);
    const failed = results.filter((r) => !r.success);

    // Exactly 100 reservations granted, exactly 400 rejected
    expect(successful.length).toBe(100);
    expect(failed.length).toBe(400);

    // Verify database state: on_hand = 100, reserved = 100, available = 0
    await withTenant(rwDb.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(inventoryLevels)
        .where(
          sql`${inventoryLevels.variantId} = ${variantId} AND ${inventoryLevels.locationId} = ${locationId}`
        );
      expect(rows.length).toBe(1);
      expect(rows[0]?.onHand).toBe(100);
      expect(rows[0]?.reserved).toBe(100);
      expect(rows[0]?.available).toBe(0);

      const activeReservations = await tx
        .select()
        .from(inventoryReservations)
        .where(
          sql`${inventoryReservations.variantId} = ${variantId} AND ${inventoryReservations.status} = 'active'`
        );
      expect(activeReservations.length).toBe(100);
    });
  }, 90_000);

  it("commits reservation on payment: on_hand and reserved decrease, movement row sold", async () => {
    // Pick one active reservation to commit
    let reservationIdToCommit: string | undefined;
    const testOrderId = "0199a0c3-0000-7000-8000-000000000999";

    await withTenant(rwDb.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(inventoryReservations)
        .where(
          sql`${inventoryReservations.variantId} = ${variantId} AND ${inventoryReservations.status} = 'active'`
        )
        .limit(1);
      reservationIdToCommit = rows[0]?.id;
      // Associate with order
      await tx
        .update(inventoryReservations)
        .set({ orderId: testOrderId })
        .where(eq(inventoryReservations.id, reservationIdToCommit!));
    });

    expect(reservationIdToCommit).toBeDefined();

    // Commit reservation
    const commitRes = await commitReservation(rwDb.db, tenantId, { orderId: testOrderId });
    expect(commitRes.committedCount).toBe(1);

    // Verify DB state
    await withTenant(rwDb.db, tenantId, async (tx) => {
      const resRow = await tx
        .select()
        .from(inventoryReservations)
        .where(eq(inventoryReservations.id, reservationIdToCommit!));
      expect(resRow[0]?.status).toBe("committed");

      const level = await tx
        .select()
        .from(inventoryLevels)
        .where(
          sql`${inventoryLevels.variantId} = ${variantId} AND ${inventoryLevels.locationId} = ${locationId}`
        );
      // on_hand was 100, now 99; reserved was 100, now 99
      expect(level[0]?.onHand).toBe(99);
      expect(level[0]?.reserved).toBe(99);

      // Verify movement ledger row 'sold'
      const movements = await tx
        .select()
        .from(inventoryMovements)
        .where(
          sql`${inventoryMovements.variantId} = ${variantId} AND ${inventoryMovements.referenceId} = ${testOrderId}`
        );
      expect(movements.length).toBe(1);
      expect(movements[0]?.delta).toBe(-1);
      expect(movements[0]?.reason).toBe("sold");
    });

    // Idempotent commit: calling again changes nothing
    const secondCommit = await commitReservation(rwDb.db, tenantId, { orderId: testOrderId });
    expect(secondCommit.committedCount).toBe(0);
  });

  it("releases active reservations and is idempotent on expiry", async () => {
    // Pick another active reservation and expire it manually
    let resIdToExpire: string | undefined;
    await withTenant(rwDb.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(inventoryReservations)
        .where(
          sql`${inventoryReservations.variantId} = ${variantId} AND ${inventoryReservations.status} = 'active'`
        )
        .limit(1);
      resIdToExpire = rows[0]?.id;
      // Set expires_at in the past
      await tx
        .update(inventoryReservations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(inventoryReservations.id, resIdToExpire!));
    });

    expect(resIdToExpire).toBeDefined();

    // Run expiration job
    const expireRes = await expireOldReservations(rwDb.db);
    expect(expireRes.expiredCount).toBeGreaterThanOrEqual(1);

    // Verify reservation status is 'expired' and reserved decreased
    await withTenant(rwDb.db, tenantId, async (tx) => {
      const resRow = await tx
        .select()
        .from(inventoryReservations)
        .where(eq(inventoryReservations.id, resIdToExpire!));
      expect(resRow[0]?.status).toBe("expired");

      const level = await tx
        .select()
        .from(inventoryLevels)
        .where(
          sql`${inventoryLevels.variantId} = ${variantId} AND ${inventoryLevels.locationId} = ${locationId}`
        );
      // reserved decreased from 99 to 98
      expect(level[0]?.reserved).toBe(98);
    });

    // Idempotent second run: no additional decrements
    const secondExpire = await expireOldReservations(rwDb.db);
    expect(secondExpire.expiredCount).toBe(0);

    // Test manual releaseReservation
    const [manualRes] = await reserveInventory(rwDb.db, tenantId, [{ variantId, locationId, qty: 1 }]);
    if (!manualRes) throw new Error("Expected reservation");
    const releaseResult = await releaseReservation(rwDb.db, tenantId, { reservationIds: [manualRes.id] });
    expect(releaseResult.releasedCount).toBe(1);
  });
});

describe("X1: COD, staff, and already-expired order reservations", () => {
  const mkVariant = async (suffix: string, onHand: number) => {
    const vId = `0199a0c3-0000-7000-8000-1000000000${suffix}`;
    await withTenant(rwDb.db, tenantId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO variants (id, tenant_id, product_id, sku, title, price)
        VALUES (${vId}, ${tenantId}, ${productId}, ${"SKU-X1-" + suffix}, ${"X1 " + suffix}, 5000)
        ON CONFLICT DO NOTHING;
      `);
      await tx.execute(sql`
        INSERT INTO inventory_levels (id, tenant_id, variant_id, location_id, on_hand, reserved)
        VALUES (${"0199a0c3-0000-7000-8000-2000000000" + suffix}, ${tenantId}, ${vId}, ${locationId}, ${onHand}, 0)
        ON CONFLICT (tenant_id, variant_id, location_id) DO UPDATE SET on_hand = ${onHand}, reserved = 0;
      `);
    });
    return vId;
  };

  const mkOrder = async (suffix: string, number: string) => {
    const oId = `0199a0c3-0000-7000-8000-3000000000${suffix}`;
    await withTenant(rwDb.db, tenantId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO orders (id, tenant_id, number, email, phone, subtotal, grand_total, shipping_address, status)
        VALUES (${oId}, ${tenantId}, ${number}, 'x1@example.com', '+919876543210', 5000, 5000, '{}'::jsonb, 'pending')
        ON CONFLICT DO NOTHING;
      `);
    });
    return oId;
  };

  const getLevel = async (vId: string) =>
    withTenant(rwDb.db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(inventoryLevels)
        .where(sql`${inventoryLevels.variantId} = ${vId} AND ${inventoryLevels.locationId} = ${locationId}`);
      return row!;
    });

  it("keeps COD reservation active past hold time; confirm takes stock once; cancel returns once", async () => {
    const vId = await mkVariant("01", 10);
    const codOrder = await mkOrder("01", "ORD-X1-COD-1");
    await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 2 }], { orderId: codOrder, ttlMinutes: -10 });

    await expireOldReservations(rwDb.db, tenantId);
    expect(await getLevel(vId)).toMatchObject({ onHand: 10, reserved: 2 });
    const [afterSweep] = await withTenant(rwDb.db, tenantId, (tx) =>
      tx.select().from(inventoryReservations).where(eq(inventoryReservations.orderId, codOrder)),
    );
    expect(afterSweep?.status).toBe("active");

    expect((await commitReservation(rwDb.db, tenantId, { orderId: codOrder })).committedCount).toBe(1);
    expect(await getLevel(vId)).toMatchObject({ onHand: 8, reserved: 0 });
    expect((await commitReservation(rwDb.db, tenantId, { orderId: codOrder })).committedCount).toBe(0);
    expect(await getLevel(vId)).toMatchObject({ onHand: 8, reserved: 0 });

    const cancelOrder = await mkOrder("02", "ORD-X1-COD-2");
    await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 2 }], { orderId: cancelOrder, ttlMinutes: -10 });
    await expireOldReservations(rwDb.db, tenantId);
    expect(await getLevel(vId)).toMatchObject({ onHand: 8, reserved: 2 });

    expect((await releaseReservation(rwDb.db, tenantId, { orderId: cancelOrder, reason: "cancelled" })).releasedCount).toBe(1);
    expect(await getLevel(vId)).toMatchObject({ onHand: 8, reserved: 0 });
    expect((await releaseReservation(rwDb.db, tenantId, { orderId: cancelOrder, reason: "cancelled" })).releasedCount).toBe(0);
  });

  it("keeps staff order reservation active past hold time while PEND- online hold still expires", async () => {
    const vId = await mkVariant("02", 10);
    const staffOrder = await mkOrder("03", "ORD-X1-STAFF-1");
    const onlineOrder = await mkOrder("04", "PEND-X1-ONLINE-1");
    await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 2 }], { orderId: staffOrder, ttlMinutes: -10 });
    await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 3 }], { orderId: onlineOrder, ttlMinutes: -10 });

    await expireOldReservations(rwDb.db, tenantId);
    expect(await getLevel(vId)).toMatchObject({ onHand: 10, reserved: 2 });

    const rows = await withTenant(rwDb.db, tenantId, (tx) =>
      tx.select().from(inventoryReservations).where(eq(inventoryReservations.variantId, vId)),
    );
    expect(rows.find((r) => r.orderId === staffOrder)?.status).toBe("active");
    expect(rows.find((r) => r.orderId === onlineOrder)?.status).toBe("expired");
  });

  it("settles an order whose hold already expired before this fix, once, leaving released/committed untouched", async () => {
    const vId = await mkVariant("03", 8);
    const oldOrder = await mkOrder("05", "ORD-X1-OLD-1");
    const [res] = await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 2 }], { orderId: oldOrder, ttlMinutes: -10 });
    // Simulate legacy expiry before this fix: status='expired', reserved returned.
    await withTenant(rwDb.db, tenantId, async (tx) => {
      await tx.update(inventoryReservations).set({ status: "expired" }).where(eq(inventoryReservations.id, res!.id));
      await tx.execute(sql`UPDATE inventory_levels SET reserved = reserved - 2 WHERE tenant_id = ${tenantId} AND variant_id = ${vId} AND location_id = ${locationId};`);
    });
    expect(await getLevel(vId)).toMatchObject({ onHand: 8, reserved: 0 });

    // Confirm commits the expired row from on_hand only.
    expect((await commitReservation(rwDb.db, tenantId, { orderId: oldOrder })).committedCount).toBe(1);
    expect(await getLevel(vId)).toMatchObject({ onHand: 6, reserved: 0 });

    const moves = await withTenant(rwDb.db, tenantId, (tx) =>
      tx.select().from(inventoryMovements).where(sql`${inventoryMovements.referenceId} = ${oldOrder}`),
    );
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ delta: -2, reason: "sold" });

    // Safe to call twice.
    expect((await commitReservation(rwDb.db, tenantId, { orderId: oldOrder })).committedCount).toBe(0);
    expect(await getLevel(vId)).toMatchObject({ onHand: 6, reserved: 0 });

    // Released row is never touched.
    const relOrder = await mkOrder("06", "ORD-X1-REL-1");
    const [relRes] = await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 1 }], { orderId: relOrder });
    await releaseReservation(rwDb.db, tenantId, { reservationIds: [relRes!.id] });
    expect((await commitReservation(rwDb.db, tenantId, { orderId: relOrder })).committedCount).toBe(0);
    expect(await getLevel(vId)).toMatchObject({ onHand: 6, reserved: 0 });
  });

  it("never drops on_hand below zero or reserved when settling an expired hold, and adds an order event", async () => {
    const vId = await mkVariant("04", 3);
    const otherOrder = await mkOrder("07", "ORD-X1-OTHER-1");
    const shortOrder = await mkOrder("08", "ORD-X1-SHORT-1");
    // 2 units actively reserved by another order; only 1 unreserved unit left.
    await reserveInventory(rwDb.db, tenantId, [{ variantId: vId, locationId, qty: 2 }], { orderId: otherOrder });
    // Simulate a legacy expired hold for 3 units on shortOrder.
    await withTenant(rwDb.db, tenantId, async (tx) => {
      await tx.insert(inventoryReservations).values({
        tenantId,
        variantId: vId,
        locationId,
        orderId: shortOrder,
        qty: 3,
        status: "expired",
        expiresAt: new Date(Date.now() - 60_000),
      });
    });

    await commitReservation(rwDb.db, tenantId, { orderId: shortOrder });
    expect(await getLevel(vId)).toMatchObject({ onHand: 2, reserved: 2 });

    const [row] = await withTenant(rwDb.db, tenantId, (tx) =>
      tx.select().from(inventoryReservations).where(eq(inventoryReservations.orderId, shortOrder)),
    );
    expect(row?.status).toBe("committed");

    const moves = await withTenant(rwDb.db, tenantId, (tx) =>
      tx.select().from(inventoryMovements).where(sql`${inventoryMovements.referenceId} = ${shortOrder}`),
    );
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ delta: -1, reason: "sold" });

    const events = await withTenant(rwDb.db, tenantId, (tx) =>
      tx.select().from(orderEvents).where(eq(orderEvents.orderId, shortOrder)),
    );
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0]!.message).toMatch(/stock/i);
  });
});
