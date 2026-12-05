/**
 * Integration (ADR-057): an Indian store that is not registered, or under the composition scheme, charges and shows no GST,
 * delivers only within its state, and orders keep the status they were placed under. Real Postgres.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client as PgClient } from "pg";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  addToCart,
  createAdminDraftOrder,
  createRuntime,
  generateInvoice,
  getCheckoutTax,
  getOrCreateCart,
  getTaxSettings,
  isStoreGstExempt,
  placeOrder,
  provisionTenant,
  updateTaxSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rtPlatform: Runtime;
let rt: Runtime;
let pg: PgClient;
let ctx: TenantContext;
let variantId = "";

const GSTIN = "29AAFCD5862R1ZR";

async function cartWithItem() {
  const cart = await getOrCreateCart(rt, ctx);
  await addToCart(rt, ctx, { token: cart.token, variantId, quantity: 1 });
  return getOrCreateCart(rt, ctx, cart.token);
}

const place = (token: string, state: string) =>
  placeOrder(rt, ctx, { cartToken: token, email: "in@example.com", phone: "9876543210", fullName: "Asha", addressLine1: "5 Park Road", city: "City", state, pincode: "560001", paymentMethod: "cod" });

const order = (id: string) => withTenant(rt._db.db, ctx.tenantId, async (tx) => (await tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id))))[0]!);

const draft = (state: string) =>
  createAdminDraftOrder(rt, ctx, {
    email: "in@example.com",
    shippingAddress: { fullName: "Asha", addressLine1: "5 Park Road", city: "City", state, pincode: "560001", country: "IN" },
    items: [{ variantId, quantity: 1 }],
    shippingOverride: { amount: 0, reason: "test" },
  });

beforeAll(async () => {
  env = await startTestDb();
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 8 });
  const PG = (await import("pg")).default;
  pg = new PG.Client({ connectionString: env.superUrl });
  await pg.connect();
  await seedPlatformStaff(rtPlatform._db.db, { email: "gst-admin@platform.test", role: "platform_admin" });
  const t = await provisionTenant(rtPlatform, { storeName: "gst-status", slug: "gst-status", owner: { email: "owner@gst-status.test", name: "Owner" }, planCode: "growth", source: "platform_admin" });
  ctx = { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: "req-gst-status" };
  const productId = crypto.randomUUID();
  variantId = crypto.randomUUID();
  const [loc] = (await pg.query(`select id from locations where tenant_id = $1 limit 1`, [t.tenantId])).rows as { id: string }[];
  await pg.query(`insert into products (id, tenant_id, title, slug, status) values ($1, $2, 'Lamp', 'lamp', 'published')`, [productId, t.tenantId]);
  await pg.query(`insert into variants (id, tenant_id, product_id, sku, title, price) values ($1, $2, $3, 'LAMP', 'Default', 100000)`, [variantId, t.tenantId, productId]);
  await pg.query(`insert into inventory_levels (tenant_id, variant_id, location_id, on_hand, reserved) values ($1, $2, $3, 100, 0)`, [t.tenantId, variantId, loc!.id]);
  await pg.query(`insert into tenant_feature_overrides (tenant_id, key, enabled) values ($1, 'settings.gst_v2', true) on conflict (tenant_id, key) do update set enabled = true`, [t.tenantId]);
  await updateTaxSettings(rt, ctx, { sellerState: "Karnataka", pricesIncludeTax: false, taxCollection: true, gstin: GSTIN });
}, 240_000);

afterAll(async () => {
  await pg?.end();
  await rtPlatform?.close();
  await rt?.close();
  await env?.stop();
});

describe("GST status", () => {
  let before = "";
  let exempt = "";

  it("changes nothing until the store answers", async () => {
    expect((await getTaxSettings(rt, ctx)).gstStatus).toBeNull();
    expect(await isStoreGstExempt(rt, ctx.tenantId, null)).toBe(false);
    const cart = await cartWithItem();
    const placed = await place(cart.token, "Maharashtra");
    before = placed.orderId;
    expect(await order(before)).toMatchObject({ gstStatus: null });
    expect((await order(before)).taxTotal).toBeGreaterThan(0);
  });

  it("needs a GSTIN for registered and composition sellers, and a state for the exempt ones", async () => {
    await expect(updateTaxSettings(rt, ctx, { gstStatus: "composition", gstin: null })).rejects.toThrow(/GSTIN/);
    await expect(updateTaxSettings(rt, ctx, { gstStatus: "unregistered", sellerState: null })).rejects.toThrow(/state/);
  });

  it("charges no GST and delivers only within the state when not registered", async () => {
    await updateTaxSettings(rt, ctx, { gstStatus: "unregistered" });
    const cart = await cartWithItem();
    expect(await isStoreGstExempt(rt, ctx.tenantId, cart.marketId)).toBe(true);
    expect(await getCheckoutTax(rt, ctx.tenantId, cart)).toEqual({ kind: "none", onlyState: "Karnataka" });
    await expect(place(cart.token, "Maharashtra")).rejects.toThrow(/delivers only within Karnataka/);
    const placed = await place(cart.token, "Karnataka");
    exempt = placed.orderId;
    expect(await order(exempt)).toMatchObject({ gstStatus: "unregistered", taxTotal: 0, grandTotal: 100000 + placed.shippingTotal });
  });

  it("applies the same rules to orders staff create", async () => {
    await expect(draft("Maharashtra")).rejects.toThrow(/delivers only within Karnataka/);
    expect(await draft("Karnataka")).toMatchObject({ taxTotal: 0, grandTotal: 100000 });
  });

  it("issues a composition bill without GST", async () => {
    await updateTaxSettings(rt, ctx, { gstStatus: "composition" });
    const created = await draft("Karnataka");
    const invoice = await generateInvoice(rt, ctx, { orderId: created.orderId });
    expect(invoice.totals).toMatchObject({ gstStatus: "composition", totalTax: 0, cgst: 0, sgst: 0, igst: 0, grandTotal: 100000, taxLines: [] });
  });

  it("keeps each order's own treatment when the status changes later", async () => {
    await updateTaxSettings(rt, ctx, { gstStatus: "registered" });
    const old = await generateInvoice(rt, ctx, { orderId: exempt });
    expect(old.totals).toMatchObject({ gstStatus: "unregistered", totalTax: 0 });
    const [row] = (await pg.query(`select seller_gstin from invoices where id = $1`, [old.invoiceId])).rows as { seller_gstin: string | null }[];
    expect(row!.seller_gstin).toBeNull();
    // The order placed before any answer still invoices the GST it was charged, even after becoming unregistered.
    await updateTaxSettings(rt, ctx, { gstStatus: "unregistered" });
    const first = await generateInvoice(rt, ctx, { orderId: before });
    expect(first.totals.totalTax).toBe((await order(before)).taxTotal);
    expect(first.totals.gstStatus).toBeUndefined();
  });
});
