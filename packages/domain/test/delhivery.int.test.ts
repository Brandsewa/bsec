/**
 * Delhivery app against a real database, with a stand-in for Delhivery (ADR-067). Proves what only the database and
 * state machines can: one parcel per click, order guards, cash on delivery, and stores never sharing anything.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  addDelhiveryPickupPoint,
  createAdminDraftOrder,
  estimateAdminDraftOrder,
  generateInvoice,
  quoteDelhiveryForDraft,
  getDelhiveryLabel,
  requestDelhiveryPickup,
  adjustInventory,
  advanceAdminOrder,
  bookDelhiveryParcel,
  cancelAdminOrder,
  cancelDelhiveryParcel,
  checkDelhiveryBooking,
  createProduct,
  createRuntime,
  getDelhiveryOrderPanel,
  getDelhiveryOverview,
  installApp,
  listInventoryLevels,
  listStoreApps,
  placeOrder,
  provisionTenant,
  revertAdminOrderStatus,
  saveDelhiveryToken,
  shipAdminOrderItems,
  syncDelhiveryTracking,
  updateAppSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { addToCart, getOrCreateCart } from "../src/storefront/cart.ts";

let env: TestDb;
let rt: Runtime;
let web: Runtime;
let ctx: TenantContext;
let other: TenantContext;
let variantId: string;
let pickupPointId: string;
let n = 0;

/** What the stand-in does next, and what it was asked. */
const courier = { pickups: [] as Array<{ expected_package_count: number }>, create: "ok" as "ok" | "refuse" | "lost", tracking: new Map<string, { type: string; status: string }>(), calls: [] as string[], hosts: [] as string[], waybill: 1000 };
const fetchFn = async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  courier.calls.push(u.pathname);
  courier.hosts.push(u.hostname);
  const json = (b: unknown) => new Response(JSON.stringify(b));
  if (u.pathname === "/waybill/api/fetch/json/") return json(`WB000${++courier.waybill}`);
  if (u.pathname === "/api/backend/clientwarehouse/create/") return json({ success: true });
  if (u.pathname === "/api/p/edit") return json({ status: true });
  if (u.pathname === "/c/api/pin-codes/json/") {
    const served = u.searchParams.get("filter_codes") !== "734101";
    return json({ delivery_codes: [{ postal_code: { cod: served ? "Y" : "N", pre_paid: served ? "Y" : "N", pickup: "Y" } }] });
  }
  if (u.pathname === "/api/kinko/v1/invoice/charges/.json") return json([{ total_amount: 80.66 }]);
  if (u.pathname === "/api/cmu/create.json") {
    if (courier.create === "lost") throw new Error("socket closed");
    if (courier.create === "refuse") return json({ success: false, rmk: "Insufficient balance" });
    const packages = [...String(init?.body).matchAll(/"waybill":"(\w+)"/g)].map((m) => ({ status: "Success", waybill: m[1], sort_code: "PNQ/A" }));
    return json({ success: true, packages });
  }
  if (u.pathname === "/fm/request/new/") {
    courier.pickups.push(JSON.parse(String(init?.body)) as { expected_package_count: number });
    return json({ pickup_id: `PU-${courier.pickups.length}` });
  }
  if (u.pathname === "/api/v1/packages/json/") {
    const rows = (u.searchParams.get("waybill") ?? "").split(",").flatMap((w) => {
      const t = courier.tracking.get(w);
      return t
        ? [{ Shipment: { AWB: w, Status: { Status: t.status, StatusType: t.type }, Scans: [{ ScanDetail: { Scan: t.status, ScanType: t.type, ScanDateTime: "2026-12-22T10:00:00" } }] } }]
        : [];
    });
    return json({ ShipmentData: rows });
  }
  throw new Error(`unexpected ${u.pathname}`);
};
const deps = { fetchFn };

const orderRow = async (id: string) => (await rt._db.db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0]!;
const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;

async function place(qty = 1) {
  const cart = await getOrCreateCart(web, ctx, `tok-dlv-${++n}`);
  await addToCart(web, ctx, { token: cart.token, variantId, quantity: qty });
  const placed = await placeOrder(web, ctx, {
    cartToken: cart.token,
    idempotencyKey: `idem_${cart.token}`,
    email: "b@dlv.example",
    phone: "9876543210",
    fullName: "Buyer",
    addressLine1: "1 St",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411001",
    paymentMethod: "cod",
  });
  return placed.orderId;
}

const itemsOf = async (orderId: string) => (await getDelhiveryOrderPanel(web, ctx, orderId)).items.map((i) => ({ orderItemId: i.orderItemId, quantity: i.quantity }));
const book = async (orderId: string) =>
  bookDelhiveryParcel(web, ctx, { orderId, pickupPointId, items: await itemsOf(orderId), weightGrams: 500, lengthCm: 10, breadthCm: 10, heightCm: 5, shippingMode: "Surface", notify: false }, deps);
