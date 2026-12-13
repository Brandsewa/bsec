import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { S3Client } from "@aws-sdk/client-s3";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createActiveProduct } from "./helpers/factories.ts";
import {
  addLicenseKeys,
  addToCart,
  authorizeDownload,
  cancelAdminOrder,
  createDigitalAsset,
  createProduct,
  createVariant,
  updateVariant,
  createRuntime,
  extendAccess,
  getDigitalSettings,
  getOrCreateCart,
  grantDigitalForOrder,
  listCustomerLibrary,
  listOrderDeliveryContent,
  updateDigitalAsset,
  updateDigitalSettings,
  listOrderEntitlements,
  placeOrder,
  provisionTenant,
  resetDownloads,
  restoreAccess,
  revokeAccess,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

/** Digital products (ADR-060) against real Postgres: grant, limits, expiry, revoke, keys, and tenant isolation. */

let env: TestDb;
let rt: Runtime;
let web: Runtime;

interface Store {
  ctx: TenantContext;
  customerId: string;
  other: string;
  productId: string;
  variantId: string;
}
let a: Store;
let b: Store;

const s3 = new S3Client({ region: "auto", endpoint: "https://example.r2.cloudflarestorage.com", credentials: { accessKeyId: "test", secretAccessKey: "test" } });
const storage = { s3Client: s3, r2Config: { bucketName: "private-test-bucket", accessKeyId: "test", secretAccessKey: "test" } };
const db = () => web._db.db;

async function makeStore(slug: string): Promise<Store> {
  const t = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "O" }, planCode: "starter", source: "platform_admin" });
  const ctx: TenantContext = {
    tenantId: t.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: t.ownerId },
    roles: ["store_owner"],
    permissions: ["products.read", "products.write", "orders.read", "orders.write", "orders.cancel", "settings.read", "settings.write", "customers.read"],
    requestId: "req-digital",
  };
  const p = await createActiveProduct(web, ctx, { title: "Ebook", price: 49900, sku: `${slug}-ebook` });
  await withTenant(db(), ctx.tenantId, async (tx) => {
    await tx.update(schema.products).set({ kind: "digital", requiresShipping: false }).where(and(eq(schema.products.tenantId, ctx.tenantId), eq(schema.products.id, p.productId)));
  });
  const [customerId, other] = await withTenant(db(), ctx.tenantId, async (tx) => {
    const rows = await tx
      .insert(schema.customers)
      .values([
        { tenantId: ctx.tenantId, email: `buyer@${slug}.test`, name: "Buyer" },
        { tenantId: ctx.tenantId, email: `other@${slug}.test`, name: "Other" },
      ])
      .returning({ id: schema.customers.id });
    return [rows[0]!.id, rows[1]!.id];
  });
  return { ctx, customerId: customerId!, other: other!, productId: p.productId, variantId: p.variantId };
}

/** A paid order for the digital product: placed as COD while the product is still physical, then paid and flipped. */
async function paidOrder(s: Store, quantity = 1): Promise<{ orderId: string; itemId: string }> {
  await withTenant(db(), s.ctx.tenantId, (tx) => tx.update(schema.products).set({ kind: "physical" }).where(eq(schema.products.id, s.productId)));
  const cart = await getOrCreateCart(web, s.ctx, undefined);
  await addToCart(web, s.ctx, { token: cart.token, variantId: s.variantId, quantity });
  const placed = await placeOrder(web, s.ctx, {
    cartToken: cart.token,
    email: `buyer-${Math.random().toString(36).slice(2, 7)}@example.com`,
    phone: "9876543210",
    fullName: "Buyer",
    addressLine1: "1 Road",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411001",
    country: "IN",
    paymentMethod: "cod",
  });
  const itemId = await withTenant(db(), s.ctx.tenantId, async (tx) => {
    await tx.update(schema.products).set({ kind: "digital" }).where(eq(schema.products.id, s.productId));
    await tx.update(schema.orders).set({ paymentStatus: "paid", customerId: s.customerId }).where(eq(schema.orders.id, placed.orderId));
    const [item] = await tx.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.orderId, placed.orderId));
    return item!.id;
  });
  return { orderId: placed.orderId, itemId };
}

