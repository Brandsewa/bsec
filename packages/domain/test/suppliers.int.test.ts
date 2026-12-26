/**
 * Supplier apps against a real database, with a stand-in for Supliful built from its documented shapes (ADR-078).
 * Proves what only the database and state machines can: one supplier order however often we try, only paid orders sent
 * by themselves, supplier lines only, tracking as a normal shipment, and stores never sharing anything.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  adjustInventory,
  approveSupplierOrder,
  cancelAdminOrder,
  cancelSupplierOrder,
  createProduct,
  createRuntime,
  getProduct,
  getSupplierOverview,
  importSupplierProducts,
  installApp,
  listInventoryLevels,
  listStoreApps,
  listSupplierCatalog,
  listSupplierOrders,
  placeOrder,
  processSupplierStore,
  provisionTenant,
  retrySupplierOrder,
  saveSupplierKey,
  syncSupplierCatalog,
  updateAppSettings,
  updateProduct,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { addToCart, getOrCreateCart } from "../src/storefront/cart.ts";

let env: TestDb;
let rt: Runtime;
let web: Runtime;
let ctx: TenantContext;
let other: TenantContext;
let ownVariant: string;
const imported: Record<string, { productId: string; variantId: string }> = {};
let n = 0;

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

/** The stand-in: what it offers, what it does next, and what it was asked. */
const supplier = {
  products: new Map([
    [P1, { name: "Lip Balm", available: true }],
    [P2, { name: "Gummies", available: true }],
  ]),
  create: "ok" as "ok" | "refuse" | "lost",
  cancel: "ok" as "ok" | "late",
  orders: new Map<string, { id: string; body: { lines: { productId: string; quantity: number }[]; externalOrderId: string }; status: string; shipped: boolean }>(),
  posts: [] as { key: string; body: string }[],
  cancels: 0,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const raw = (id: string, p: { name: string; available: boolean }) => ({
  id,
  name: p.name,
  description: "From the supplier",
  sku: `SKU-${p.name.toUpperCase().replace(/\s/g, "")}`,
  retailPrice: 20,
  imageUrl: null,
  mockupUrls: [],
  available: p.available,
  status: "active",
});

const fetchFn = async (url: string, init: RequestInit) => {
  const u = new URL(url);
  const path = u.pathname.replace("/v1", "");
  if (path === "/products") return json({ data: [...supplier.products].map(([id, p]) => raw(id, p)), nextCursor: null });
  if (path.startsWith("/products/")) {
    const p = supplier.products.get(path.slice(10));
    return p ? json(raw(path.slice(10), p)) : json({ title: "not found" }, 404);
  }
  if (path === "/orders" && init.method === "POST") {
    const key = (init.headers as Record<string, string>)["idempotency-key"]!;
    supplier.posts.push({ key, body: String(init.body) });
    if (supplier.create === "refuse") return json({ title: "validation-failed", detail: "Invalid address", status: 422 }, 422);
    // "lost": the supplier takes the order and the reply never arrives.
    const known = supplier.orders.get(key) ?? { id: `test_${supplier.orders.size + 1}`, body: JSON.parse(String(init.body)), status: "NEW", shipped: false };
    supplier.orders.set(key, known);
    if (supplier.create === "lost") throw new Error("socket closed");
    return json({ id: known.id }, 201);
  }
  const order = [...supplier.orders.values()].find((o) => path.startsWith(`/orders/${o.id}`));
  if (!order) return json({ title: "not found" }, 404);
  if (path.endsWith("/cancel")) {
    supplier.cancels += 1;
    if (supplier.cancel === "late") return json({ title: "order-not-cancelable", status: 409 }, 409);
    order.status = "CANCELED";
    return json({ id: order.id });
  }
  return json({
    id: order.id,
    status: order.status,
    onHold: false,
    onHoldReasons: [],
    lines: order.body.lines.map((l, i) => ({ id: `l${i}`, productId: l.productId, quantity: l.quantity, shipmentId: order.shipped ? "s1" : null })),
    shipments: order.shipped
      ? [{ id: "s1", status: "shipped", trackingNumber: "TRACK1", trackingUrl: "https://track.example/TRACK1", lineIds: order.body.lines.map((_, i) => `l${i}`) }]
      : [],
  });
};
const deps = { fetchFn };

const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;
const sweep = (tenant = ctx) => processSupplierStore(web._db.db, tenant.tenantId, "supliful", deps);
const rowsOf = (orderId: string) => rt._db.db.select().from(schema.supplierOrders).where(eq(schema.supplierOrders.orderId, orderId));
const orderRow = async (id: string) => (await rt._db.db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0]!;
const markPaid = (id: string) => rt._db.db.update(schema.orders).set({ paymentStatus: "paid" }).where(eq(schema.orders.id, id));
const due = (orderId: string) =>
  rt._db.db.update(schema.supplierOrders).set({ nextAttemptAt: null, nextPollAt: new Date(0) }).where(eq(schema.supplierOrders.orderId, orderId));

async function place(lines: [string, number][], paid = false) {
  const cart = await getOrCreateCart(web, ctx, `tok-sup-${++n}`);
  for (const [variantId, quantity] of lines) await addToCart(web, ctx, { token: cart.token, variantId, quantity });
  const placed = await placeOrder(web, ctx, {
    cartToken: cart.token,
    idempotencyKey: `idem_${cart.token}`,
    email: "buyer@sup.example",
    phone: "9876543210",
    fullName: "Ana Buyer",
    addressLine1: "1 Main Street",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411001",
    paymentMethod: "cod",
  });
  if (paid) await markPaid(placed.orderId);
  return placed.orderId;
}

async function newStore(slug: string): Promise<TenantContext> {
  const t = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `o@${slug}.test`, name: "A" }, planCode: "starter", source: "platform_admin" });
  return {
    tenantId: t.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: t.ownerId },
    roles: ["store_owner"],
    permissions: ["products.read", "products.write", "content.write", "orders.read", "orders.write", "orders.cancel", "apps.manage"],
    requestId: "r",
  };
}

