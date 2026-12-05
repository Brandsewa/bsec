/**
 * Integration (ADR-056): provincial rates that add to or replace the country rate, rates for one tax class, per-line tax on
 * invoices and credit notes, registration numbers and the address test. Real Postgres.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client as PgClient } from "pg";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import { CANADA_RATES, SUGGESTED_AS_OF } from "@bs/contracts/tax-suggestions";
import {
  createAdminDraftOrder,
  createRuntime,
  createTaxClass,
  generateInvoice,
  getTaxPlaces,
  listTaxClasses,
  provisionTenant,
  setMarketTaxRules,
  setTaxRegistrations,
  testTaxPlace,
  updateMarket,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rtPlatform: Runtime;
let rt: Runtime;
let pg: PgClient;
let ctx: TenantContext;
let other: TenantContext;
let marketId = "";
let shirt = "";
let book = "";
let bookClass = "";

async function makeStore(slug: string): Promise<TenantContext> {
  const t = await provisionTenant(rtPlatform, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Owner" }, planCode: "growth", source: "platform_admin", country: "CA", currency: "CAD" });
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}` };
}

async function makeVariant(slug: string, classId: string | null): Promise<string> {
  const productId = crypto.randomUUID();
  const variantId = crypto.randomUUID();
  const [loc] = (await pg.query(`select id from locations where tenant_id = $1 limit 1`, [ctx.tenantId])).rows as { id: string }[];
  await pg.query(`insert into products (id, tenant_id, title, slug, status, tax_class_id) values ($1, $2, $3, $4, 'published', $5)`, [productId, ctx.tenantId, slug, slug, classId]);
  await pg.query(`insert into variants (id, tenant_id, product_id, sku, title, price) values ($1, $2, $3, $4, 'Default', 10000)`, [variantId, ctx.tenantId, productId, slug]);
  await pg.query(`insert into inventory_levels (tenant_id, variant_id, location_id, on_hand, reserved) values ($1, $2, $3, 100, 0)`, [ctx.tenantId, variantId, loc!.id]);
  return variantId;
}

const draft = (province: string, variants: string[]) =>
  createAdminDraftOrder(rt, ctx, {
    email: "ca@example.com",
    shippingAddress: { fullName: "Sam", addressLine1: "1 Main St", city: "Town", state: province, pincode: "V5K 0A1", country: "CA" },
    items: variants.map((variantId) => ({ variantId, quantity: 1 })),
    shippingOverride: { amount: 0, reason: "test" },
  });

beforeAll(async () => {
  env = await startTestDb();
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 8 });
  const PG = (await import("pg")).default;
  pg = new PG.Client({ connectionString: env.superUrl });
  await pg.connect();
  await seedPlatformStaff(rtPlatform._db.db, { email: "rates-admin@platform.test", role: "platform_admin" });
  ctx = await makeStore("rates-ca");
  other = await makeStore("rates-other");
  bookClass = (await createTaxClass(rt, ctx, { name: "Books", rateBps: 0 })).id;
  shirt = await makeVariant("shirt", null);
  book = await makeVariant("book", bookClass);
  const [base] = (await pg.query(`select id from markets where tenant_id = $1 and is_base`, [ctx.tenantId])).rows as { id: string }[];
  marketId = base!.id;
  await updateMarket(rt, ctx, marketId, { taxCollect: true });
  await setMarketTaxRules(
    rt,
    ctx,
    marketId,
    [
      ...CANADA_RATES.map((r) => ({ country: "CA", ...r })),
      // Books are exempt from the provincial tax in British Columbia.
      { country: "CA", region: "BC", taxName: "PST", rateBps: 0, taxClassId: bookClass, mode: "add" as const },
    ],
    SUGGESTED_AS_OF,
  );
}, 240_000);

afterAll(async () => {
  await pg?.end();
  await rtPlatform?.close();
  await rt?.close();
  await env?.stop();
});

describe("provincial and class rates", () => {
  it("adds PST to GST, replaces GST with HST, and follows the product's class", async () => {
    expect((await draft("BC", [shirt])).taxTotal).toBe(500 + 700);
    expect((await draft("ON", [shirt])).taxTotal).toBe(1300);
    expect((await draft("AB", [shirt])).taxTotal).toBe(500);
    expect((await draft("BC", [shirt, book])).taxTotal).toBe(500 + 700 + 500);
  });

  it("invoices each line at its own rate and prints the destination's registration number", async () => {
    await setTaxRegistrations(rt, ctx, { country: "CA", rows: [{ region: "BC", number: "PST-1234" }, { region: "ON", number: "ON-9999" }] });
    const order = await draft("BC", [shirt, book]);
    const invoice = await generateInvoice(rt, ctx, { orderId: order.orderId });
    expect(invoice.totals).toMatchObject({ totalTax: 1700, cgst: 0, sgst: 0, igst: 0 });
    expect(invoice.totals.taxLines).toEqual(expect.arrayContaining([expect.objectContaining({ name: "GST", amount: 1000 }), expect.objectContaining({ name: "PST", amount: 700 })]));
    expect(invoice.totals.registrations).toEqual(["Tax registration (BC): PST-1234"]);
    const credit = await generateInvoice(rt, ctx, { orderId: order.orderId, type: "credit_note" });
    expect(credit.totals.totalTax).toBe(-1700);
    const items = await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select().from(schema.orderItems).where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, order.orderId))));
    expect(items.map((i) => (i.taxLines as { amount: number }[]).reduce((sum, l) => sum + l.amount, 0)).sort()).toEqual([1200, 500].sort());
  });

  it("answers the address test with the same rates", async () => {
    const standard = (await listTaxClasses(rt, ctx)).find((c) => c.isDefault)!;
    const shirtResult = await testTaxPlace(rt, ctx, { country: "ca", region: "BC", taxClassId: standard.id, amount: 10_000 });
    expect(shirtResult).toMatchObject({ source: "market", live: true, tax: 1200, included: false });
    expect(await testTaxPlace(rt, ctx, { country: "FR", region: "", taxClassId: standard.id, amount: 10_000 })).toMatchObject({ marketName: "", tax: 0 });
    expect((await testTaxPlace(rt, ctx, { country: "CA", region: "BC", taxClassId: bookClass, amount: 10_000 })).tax).toBe(500);
  });
});

describe("guards", () => {
  it("rejects an unknown province, another store's class and a bad registration", async () => {
    await expect(setMarketTaxRules(rt, ctx, marketId, [{ country: "CA", region: "ZZ", taxName: "PST", rateBps: 700 }])).rejects.toThrow(/not a state or province/);
    const foreign = (await listTaxClasses(rt, other))[0]!;
    await expect(setMarketTaxRules(rt, ctx, marketId, [{ country: "CA", region: "BC", taxName: "PST", rateBps: 700, taxClassId: foreign.id }])).rejects.toThrow(/tax class of this store/);
    await expect(setTaxRegistrations(rt, ctx, { country: "CA", rows: [{ region: "ZZ", number: "1" }] })).rejects.toThrow(/not a state or province/);
  });

  it("keeps registrations per store, records changes and the accepted suggestions", async () => {
    expect((await getTaxPlaces(rt, other)).registrations).toEqual([]);
    expect((await getTaxPlaces(rt, ctx)).registrations).toHaveLength(2);
    const audit = (await pg.query(`select action, diff from audit_logs where tenant_id = $1 and action in ('taxes.registrations_update', 'markets.tax_rules_update')`, [ctx.tenantId])).rows as { action: string; diff: unknown }[];
    expect(audit.map((a) => a.action)).toContain("taxes.registrations_update");
    expect(JSON.stringify(audit)).toContain(SUGGESTED_AS_OF);
    await expect(getTaxPlaces(rt, { ...ctx, permissions: [] })).rejects.toThrow();
    await expect(setTaxRegistrations(rt, { ...ctx, permissions: ["settings.read"] }, { country: "CA", rows: [] })).rejects.toThrow();
  });
});