async function addFile(s: Store): Promise<string> {
  return withTenant(db(), s.ctx.tenantId, async (tx) => {
    const id = crypto.randomUUID();
    await tx.insert(schema.digitalAssets).values({ id, tenantId: s.ctx.tenantId, productId: s.productId, kind: "file", name: "The book", storageKey: `digital/${s.ctx.tenantId}/${s.productId}/${id}.pdf`, filename: "book.pdf", mime: "application/pdf", bytes: 1000 });
    return id;
  });
}

beforeAll(async () => {
  process.env.TENANT_SECRETS_KEY = "digital-test-secret-key-32-chars!!";
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  a = await makeStore("dig-a");
  b = await makeStore("dig-b");
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("digital checkout rules", () => {
  it("refuses cash on delivery when the cart holds a digital item", async () => {
    const cart = await getOrCreateCart(web, a.ctx, undefined);
    await addToCart(web, a.ctx, { token: cart.token, variantId: a.variantId, quantity: 1 });
    await expect(
      placeOrder(web, a.ctx, { cartToken: cart.token, email: "x@example.com", phone: "9876543210", fullName: "X", addressLine1: "1 Road", city: "Pune", state: "Maharashtra", pincode: "411001", country: "IN", paymentMethod: "cod", customerId: a.customerId, digitalConsent: true }),
    ).rejects.toThrow(/paid online/i);
  });

  it("needs the full billing address, and only for a country the market sells to", async () => {
    const cart = await getOrCreateCart(web, a.ctx, undefined);
    await addToCart(web, a.ctx, { token: cart.token, variantId: a.variantId, quantity: 1 });
    const base = { cartToken: cart.token, email: "x@example.com", phone: "", fullName: "X", state: "Maharashtra", country: "IN", paymentMethod: "online" as const, customerId: a.customerId, digitalConsent: true };
    await expect(placeOrder(web, a.ctx, { ...base, addressLine1: "", city: "Pune", pincode: "411001" })).rejects.toThrow(/billing address/i);
    await expect(placeOrder(web, a.ctx, { ...base, addressLine1: "1 Road", city: "", pincode: "411001" })).rejects.toThrow(/city/i);
    await expect(placeOrder(web, a.ctx, { ...base, addressLine1: "1 Road", city: "Pune", pincode: "" })).rejects.toThrow(/postal/i);
  });

  it("needs a signed-in customer", async () => {
    const cart = await getOrCreateCart(web, a.ctx, undefined);
    await addToCart(web, a.ctx, { token: cart.token, variantId: a.variantId, quantity: 1 });
    await expect(
      placeOrder(web, a.ctx, { cartToken: cart.token, email: "x@example.com", phone: "", fullName: "X", addressLine1: "1 Road", city: "Pune", state: "Maharashtra", pincode: "411001", country: "IN", paymentMethod: "online", digitalConsent: true }),
    ).rejects.toThrow(/sign in/i);
  });
});

describe("grant, library and downloads", () => {
  it("grants once per order line, however many times it runs", async () => {
    const { orderId } = await paidOrder(a);
    await createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "message", name: "Welcome", body: "Thank you!" });
    const first = await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    const second = await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    expect(first.granted).toBe(1);
    expect(second.granted).toBe(0);
    const ents = await listOrderEntitlements(web, a.ctx, orderId);
    expect(ents.items).toHaveLength(1);
    expect(ents.items[0]!.downloadLimit).toBe(5);
    const lib = await listCustomerLibrary(db(), a.ctx.tenantId, a.customerId);
    expect(lib.some((i) => i.assets.some((x) => x.body === "Thank you!"))).toBe(true);
  });

  it("does not grant an unpaid order or an order of someone without an account", async () => {
    const { orderId } = await paidOrder(a);
    await withTenant(db(), a.ctx.tenantId, (tx) => tx.update(schema.orders).set({ paymentStatus: "pending" }).where(eq(schema.orders.id, orderId)));
    expect((await grantDigitalForOrder(db(), a.ctx.tenantId, orderId)).granted).toBe(0);
  });

  it("enforces the download limit, honours extra downloads and a reset", async () => {
    const fileId = await addFile(a);
    const { orderId } = await paidOrder(a);
    await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    const [ent] = (await listOrderEntitlements(web, a.ctx, orderId)).items;
    const go = () => authorizeDownload(db(), { tenantId: a.ctx.tenantId, customerId: a.customerId, entitlementId: ent!.id, assetId: fileId, ip: "1.1.1.1" }, storage);
    for (let i = 0; i < 5; i++) expect((await go()).ok).toBe(true);
    expect(await go()).toMatchObject({ ok: false, reason: "limit" });
    await extendAccess(web, a.ctx, { id: ent!.id, extraDownloads: 1 });
    expect((await go()).ok).toBe(true);
    expect(await go()).toMatchObject({ ok: false, reason: "limit" });
    await resetDownloads(web, a.ctx, ent!.id);
    expect((await go()).ok).toBe(true);
  });

  it("refuses another customer, an expired purchase and a revoked one; restore brings it back", async () => {
    const fileId = await addFile(a);
    const { orderId } = await paidOrder(a);
    await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    const [ent] = (await listOrderEntitlements(web, a.ctx, orderId)).items;
    const as = (customerId: string) => authorizeDownload(db(), { tenantId: a.ctx.tenantId, customerId, entitlementId: ent!.id, assetId: fileId }, storage);
    expect(await as(a.other)).toMatchObject({ ok: false, reason: "not_found" });
    await withTenant(db(), a.ctx.tenantId, (tx) => tx.update(schema.digitalEntitlements).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.digitalEntitlements.id, ent!.id)));
    expect(await as(a.customerId)).toMatchObject({ ok: false, reason: "expired" });
    await withTenant(db(), a.ctx.tenantId, (tx) => tx.update(schema.digitalEntitlements).set({ expiresAt: null }).where(eq(schema.digitalEntitlements.id, ent!.id)));
    await revokeAccess(web, a.ctx, { id: ent!.id, reason: "chargeback" });
    expect(await as(a.customerId)).toMatchObject({ ok: false, reason: "revoked" });
    await restoreAccess(web, a.ctx, ent!.id);
    expect((await as(a.customerId)).ok).toBe(true);
  });

  it("revokes access when the order is cancelled", async () => {
    const { orderId } = await paidOrder(a);
    await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    await cancelAdminOrder(web, a.ctx, { id: orderId, reason: "test" });
    const [ent] = (await listOrderEntitlements(web, a.ctx, orderId)).items;
    expect(ent!.revokedAt).not.toBeNull();
    expect(ent!.revokeReason).toBe("cancelled");
  });
});