beforeAll(async () => {
  process.env.TENANT_SECRETS_KEY ??= Buffer.alloc(32, 7).toString("base64");
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  ctx = await newStore("sup-a");
  other = await newStore("sup-b");
  await createProduct(web, ctx, { title: "Own tea", status: "active", primaryCategoryId: await primaryCategory(web, ctx), variants: [{ sku: "OWN-1", title: "Default", price: 10000 }] });
  const level = (await listInventoryLevels(web, ctx, {})).items[0]!;
  ownVariant = level.variantId;
  await adjustInventory(web, ctx, { variantId: ownVariant, locationId: level.locationId, quantityDelta: 50, reason: "received" });
  await rt._db.db.update(schema.platformApps).set({ allowedTenantIds: [ctx.tenantId, other.tenantId] }).where(eq(schema.platformApps.key, "supliful"));
  await installApp(web, ctx, "supliful");
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("supplier apps", () => {
  it("are private: a store that was not chosen does not see them", async () => {
    expect((await listStoreApps(web, ctx)).map((a) => a.key)).not.toContain("roastify");
    expect(await errorOf(installApp(web, ctx, "roastify"))).toMatch(/Not Found/);
  });

  it("keeps the key encrypted and never hands it back", async () => {
    await saveSupplierKey(web, ctx, "supliful", "live-looking-key-123456");
    const [secret] = await rt._db.db.select().from(schema.tenantSecrets).where(and(eq(schema.tenantSecrets.tenantId, ctx.tenantId), eq(schema.tenantSecrets.provider, "supliful")));
    expect(secret!.ciphertext).not.toContain("live-looking");
    const overview = await getSupplierOverview(web, ctx, "supliful");
    expect(overview).toMatchObject({ keySet: true, testMode: true, settings: { approval: "auto", mode: "test" } });
    expect(JSON.stringify(overview)).not.toContain("live-looking");
    const audit = await rt._db.db.select().from(schema.auditLogs).where(eq(schema.auditLogs.tenantId, ctx.tenantId));
    expect(JSON.stringify(audit.map((a) => a.diff))).not.toContain("live-looking");
  });

  it("imports chosen products as drafts at the merchant's price, once", async () => {
    expect(await errorOf(importSupplierProducts(web, ctx, { provider: "supliful", items: [{ id: P1, price: 0 }] }, deps))).toMatch(/price/);
    const { results } = await importSupplierProducts(web, ctx, { provider: "supliful", items: [{ id: P1, price: 45000 }, { id: P2, price: 60000 }] }, deps);
    expect(results.map((r) => r.error)).toEqual([null, null]);
    for (const [external, r] of [[P1, results[0]!], [P2, results[1]!]] as const) {
      const product = await getProduct(web, ctx, { id: r.productId! });
      expect(product.status).toBe("draft");
      expect(Number(product.variants[0]!.price)).toBe(external === P1 ? 45000 : 60000);
      expect(product.variants[0]!.trackInventory).toBe(false);
      imported[external] = { productId: r.productId!, variantId: product.variants[0]!.id };
    }
    const again = await importSupplierProducts(web, ctx, { provider: "supliful", items: [{ id: P1, price: 1000 }] }, deps);
    expect(again.results[0]!.error).toBe("Already imported");
    const catalog = await listSupplierCatalog(web, ctx, { provider: "supliful" }, deps);
    expect(catalog.products.find((p) => p.id === P1)!.productId).toBe(imported[P1]!.productId);
    const category = await primaryCategory(web, ctx);
    for (const p of Object.values(imported)) await updateProduct(web, ctx, { id: p.productId, status: "active", primaryCategoryId: category });
  });

  it("never sends a cash on delivery order by itself, and sends only the supplier's lines after approval", async () => {
    const orderId = await place([[ownVariant, 1], [imported[P1]!.variantId, 2]]);
    await sweep();
    let [row] = await rowsOf(orderId);
    expect(row).toMatchObject({ status: "pending_approval", provider: "supliful" });
    expect(row!.items).toMatchObject([{ quantity: 2 }]);
    expect(supplier.posts).toHaveLength(0);

    await approveSupplierOrder(web, ctx, row!.id);
    await sweep();
    await sweep();
    [row] = await rowsOf(orderId);
    expect(row).toMatchObject({ status: "sent", test: true });
    expect(supplier.posts).toHaveLength(1);
    expect(JSON.parse(supplier.posts[0]!.body)).toMatchObject({ testMode: true, externalOrderId: row!.id, lines: [{ productId: P1, quantity: 2 }], shippingAddress: { stateCode: "MH", countryCode: "IN" } });
    expect(await rowsOf(orderId)).toHaveLength(1);
  });

  it("sends a paid order by itself, and a lost reply is repeated with the same key and body", async () => {
    supplier.create = "lost";
    const before = supplier.posts.length;
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    let [row] = await rowsOf(orderId);
    expect(row).toMatchObject({ status: "queued", attempts: 1 });
    supplier.create = "ok";
    await due(orderId);
    await sweep();
    [row] = await rowsOf(orderId);
    expect(row!.status).toBe("sent");
    const [a, b] = supplier.posts.slice(before);
    expect(b).toEqual(a);
    expect([...supplier.orders.keys()].filter((k) => k === row!.id)).toHaveLength(1);
  });

  it("shows a refusal as a problem and sends a new request on retry", async () => {
    supplier.create = "refuse";
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    let [row] = await rowsOf(orderId);
    expect(row).toMatchObject({ status: "failed", problem: "Invalid address", revision: 2 });
    expect((await listSupplierOrders(web, ctx, { provider: "supliful", view: "problems" })).map((o) => o.orderId)).toContain(orderId);
    supplier.create = "ok";
    await retrySupplierOrder(web, ctx, row!.id);
    await sweep();
    [row] = await rowsOf(orderId);
    expect(row!.status).toBe("sent");
    expect(supplier.posts.at(-1)!.key).toBe(`${row!.id}-2`);
  });

  it("does not add a shipment for a test order", async () => {
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    const [row] = await rowsOf(orderId);
    supplier.orders.get(row!.id)!.shipped = true;
    await due(orderId);
    await sweep();
    expect(await rt._db.db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, orderId))).toHaveLength(0);
    expect((await listSupplierOrders(web, ctx, { provider: "supliful", view: "all" })).find((o) => o.orderId === orderId)!.tracking).toEqual([{ number: "TRACK1", url: "https://track.example/TRACK1" }]);
  });

  it("turns a live parcel into one normal shipment for the supplier's lines", async () => {
    await updateAppSettings(web, ctx, "supliful", { approval: "auto", mode: "live" });
    const orderId = await place([[ownVariant, 1], [imported[P1]!.variantId, 2]]);
    await markPaid(orderId);
    await sweep();
    const [row] = await rowsOf(orderId);
    expect(row).toMatchObject({ status: "sent", test: false });
    expect(JSON.parse(supplier.posts.at(-1)!.body)).not.toHaveProperty("testMode");
    supplier.orders.get(row!.id)!.shipped = true;
    for (let i = 0; i < 2; i += 1) {
      await due(orderId);
      await sweep();
    }
    const parcels = await rt._db.db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, orderId));
    expect(parcels).toHaveLength(1);
    expect(parcels[0]).toMatchObject({ awb: "TRACK1", trackingUrl: "https://track.example/TRACK1", carrier: "Supliful", status: "in_transit" });
    const items = await rt._db.db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    expect(items.map((i) => [i.variantId === ownVariant, i.fulfilledQty]).sort()).toEqual([[false, 2], [true, 0]]);
    expect((await orderRow(orderId)).status).toBe("partially_fulfilled");
  });

  it("asks the supplier to cancel when the store cancels, and says when it is too late", async () => {
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    supplier.cancel = "late";
    await cancelAdminOrder(web, ctx, { id: orderId, reason: "changed mind" });
    const cancels = supplier.cancels;
    await sweep();
    await sweep();
    let [row] = await rowsOf(orderId);
    expect(supplier.cancels).toBe(cancels + 1);
    expect(row).toMatchObject({ status: "sent", cancelRequested: true });
    expect(row!.problem).toMatch(/could not cancel/);
    supplier.cancel = "ok";
    await cancelSupplierOrder(web, ctx, row!.id, deps);
    [row] = await rowsOf(orderId);
    expect(row!.status).toBe("cancelled");
  });

  it("never sends an order cancelled before it left", async () => {
    await updateAppSettings(web, ctx, "supliful", { approval: "manual", mode: "test" });
    const posts = supplier.posts.length;
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    await cancelAdminOrder(web, ctx, { id: orderId, reason: "x" });
    await sweep();
    expect((await rowsOf(orderId))[0]!.status).toBe("cancelled");
    expect(supplier.posts).toHaveLength(posts);
    await updateAppSettings(web, ctx, "supliful", { approval: "auto", mode: "test" });
  });

  it("marks a product sold out without touching what the merchant wrote", async () => {
    await updateProduct(web, ctx, { id: imported[P2]!.productId, title: "My own gummies" });
    supplier.products.set(P2, { name: "Gummies renamed", available: false });
    await syncSupplierCatalog(web._db.db, ctx.tenantId, "supliful", deps);
    let product = await getProduct(web, ctx, { id: imported[P2]!.productId });
    expect(product.title).toBe("My own gummies");
    expect(Number(product.variants[0]!.price)).toBe(60000);
    expect(product.variants[0]!.trackInventory).toBe(true);
    supplier.products.set(P2, { name: "Gummies", available: true });
    await syncSupplierCatalog(web._db.db, ctx.tenantId, "supliful", deps);
    product = await getProduct(web, ctx, { id: imported[P2]!.productId });
    expect(product.variants[0]!.trackInventory).toBe(false);
  });

  it("makes one supplier order however many sweeps run at once", async () => {
    const posts = supplier.posts.length;
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await Promise.all([sweep(), sweep(), sweep(), sweep()]);
    await sweep();
    const rows = await rowsOf(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("sent");
    expect(supplier.posts).toHaveLength(posts + 1);
  });

  it("repeats the same request after a worker dies mid-send, and after a person retries an unanswered order", async () => {
    const posts = supplier.posts.length;
    supplier.create = "lost";
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    let [row] = await rowsOf(orderId);
    // A worker that died between the call and writing the answer leaves the row "sending".
    await rt._db.db.update(schema.supplierOrders).set({ status: "sending", updatedAt: new Date(Date.now() - 10 * 60_000) }).where(eq(schema.supplierOrders.id, row!.id));
    await sweep();
    // Every automatic try used up: the merchant retries by hand, much later.
    await rt._db.db.update(schema.supplierOrders).set({ status: "queued", attempts: 5, nextAttemptAt: null }).where(eq(schema.supplierOrders.id, row!.id));
    await sweep();
    [row] = await rowsOf(orderId);
    expect(row).toMatchObject({ status: "failed", revision: 1 });
    supplier.create = "ok";
    await retrySupplierOrder(web, ctx, row!.id);
    await Promise.all([sweep(), sweep()]);
    [row] = await rowsOf(orderId);
    expect(row!.status).toBe("sent");
    const sentNow = supplier.posts.slice(posts);
    expect(new Set(sentNow.map((p) => p.key))).toEqual(new Set([row!.id]));
    expect(new Set(sentNow.map((p) => p.body)).size).toBe(1);
    expect([...supplier.orders.keys()].filter((k) => k.startsWith(row!.id))).toEqual([row!.id]);
  });

  it("records one shipment when tracking is read by two jobs at once", async () => {
    await updateAppSettings(web, ctx, "supliful", { approval: "auto", mode: "live" });
    const orderId = await place([[imported[P1]!.variantId, 1]], true);
    await sweep();
    const [row] = await rowsOf(orderId);
    supplier.orders.get(row!.id)!.shipped = true;
    await due(orderId);
    await Promise.all([sweep(), sweep(), sweep()]);
    await due(orderId);
    await sweep();
    expect(await rt._db.db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, orderId))).toHaveLength(1);
    const items = await rt._db.db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    expect(items.map((i) => i.fulfilledQty)).toEqual([1]);
    expect((await rowsOf(orderId))[0]!.problem).toBeNull();
    await updateAppSettings(web, ctx, "supliful", { approval: "auto", mode: "test" });
  });

  it("starts in test mode and stays there until someone switches it", async () => {
    await installApp(web, other, "supliful");
    await saveSupplierKey(web, other, "supliful", "a-key-that-looks-live-123456");
    expect(await getSupplierOverview(web, other, "supliful")).toMatchObject({ testMode: true, settings: { approval: "auto", mode: "test" } });
  });

  it("keeps stores apart", async () => {
    await installApp(web, other, "supliful");
    await saveSupplierKey(web, other, "supliful", "other-store-key-123456");
    await sweep(other);
    expect(await listSupplierOrders(web, other, { provider: "supliful", view: "all" })).toEqual([]);
    const [mine] = await rt._db.db.select().from(schema.supplierOrders).where(eq(schema.supplierOrders.tenantId, ctx.tenantId)).limit(1);
    expect(await errorOf(approveSupplierOrder(web, other, mine!.id))).toMatch(/Not Found/);
    expect(await errorOf(cancelSupplierOrder(web, other, mine!.id, deps))).toMatch(/Not Found/);
    expect(await withTenant(web._db.db, other.tenantId, (tx) => tx.select().from(schema.supplierProducts))).toHaveLength(0);
  });
});
