/**
 * Integration (docs/TAX-PLAN.md phases 0 and 1): the tax shown, charged and invoiced agree, a US store never gets GST,
 * and tax classes can be edited, moved to default and deleted. Real Postgres.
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
  createTaxClass,
  deleteTaxClass,
  generateInvoice,
  getCheckoutTax,
  getOrCreateCart,
  listTaxClasses,
  placeOrder,
  provisionTenant,
  setMarketTaxRules,
  updateMarket,
  updateTaxClass,
  updateTaxSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { estimateCheckoutTax } from "../src/orders/pricing.ts";

let env: TestDb;
let rtPlatform: Runtime;
let rtWeb: Runtime;
let pg: PgClient;
interface Store {
  ctx: TenantContext;
  variantId: string;
  productId: string;
}
let india: Store;
let usa: Store;

async function makeStore(adminId: string, slug: string, country: "IN" | "US"): Promise<Store> {
  const t = await provisionTenant(rtPlatform, {
    storeName: slug,
    slug,
    owner: { email: `owner@${slug}.test`, name: "Owner" },
    planCode: "growth",
    source: "platform_admin",
    ...(country === "US" ? { country: "US", currency: "USD" } : {}),
  });
  const ctx: TenantContext = { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}-${adminId}` };
  const productId = crypto.randomUUID();
  const variantId = crypto.randomUUID();
  const [loc] = (await pg.query(`select id from locations where tenant_id = $1 limit 1`, [t.tenantId])).rows as { id: string }[];
  await pg.query(`insert into products (id, tenant_id, title, slug, status) values ($1, $2, 'Lamp', 'lamp', 'published')`, [productId, t.tenantId]);
  await pg.query(`insert into variants (id, tenant_id, product_id, sku, title, price) values ($1, $2, $3, 'LAMP', 'Default', 100000)`, [variantId, t.tenantId, productId]);
  await pg.query(`insert into inventory_levels (tenant_id, variant_id, location_id, on_hand, reserved) values ($1, $2, $3, 100, 0)`, [t.tenantId, variantId, loc!.id]);
  return { ctx, variantId, productId };
}

async function orderInIndia() {
  const cart = await getOrCreateCart(rtWeb, india.ctx);
  await addToCart(rtWeb, india.ctx, { token: cart.token, variantId: india.variantId, quantity: 1 });
  const full = await getOrCreateCart(rtWeb, india.ctx, cart.token);
  const preview = await getCheckoutTax(rtWeb, india.ctx.tenantId, full);
  const placed = await placeOrder(rtWeb, india.ctx, {
    cartToken: cart.token,
    email: "in@example.com",
    phone: "9876543210",
    fullName: "Asha",
    addressLine1: "5 Park Road",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "560001",
    paymentMethod: "cod",
  });
  const invoice = await generateInvoice(rtWeb, india.ctx, { orderId: placed.orderId });
  return { preview, placed, invoice };
}

const setPrices = (pricesIncludeTax: boolean, taxCollection = true) =>
  updateTaxSettings(rtWeb, india.ctx, { sellerState: "Karnataka", pricesIncludeTax, taxCollection, shippingTax: "highest_line_rate" });

beforeAll(async () => {
  env = await startTestDb();
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 8 });
  const PG = (await import("pg")).default;
  pg = new PG.Client({ connectionString: env.superUrl });
  await pg.connect();
  const adminId = (await seedPlatformStaff(rtPlatform._db.db, { email: "tax-admin@platform.test", role: "platform_admin" })).userId;
  india = await makeStore(adminId, "tax-india", "IN");
  usa = await makeStore(adminId, "tax-usa", "US");
  for (const s of [india, usa]) {
    await pg.query(`insert into tenant_feature_overrides (tenant_id, key, enabled) values ($1, 'settings.gst_v2', true) on conflict (tenant_id, key) do update set enabled = true`, [s.ctx.tenantId]);
  }
}, 240_000);

afterAll(async () => {
  await pg?.end();
  await rtPlatform?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("India GST", () => {
  it("adds GST on top of tax-exclusive prices, and the preview, order and invoice agree", async () => {
    await setPrices(false);
    const { preview, placed, invoice } = await orderInIndia();
    const shown = estimateCheckoutTax(preview, { shipping: placed.shippingTotal, country: "IN", region: "Karnataka" });
    expect(shown.added).toBeGreaterThanOrEqual(18000);
    expect(placed.grandTotal).toBe(100000 + placed.shippingTotal + shown.added);
    expect(invoice.totals.totalTax).toBe(shown.added);
    expect(invoice.totals.grandTotal).toBe(placed.grandTotal);
  });

  it("charges no tax on the invoice when the store does not collect GST", async () => {
    await setPrices(true, false);
    const { preview, invoice, placed } = await orderInIndia();
    expect(preview).toEqual({ kind: "none" });
    expect(invoice.totals.totalTax).toBe(0);
    expect(invoice.totals.grandTotal).toBe(placed.grandTotal);
  });

  it("keeps exempt (0%) goods at 0% on the invoice", async () => {
    await setPrices(true);
    const exempt = await createTaxClass(rtWeb, india.ctx, { name: "Exempt", rateBps: 0 });
    await pg.query(`update products set tax_class_id = $2 where id = $1`, [india.productId, exempt.id]);
    const { invoice } = await orderInIndia();
    expect(invoice.totals.totalTax).toBe(0);
    expect(invoice.lineItems[0]).toMatchObject({ taxRateBps: 0, totalTax: 0 });
    await pg.query(`update products set tax_class_id = null where id = $1`, [india.productId]);
  });

  it("invoices with the price setting the order was placed under", async () => {
    await setPrices(false);
    const cart = await getOrCreateCart(rtWeb, india.ctx);
    await addToCart(rtWeb, india.ctx, { token: cart.token, variantId: india.variantId, quantity: 1 });
    const placed = await placeOrder(rtWeb, india.ctx, { cartToken: cart.token, email: "x@example.com", phone: "9876543211", fullName: "Ravi", addressLine1: "1 Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", paymentMethod: "cod" });
    await setPrices(true);
    const invoice = await generateInvoice(rtWeb, india.ctx, { orderId: placed.orderId });
    expect(invoice.totals.grandTotal).toBe(placed.grandTotal);
  });
});

describe("cash-on-delivery fee", () => {
  const setCodFee = (feePaise: number) =>
    pg.query(`update store_settings set checkout = jsonb_set(coalesce(checkout, '{}'::jsonb), '{cod}', jsonb_build_object('enabled', true, 'feePaise', $2::int)) where tenant_id = $1`, [india.ctx.tenantId, feePaise]);

  beforeAll(async () => {
    expect((await setCodFee(5000)).rowCount).toBe(1);
  });
  afterAll(async () => {
    await setCodFee(0);
  });

  it("is taxed at checkout, so the preview, order and invoice agree", async () => {
    await setPrices(false);
    const { preview, placed, invoice } = await orderInIndia();
    const shown = estimateCheckoutTax(preview, { shipping: placed.shippingTotal, codFee: 5000, country: "IN", region: "Karnataka" });
    expect(shown.added).toBe(Math.round((100000 + placed.shippingTotal + 5000) * 0.18));
    expect(placed.grandTotal).toBe(100000 + placed.shippingTotal + 5000 + shown.added);
    expect(invoice.totals).toMatchObject({ totalTax: shown.added, grandTotal: placed.grandTotal });
  });

  it("is split out of the fee on an older order that did not add tax on it", async () => {
    await setPrices(false);
    const cart = await getOrCreateCart(rtWeb, india.ctx);
    await addToCart(rtWeb, india.ctx, { token: cart.token, variantId: india.variantId, quantity: 1 });
    const placed = await placeOrder(rtWeb, india.ctx, { cartToken: cart.token, email: "old@example.com", phone: "9876543212", fullName: "Old", addressLine1: "1 Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", paymentMethod: "cod" });
    // As the order would have been stored before the fee was taxed.
    await pg.query(`update orders set tax_total = tax_total - 900, grand_total = grand_total - 900 where id = $1`, [placed.orderId]);
    const invoice = await generateInvoice(rtWeb, india.ctx, { orderId: placed.orderId });
    expect(invoice.totals.grandTotal).toBe(placed.grandTotal - 900);
    // The fee is still taxed: 5000 inclusive of 18% holds 763 of tax.
    expect(invoice.totals.totalTax).toBe(Math.round((100000 + placed.shippingTotal) * 0.18) + 763);
  });

  it("is taxed on admin-created orders", async () => {
    await setPrices(false);
    const order = await createAdminDraftOrder(rtWeb, india.ctx, {
      email: "admin@example.com",
      shippingAddress: { fullName: "Asha", addressLine1: "5 Park Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "IN" },
      items: [{ variantId: india.variantId, quantity: 1 }],
      shippingOverride: { amount: 0, reason: "test" },
      paymentOutcome: "cod",
    });
    expect(order).toMatchObject({ taxTotal: 18900, grandTotal: 123900 });
    const invoice = await generateInvoice(rtWeb, india.ctx, { orderId: order.orderId });
    expect(invoice.totals).toMatchObject({ totalTax: 18900, grandTotal: 123900 });
  });
});

describe("a US store", () => {
  const draft = () =>
    createAdminDraftOrder(rtWeb, usa.ctx, {
      email: "us@example.com",
      shippingAddress: { fullName: "Sam", addressLine1: "1 Market St", city: "SF", state: "CA", pincode: "94103", country: "US" },
      items: [{ variantId: usa.variantId, quantity: 1 }],
      shippingOverride: { amount: 0, reason: "test" },
    });

  it("starts with a 0% default class, not GST 18%", async () => {
    expect(await listTaxClasses(rtWeb, usa.ctx)).toMatchObject([{ name: "Standard", rateBps: 0, isDefault: true }]);
  });

  it("charges nothing and invoices no GST until it sets rates", async () => {
    const order = await draft();
    expect(order.taxTotal).toBe(0);
    const invoice = await generateInvoice(rtWeb, usa.ctx, { orderId: order.orderId });
    expect(invoice.totals).toMatchObject({ totalTax: 0, cgst: 0, igst: 0, grandTotal: order.grandTotal, taxLines: [] });
    expect(invoice.totals.isInterState).toBe(false);
  });

  it("charges and invoices its own rates on admin-created orders, in its own currency", async () => {
    const [base] = (await pg.query(`select id from markets where tenant_id = $1 and is_base`, [usa.ctx.tenantId])).rows as { id: string }[];
    await updateMarket(rtWeb, usa.ctx, base!.id, { taxCollect: true });
    await setMarketTaxRules(rtWeb, usa.ctx, base!.id, [{ country: "US", region: "CA", taxName: "Sales tax", rateBps: 725 }]);
    const order = await draft();
    expect(order).toMatchObject({ taxTotal: 7250, grandTotal: 107250 });
    const [row] = await withTenant(rtWeb._db.db, usa.ctx.tenantId, (tx) => tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, usa.ctx.tenantId), eq(schema.orders.id, order.orderId))));
    expect(row).toMatchObject({ currency: "USD", taxBreakdown: [{ name: "Sales tax", rateBps: 725, amount: 7250 }] });
    const invoice = await generateInvoice(rtWeb, usa.ctx, { orderId: order.orderId });
    expect(invoice.totals).toMatchObject({ totalTax: 7250, grandTotal: 107250, cgst: 0, sgst: 0, igst: 0 });
  });
});

describe("tax classes", () => {
  it("accepts any rate, moves the default, and moves products when a class is deleted", async () => {
    const luxury = await createTaxClass(rtWeb, india.ctx, { name: "Luxury", rateBps: 4000 });
    const odd = await createTaxClass(rtWeb, india.ctx, { name: "Odd", rateBps: 998 });
    expect((await updateTaxClass(rtWeb, india.ctx, { id: odd.id, name: "Odd renamed", rateBps: 725 })).rateBps).toBe(725);

    const first = (await listTaxClasses(rtWeb, india.ctx)).find((c) => c.isDefault)!;
    await expect(updateTaxClass(rtWeb, india.ctx, { id: first.id, isDefault: false })).rejects.toThrow(/default/);
    await expect(deleteTaxClass(rtWeb, india.ctx, first.id)).rejects.toThrow(/default/);

    await updateTaxClass(rtWeb, india.ctx, { id: luxury.id, isDefault: true });
    await pg.query(`update products set tax_class_id = $2 where id = $1`, [india.productId, first.id]);
    await expect(deleteTaxClass(rtWeb, india.ctx, first.id)).rejects.toThrow(/in use/);
    await expect(deleteTaxClass(rtWeb, india.ctx, first.id, first.id)).rejects.toThrow(/another tax class/);
    // A class of another store is not a valid replacement.
    const foreign = (await listTaxClasses(rtWeb, usa.ctx))[0]!;
    await expect(deleteTaxClass(rtWeb, india.ctx, first.id, foreign.id)).rejects.toThrow(/another tax class/);
    await deleteTaxClass(rtWeb, india.ctx, first.id, odd.id);
    const [product] = (await pg.query(`select tax_class_id from products where id = $1`, [india.productId])).rows as { tax_class_id: string }[];
    expect(product!.tax_class_id).toBe(odd.id);
    expect((await listTaxClasses(rtWeb, india.ctx)).map((c) => c.id)).not.toContain(first.id);
  });
});