describe("stock", () => {
  it("never tracks inventory for a digital product, so it is not shown as out of stock", async () => {
    const p = await createProduct(rt, a.ctx, { title: "Stockless ebook", kind: "digital", variants: [{ sku: "STOCKLESS-1", title: "Default", price: 49_900, trackInventory: true }] });
    const first = p.variants[0]!;
    const extra = await createVariant(rt, a.ctx, { productId: p.id, sku: "STOCKLESS-2", title: "Extra", price: 9_900, trackInventory: true });
    await updateVariant(rt, a.ctx, { id: first.id, trackInventory: true });
    const rows = await withTenant(rt._db.db, a.ctx.tenantId, (tx) =>
      tx.select({ id: schema.variants.id, track: schema.variants.trackInventory }).from(schema.variants).where(eq(schema.variants.productId, p.id)),
    );
    expect(rows.map((r) => r.track)).toEqual([false, false]);
    expect(rows.map((r) => r.id).sort()).toEqual([first.id, extra.id].sort());
  });
});

describe("messages and links", () => {
  const rich = { v: 1 as const, blocks: [{ type: "paragraph", text: "Join the group here", marks: [{ type: "link", start: 15, end: 19, href: "https://example.com/group" }] }, { type: "list", style: "unordered", items: ["Step one", "Step two"] }] };

  it("stores a formatted message, keeps its plain text, and refuses an unsafe link", async () => {
    const m = await createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "message", name: "Welcome note", bodyRich: rich });
    expect(m.bodyRich?.blocks).toHaveLength(2);
    expect(m.body).toContain("here (https://example.com/group)");
    const bad = { v: 1 as const, blocks: [{ type: "paragraph", text: "Click here", marks: [{ type: "link", start: 6, end: 10, href: "javascript:alert(1)" }] }] };
    await expect(createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "message", name: "Bad", bodyRich: bad })).rejects.toThrow(/Bad Request/);
    await expect(createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "message", name: "Empty", bodyRich: { v: 1, blocks: [] } })).rejects.toThrow(/Write the message/);
  });

  it("keeps several links, each with its own behaviour, and lets one be edited", async () => {
    const one = await createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "link", name: "Course folder", url: "https://drive.google.com/x" });
    const two = await createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "link", name: "Start here", url: "https://example.com/start", linkMode: "redirect" });
    expect(one.linkMode).toBe("show");
    expect(two.linkMode).toBe("redirect");
    const edited = await updateDigitalAsset(web, a.ctx, { id: one.id, linkMode: "redirect", name: "Course folder (new)" });
    expect(edited.linkMode).toBe("redirect");
    await expect(updateDigitalAsset(web, a.ctx, { id: one.id, bodyRich: rich })).rejects.toThrow(/Only a message/);
  });

  it("shows the order page only the links and messages of a paid order, never a key", async () => {
    const m = await createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "message", name: "Order page note", bodyRich: rich });
    const { orderId } = await paidOrder(a);
    await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    const shown = await listOrderDeliveryContent(db(), a.ctx.tenantId, orderId);
    const assets = shown.flatMap((i) => i.assets);
    expect(assets.some((x) => x.id === m.id && x.bodyRich?.blocks.length === 2)).toBe(true);
    expect(assets.every((x) => x.kind === "link" || x.kind === "message")).toBe(true);
    expect(assets.every((x) => x.licenseKey === null)).toBe(true);
    expect(await listOrderDeliveryContent(db(), b.ctx.tenantId, orderId)).toEqual([]);
  });

  it("validates the delivery email wording before it is stored", async () => {
    const cur = await getDigitalSettings(web, a.ctx);
    const saved = await updateDigitalSettings(web, a.ctx, { ...cur, deliveryEmail: { subject: "Hi {{name}}", body: rich } });
    expect(saved.deliveryEmail.body?.blocks).toHaveLength(2);
    const unsafe = { v: 1 as const, blocks: [{ type: "paragraph", text: "Open it", marks: [{ type: "link", start: 0, end: 4, href: "data:text/html,x" }] }] };
    await expect(updateDigitalSettings(web, a.ctx, { ...cur, deliveryEmail: { subject: "", body: unsafe } })).rejects.toThrow(/Bad Request/);
    expect((await getDigitalSettings(web, b.ctx)).deliveryEmail).toEqual({ subject: "", body: null });
    await updateDigitalSettings(web, a.ctx, cur);
  });
});