/** Moves the courier's view and runs one poll for the order. */
async function courierSays(orderId: string, waybill: string, type: string, status: string) {
  courier.tracking.set(waybill, { type, status });
  await syncDelhiveryTracking(web._db.db, ctx.tenantId, deps, { orderId });
}

async function newStore(slug: string): Promise<TenantContext> {
  const t = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `o@${slug}.test`, name: "A" }, planCode: "starter", source: "platform_admin" });
  return {
    tenantId: t.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: t.ownerId },
    roles: ["store_owner"],
    permissions: ["products.read", "products.write", "orders.read", "orders.write", "orders.cancel", "apps.manage"],
    requestId: "r",
  };
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  ctx = await newStore("dlv-a");
  other = await newStore("dlv-b");
  await createProduct(web, ctx, { title: "Tea", status: "active", primaryCategoryId: await primaryCategory(web, ctx), variants: [{ sku: "D-1", title: "Default", price: 10000 }] });
  const level = (await listInventoryLevels(web, ctx, {})).items[0]!;
  variantId = level.variantId;
  await adjustInventory(web, ctx, { variantId, locationId: level.locationId, quantityDelta: 50, reason: "received" });
  await rt._db.db
    .update(schema.locations)
    .set({ pincode: "411001", address: { addressLine1: "2 Yard", city: "Pune", state: "Maharashtra" } })
    .where(eq(schema.locations.id, level.locationId));
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("Delhivery app", () => {
  it("is private: only a store Super Admin allows can see or install it", async () => {
    expect((await listStoreApps(web, ctx)).map((a) => a.key)).not.toContain("delhivery");
    expect(await errorOf(installApp(web, ctx, "delhivery"))).toMatch(/Not Found/);
    await rt._db.db.update(schema.platformApps).set({ allowedTenantIds: [ctx.tenantId] }).where(eq(schema.platformApps.key, "delhivery"));
    await installApp(web, ctx, "delhivery");
    expect((await listStoreApps(web, ctx)).map((a) => a.key)).toContain("delhivery");
    expect((await listStoreApps(web, other)).map((a) => a.key)).not.toContain("delhivery");
  });

  it("keeps the token encrypted, never hands it back, and no other store can see the setup", async () => {
    await saveDelhiveryToken(web, ctx, "test-token-abc123", "test");
    await updateAppSettings(web, ctx, "delhivery", { clientName: "DLVA", shippingMode: "Surface", weightGrams: 500, lengthCm: 10, breadthCm: 10, heightCm: 5 });
    const location = (await getDelhiveryOverview(web, ctx)).locations[0]!;
    await addDelhiveryPickupPoint(web, ctx, { locationId: location.id, name: "Main yard", phone: "+91 98765 43210", email: "o@dlv-a.test", registeredName: "DLVA" }, deps);
    const overview = await getDelhiveryOverview(web, ctx);
    pickupPointId = overview.pickupPoints[0]!.id;
    expect(overview.tokenSet).toBe(true);
    expect(JSON.stringify(overview)).not.toContain("test-token-abc123");
    const stored = await rt._db.db.select().from(schema.tenantSecrets).where(eq(schema.tenantSecrets.provider, "delhivery"));
    expect(stored).toHaveLength(1);
    expect(stored[0]!.ciphertext).not.toContain("test-token");

    const theirs = await getDelhiveryOverview(web, other);
    expect(theirs).toMatchObject({ tokenSet: false, pickupPoints: [] });
    for (const table of [schema.courierPickupPoints, schema.courierBookings]) {
      expect(await withTenant(web._db.db, other.tenantId, (tx) => tx.select().from(table))).toHaveLength(0);
    }
  });

  it("books one parcel, blocks everything that would ignore it, then delivers and collects the cash", async () => {
    courier.create = "ok";
    const orderId = await place(2);
    const booked = await book(orderId);
    expect(booked.status).toBe("booked");
    expect((await orderRow(orderId)).status).toBe("confirmed");
    const [f] = await rt._db.db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, orderId));
    expect(f).toMatchObject({ status: "label_created", carrier: "Delhivery", awb: booked.waybill });

    expect(await errorOf(book(orderId))).toBeTruthy();
    expect(await errorOf(cancelAdminOrder(web, ctx, { id: orderId, reason: "changed mind" }))).toMatch(/booked with the courier/);
    expect(await errorOf(revertAdminOrderStatus(web, ctx, { id: orderId, to: "in_progress" }))).toBeTruthy();

    await courierSays(orderId, booked.waybill, "UD", "In Transit");
    expect((await orderRow(orderId)).status).toBe("fulfilled");
    await courierSays(orderId, booked.waybill, "UD", "In Transit");
    const scans = await rt._db.db.select().from(schema.trackingEvents).where(eq(schema.trackingEvents.fulfillmentId, f!.id));
    expect(scans).toHaveLength(1); // polled twice, stored once

    await courierSays(orderId, booked.waybill, "DL", "Delivered");
    expect(await orderRow(orderId)).toMatchObject({ status: "delivered", paymentStatus: "cod_collected" });
  });

  it("a refused booking leaves every unit free to ship by hand", async () => {
    courier.create = "refuse";
    const orderId = await place(1);
    expect(await errorOf(book(orderId))).toMatch(/Insufficient balance/);
    expect((await getDelhiveryOrderPanel(web, ctx, orderId)).items).toHaveLength(1);
    await advanceAdminOrder(web, ctx, { id: orderId, to: "shipped", carrier: "Local", awb: "L-1" });
  });

  it("a lost reply stays unknown, holds the units, and is completed by looking it up", async () => {
    courier.create = "lost";
    const orderId = await place(1);
    const items = await itemsOf(orderId);
    const booked = await book(orderId);
    expect(booked.status).toBe("unknown");
    expect(await errorOf(shipAdminOrderItems(web, ctx, { id: orderId, items }))).toMatch(/not finished/);
    expect(await errorOf(book(orderId))).toBeTruthy();
    const creates = courier.calls.filter((c) => c === "/api/cmu/create.json").length;

    courier.tracking.set(booked.waybill, { type: "UD", status: "Manifested" });
    expect(await checkDelhiveryBooking(web, ctx, booked.bookingId, deps)).toEqual({ found: true });
    expect(courier.calls.filter((c) => c === "/api/cmu/create.json")).toHaveLength(creates); // never sent twice
    expect((await getDelhiveryOrderPanel(web, ctx, orderId)).bookings[0]).toMatchObject({ status: "booked", parcelStatus: "label_created" });
  });

  it("cancelling before pick-up tells Delhivery and frees the units; after pick-up it is refused", async () => {
    courier.create = "ok";
    const orderId = await place(1);
    const first = await book(orderId);
    await cancelDelhiveryParcel(web, ctx, first.bookingId, deps);
    expect(courier.calls).toContain("/api/p/edit");
    const second = await book(orderId);
    expect(second.status).toBe("booked");
    await courierSays(orderId, second.waybill, "UD", "Dispatched");
    expect(await errorOf(cancelDelhiveryParcel(web, ctx, second.bookingId, deps))).toMatch(/already has this parcel/);
  });

  it("keeps test and live apart: tokens, pickup addresses and where each parcel is looked up", async () => {
    const settings = { clientName: "DLVA", liveClientName: "DLVA LIVE", shippingMode: "Surface", weightGrams: 500, lengthCm: 10, breadthCm: 10, heightCm: 5 };
    courier.create = "ok";
    const orderId = await place(1);
    const testParcel = await book(orderId);

    await updateAppSettings(web, ctx, "delhivery", { ...settings, environment: "live" });
    // A test token and a test pickup address are no use to the live account.
    expect((await getDelhiveryOverview(web, ctx))).toMatchObject({ liveTokenSet: false, pickupPoints: [] });
    const next = await place(1);
    expect(await errorOf(book(next))).toMatch(/live Delhivery API token/);
    await saveDelhiveryToken(web, ctx, "live-token-xyz789", "live");
    expect(await errorOf(book(next))).toMatch(/Pickup address not found/);
    const location = (await getDelhiveryOverview(web, ctx)).locations[0]!;
    await addDelhiveryPickupPoint(web, ctx, { locationId: location.id, name: "Main yard", phone: "9876543210", email: "o@dlv-a.test", registeredName: "DLVA" }, deps);
    pickupPointId = (await getDelhiveryOverview(web, ctx)).pickupPoints[0]!.id;
    courier.hosts.length = 0;
    const liveParcel = await book(next);
    expect(new Set(courier.hosts)).toEqual(new Set(["track.delhivery.com"]));
    expect((await getDelhiveryOrderPanel(web, ctx, next)).bookings[0]).toMatchObject({ environment: "live", waybill: liveParcel.waybill });

    // The parcel booked in test is still cancelled at the test server.
    courier.hosts.length = 0;
    await cancelDelhiveryParcel(web, ctx, testParcel.bookingId, deps);
    expect(new Set(courier.hosts)).toEqual(new Set(["staging-express.delhivery.com"]));
  });

  it("charges a manual order exactly the quoted rate, GST included, and uses each quote once", async () => {
    const parcel = { pickupPointId, destinationPincode: "411001", weightGrams: 300, lengthCm: 13, breadthCm: 13, heightCm: 13, mode: "Surface" as const, paymentMode: "Prepaid" as const };
    await expect(quoteDelhiveryForDraft(web, ctx, { ...parcel, destinationPincode: "734101" }, deps)).rejects.toThrow(/does not/);
    const quote = await quoteDelhiveryForDraft(web, ctx, parcel, deps);
    expect(quote).toMatchObject({ amountPaise: 8066, chargeableGrams: 440 });

    const address = { fullName: "Buyer", addressLine1: "1 St", city: "Pune", state: "Maharashtra", pincode: "411001", country: "IN" };
    const draft = { email: "m@dlv.example", phone: "9876543210", shippingAddress: address, items: [{ variantId, quantity: 1 }], paymentOutcome: "paid" as const };
    const bare = await estimateAdminDraftOrder(web, ctx, { items: draft.items, shippingAddress: address, shippingOverride: { amount: 0 } });
    const estimate = await estimateAdminDraftOrder(web, ctx, { items: draft.items, shippingAddress: address, courierQuoteId: quote.quoteId });
    expect(Math.abs(estimate.grandTotal - bare.grandTotal - 8066)).toBeLessThanOrEqual(1);

    await expect(createAdminDraftOrder(web, ctx, { ...draft, shippingAddress: { ...address, pincode: "560001" }, courierQuoteId: quote.quoteId })).rejects.toThrow(/pincode changed/);
    const created = await createAdminDraftOrder(web, ctx, { ...draft, courierQuoteId: quote.quoteId });
    const order = await orderRow(created.orderId);
    expect(Number(order.grandTotal)).toBe(estimate.grandTotal);
    const invoice = await generateInvoice(web, ctx, { orderId: created.orderId });
    expect((invoice.totals as { grandTotal: number }).grandTotal).toBe(Number(order.grandTotal));
    await expect(createAdminDraftOrder(web, ctx, { ...draft, courierQuoteId: quote.quoteId })).rejects.toThrow(/Calculate the courier rate again/);

    const panel = await getDelhiveryOrderPanel(web, ctx, created.orderId);
    expect(panel.defaults).toMatchObject({ weightGrams: 300, lengthCm: 13 });
  });

  it("books several boxes as one shipment, labels each, and one pickup covers everything waiting", async () => {
    courier.create = "ok";
    const when = { date: "2026-12-24", time: "14:00" };
    const pickupFor = (bookingId: string) => requestDelhiveryPickup(web, ctx, { bookingId, ...when }, deps);
    // Clear what earlier tests left waiting, so the count below is only ours.
    const early = await book(await place(1));
    await pickupFor(early.bookingId);

    const orderId = await place(2);
    const box = { weightGrams: 800, lengthCm: 20, breadthCm: 15, heightCm: 5 };
    const booked = await bookDelhiveryParcel(web, ctx, { orderId, pickupPointId, items: await itemsOf(orderId), ...box, extraBoxes: [box, box], shippingMode: "Surface", notify: false }, deps);
    const single = await book(await place(1));
    const [f] = await rt._db.db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, orderId));
    expect(f!.weightGrams).toBe(2400);
    const label = await getDelhiveryLabel(web, ctx, booked.bookingId);
    expect(label.childWaybills).toHaveLength(2);
    expect(label.childWaybills).not.toContain(label.waybill);
    expect((await getDelhiveryOrderPanel(web, ctx, orderId)).bookings[0]!.boxCount).toBe(3);

    courier.pickups.length = 0;
    const { pickupId } = await pickupFor(booked.bookingId);
    expect(courier.pickups).toEqual([expect.objectContaining({ expected_package_count: 4 })]);
    expect(await errorOf(pickupFor(single.bookingId))).toMatch(/already requested/);
    expect(pickupId).toBeTruthy();

    courier.calls.length = 0;
    await cancelDelhiveryParcel(web, ctx, booked.bookingId, deps);
    expect(courier.calls.filter((c) => c === "/api/p/edit")).toHaveLength(3);
  });

  it("a return to origin is never recorded as delivered and collects no cash", async () => {
    courier.create = "ok";
    const orderId = await place(1);
    const booked = await book(orderId);
    await courierSays(orderId, booked.waybill, "UD", "In Transit");
    await courierSays(orderId, booked.waybill, "DL", "RTO");
    const [f] = await rt._db.db
      .select()
      .from(schema.fulfillments)
      .where(and(eq(schema.fulfillments.orderId, orderId), eq(schema.fulfillments.awb, booked.waybill)));
    expect(f!.status).toBe("rto_delivered");
    expect((await orderRow(orderId)).paymentStatus).toBe("cod_pending");
  });
});