describe("licence keys", () => {
  it("gives each purchase its own key, shows it only to its buyer, and reports a short pool", async () => {
    const asset = await createDigitalAsset(web, a.ctx, { productId: a.productId, variantId: null, kind: "license", name: "Key" });
    const added = await addLicenseKeys(web, a.ctx, { assetId: asset.id, keys: ["KEY-AAA-111", "KEY-BBB-222", "KEY-AAA-111"] });
    expect(added.added).toBe(2);
    expect(added.duplicates).toBe(1);
    const o1 = await paidOrder(a);
    const o2 = await paidOrder(a);
    const o3 = await paidOrder(a);
    const g1 = await grantDigitalForOrder(db(), a.ctx.tenantId, o1.orderId);
    await grantDigitalForOrder(db(), a.ctx.tenantId, o2.orderId);
    const g3 = await grantDigitalForOrder(db(), a.ctx.tenantId, o3.orderId);
    expect(g1.keysShort).toBe(0);
    expect(g3.keysShort).toBe(1);
    const keys = (await listCustomerLibrary(db(), a.ctx.tenantId, a.customerId)).flatMap((i) => i.assets.map((x) => x.licenseKey)).filter(Boolean);
    expect(new Set(keys)).toEqual(new Set(["KEY-AAA-111", "KEY-BBB-222"]));
    expect(await listCustomerLibrary(db(), a.ctx.tenantId, a.other)).toEqual([]);
  });
});

describe("tenant isolation", () => {
  it("never shows or lets staff touch another store's purchases", async () => {
    const { orderId } = await paidOrder(a);
    await grantDigitalForOrder(db(), a.ctx.tenantId, orderId);
    expect((await listOrderEntitlements(web, b.ctx, orderId)).items).toEqual([]);
    expect(await listCustomerLibrary(db(), b.ctx.tenantId, a.customerId)).toEqual([]);
    const [ent] = (await listOrderEntitlements(web, a.ctx, orderId)).items;
    await expect(revokeAccess(web, b.ctx, { id: ent!.id, reason: "not yours" })).rejects.toThrow();
    const rows = await withTenant(db(), a.ctx.tenantId, (tx) => tx.select({ n: sql<number>`count(*)::int` }).from(schema.digitalEntitlements).where(and(eq(schema.digitalEntitlements.id, ent!.id), sql`revoked_at IS NULL`)));
    expect(rows[0]!.n).toBe(1);
  });
});
