import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import { ANALYTICS_REPORTS } from "@bs/contracts";
import {
  createRuntime,
  getAnalyticsOverview,
  getAnalyticsReport,
  provisionTenant,
  recordAnalyticsEvent,
  rollupTrafficForTenant,
  runAnalyticsMaintenance,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

const SECRET = "test-secret";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const RANGE = { from: "2026-03-01", to: "2026-03-31" };

let env: TestDb;
let platform: Runtime;
let web: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;

let n = 0;
async function order(
  tenantId: string,
  o: { placedAt: string; subtotal: number; discount?: number; shipping?: number; tax?: number; status?: string; currency?: string; email?: string; source?: string; channel?: "online" | "offline" },
): Promise<string> {
  n += 1;
  const discount = o.discount ?? 0;
  const shipping = o.shipping ?? 0;
  const tax = o.tax ?? 0;
  const [row] = await withTenant(web._db.db, tenantId, (tx) =>
    tx.insert(schema.orders).values({
      tenantId,
      number: `T${n}`,
      email: o.email ?? `buyer${n}@analytics.test`,
      phone: "9999999999",
      currency: o.currency ?? "INR",
      status: o.status ?? "confirmed",
      subtotal: o.subtotal,
      discountTotal: discount,
      shippingTotal: shipping,
      taxTotal: tax,
      grandTotal: o.subtotal - discount + shipping + tax,
      shippingAddress: { state: "West Bengal", city: "Darjeeling" },
      source: o.source ?? "web",
      ...(o.channel ? { channel: o.channel } : {}),
      placedAt: new Date(o.placedAt),
    }).returning({ id: schema.orders.id }),
  );
  return row!.id;
}

async function event(tenantId: string, ip: string, type: string, path: string, at: string, referrer?: string) {
  const res = await recordAnalyticsEvent(web, tenantId, { type, path, ip, userAgent: UA, referrer, ownHost: "shop.test" }, { secret: SECRET, now: new Date(at) });
  expect(res).toBe("recorded");
}

beforeAll(async () => {
  env = await startTestDb();
  platform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  const r = Math.random().toString(36).slice(2, 7);
  const mk = async (name: string): Promise<TenantContext> => {
    const t = await provisionTenant(platform, {
      storeName: `Reports ${name}`,
      slug: `rep-${name}-${r}`,
      owner: { email: `o-${name}-${r}@reports.test`, name },
      planCode: "starter",
      source: "platform_admin",
    });
    return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${name}` };
  };
  ctxA = await mk("a");
  ctxB = await mk("b");

  // Store A, timezone Asia/Kolkata (the default). Amounts in paise.
  await order(ctxA.tenantId, { placedAt: "2026-02-10T06:00:00Z", subtotal: 50_000, email: "repeat@analytics.test" }); // before the range
  await order(ctxA.tenantId, { placedAt: "2026-03-05T06:00:00Z", subtotal: 100_000, discount: 10_000, shipping: 5_000, email: "repeat@analytics.test" });
  await order(ctxA.tenantId, { placedAt: "2026-03-05T08:00:00Z", subtotal: 40_000, email: "new@analytics.test" });
  // 20:00 UTC on 31 March is 1 April in India: must fall outside March.
  await order(ctxA.tenantId, { placedAt: "2026-03-31T20:00:00Z", subtotal: 70_000 });
  // 20:00 UTC on 28 February is 1 March in India: must fall inside March.
  await order(ctxA.tenantId, { placedAt: "2026-02-28T20:00:00Z", subtotal: 30_000, source: "admin", channel: "offline" });
  await order(ctxA.tenantId, { placedAt: "2026-03-10T06:00:00Z", subtotal: 999_000, status: "cancelled" });
  await order(ctxA.tenantId, { placedAt: "2026-03-12T06:00:00Z", subtotal: 20_000, currency: "USD" });
  await order(ctxB.tenantId, { placedAt: "2026-03-05T06:00:00Z", subtotal: 777_000 });

  // Traffic on 5 March (India): visitor 1 lands from Instagram, views a product, adds to cart, reaches checkout; visitor 2 bounces.
  await event(ctxA.tenantId, "198.51.100.1", "pageview", "/", "2026-03-05T05:00:00Z", "https://instagram.com/p/1");
  await event(ctxA.tenantId, "198.51.100.1", "pageview", "/products/tea", "2026-03-05T05:01:00Z");
  await event(ctxA.tenantId, "198.51.100.1", "add_to_cart", "/products/tea", "2026-03-05T05:02:00Z");
  await event(ctxA.tenantId, "198.51.100.1", "pageview", "/checkout", "2026-03-05T05:03:00Z");
  await event(ctxA.tenantId, "198.51.100.2", "pageview", "/collections/all", "2026-03-05T07:00:00Z");
  await event(ctxB.tenantId, "198.51.100.3", "pageview", "/", "2026-03-05T07:00:00Z");
  await rollupTrafficForTenant(web._db.db, ctxA.tenantId, RANGE);
  await rollupTrafficForTenant(web._db.db, ctxB.tenantId, RANGE);
});

describe("analytics overview (real database)", () => {
  it("totals match the orders: store timezone, no cancelled orders, one currency, comparison range", async () => {
    const o = await getAnalyticsOverview(web, ctxA, { ...RANGE, compareFrom: "2026-02-01", compareTo: "2026-02-28" });
    expect(o.currency).toBe("INR");
    expect(o.timezone).toBe("Asia/Kolkata");
    expect(o.currencies).toEqual(["INR", "USD"]);
    // March in India: 100000 + 40000 + 30000 (28 Feb 20:00 UTC). Not the 31 March 20:00 UTC order, the cancelled one or the USD one.
    expect(o.kpis.orders).toEqual({ value: 3, previous: 1 });
    expect(o.breakdown.grossSales.value).toBe(170_000);
    expect(o.breakdown.discounts.value).toBe(10_000);
    expect(o.breakdown.shipping.value).toBe(5_000);
    expect(o.breakdown.netSales.value).toBe(160_000);
    expect(o.kpis.totalSales).toEqual({ value: 165_000, previous: 50_000 });
    expect(o.kpis.averageOrderValue.value).toBe(55_000);
    // Three customers bought in March; one had bought before.
    expect(o.kpis.returningCustomerRate.value).toBeCloseTo(33.3, 1);
    expect(o.kpis.sessions.value).toBe(2);
    // Three web orders in any currency (the admin one is not a storefront conversion) over two measured visits: visits are
    // undercounted by design, so the rate is shown as at most 100%.
    expect(o.kpis.conversionRate.value).toBe(100);
    expect(o.series.reduce((s, p) => s + p.total, 0)).toBe(165_000);
    expect(o.series.find((p) => p.bucket === "2026-03-05")).toMatchObject({ orders: 2, total: 135_000, sessions: 2 });
    expect(o.previousSeries).toHaveLength(o.series.length);
    expect(o.byChannel).toEqual([
      { channel: "Online", total: 135_000, orders: 2 },
      { channel: "POS / Offline", total: 30_000, orders: 1 },
    ]);
    expect(o.byMarket.map((m) => m.currency).sort()).toEqual(["INR", "USD"]);
  });

  it("equals a direct SQL sum over orders for the same range and timezone", async () => {
    const o = await getAnalyticsOverview(web, ctxA, RANGE);
    const res = await withTenant(web._db.db, ctxA.tenantId, (tx) =>
      tx.execute<{ total: string }>(sql`
        SELECT COALESCE(sum(grand_total), 0) AS total FROM orders
        WHERE status <> 'cancelled' AND currency = 'INR'
          AND (placed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN '2026-03-01' AND '2026-03-31'`),
    );
    expect(o.kpis.totalSales.value).toBe(Number(res.rows[0]!.total));
  });

  it("another store sees only its own numbers", async () => {
    const o = await getAnalyticsOverview(web, ctxB, RANGE);
    expect(o.kpis.orders.value).toBe(1);
    expect(o.kpis.totalSales.value).toBe(777_000);
    expect(o.kpis.sessions.value).toBe(1);
  });

  it("refuses staff without analytics.read, and bad ranges", async () => {
    const noPerm = { ...ctxA, permissions: ["orders.read"] } as TenantContext;
    await expect(getAnalyticsOverview(web, noPerm, RANGE)).rejects.toThrow(/Forbidden/);
    await expect(getAnalyticsReport(web, noPerm, { ...RANGE, id: "sales_over_time" })).rejects.toThrow(/Forbidden/);
    await expect(getAnalyticsOverview(web, ctxA, { from: "2026-03-31", to: "2026-03-01" })).rejects.toThrow(/Bad Request/);
    await expect(getAnalyticsOverview(web, ctxA, { from: "2020-01-01", to: "2026-03-01" })).rejects.toThrow(/Bad Request/);
  });
});

describe("analytics reports (real database)", () => {
  it("every report in the catalogue runs and returns rows that match its columns", async () => {
    for (const meta of ANALYTICS_REPORTS) {
      const r = await getAnalyticsReport(web, ctxA, { ...RANGE, id: meta.id });
      expect(r.id).toBe(meta.id);
      expect(r.columns.length).toBeGreaterThan(0);
      for (const row of r.rows) expect(Object.keys(row).sort()).toEqual(r.columns.map((c) => c.key).sort());
      if (r.chart) expect(r.columns.map((c) => c.key)).toEqual(expect.arrayContaining([r.chart.x, ...r.chart.series]));
    }
  });

  it("traffic: referrer, landing page and the funnel come from the rollup", async () => {
    const ref = await getAnalyticsReport(web, ctxA, { ...RANGE, id: "sessions_by_referrer" });
    expect(ref.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "instagram.com", type: "Social", sessions: 1, carts: 1, checkouts: 1 }),
        expect.objectContaining({ key: "(direct)", type: "Direct", sessions: 1 }),
      ]),
    );
    const landing = await getAnalyticsReport(web, ctxA, { ...RANGE, id: "sessions_by_landing" });
    expect(landing.rows.map((r) => r.key).sort()).toEqual(["/", "/collections/all"]);
    const funnel = await getAnalyticsReport(web, ctxA, { ...RANGE, id: "conversion_funnel" });
    expect(funnel.rows.map((r) => r.sessions)).toEqual([2, 1, 1, 1, 3]);
    const bounce = await getAnalyticsReport(web, ctxA, { ...RANGE, id: "bounce_rate_over_time" });
    expect(bounce.rows.find((r) => r.bucket === "2026-03-05")).toMatchObject({ sessions: 2, bounces: 1, rate: 50 });
  });

  it("new vs returning sales and location", async () => {
    const nvr = await getAnalyticsReport(web, ctxA, { ...RANGE, id: "sales_new_vs_returning" });
    expect(nvr.rows).toEqual([
      { customer_type: "New", orders: 2, total: 70_000 },
      { customer_type: "Returning", orders: 1, total: 95_000 },
    ]);
    const loc = await getAnalyticsReport(web, ctxA, { ...RANGE, id: "orders_by_location" });
    expect(loc.rows[0]).toMatchObject({ state: "West Bengal", city: "Darjeeling", orders: 3 });
  });

  it("the rollup is idempotent, and maintenance prunes old raw events while rollups stay", async () => {
    const again = await rollupTrafficForTenant(web._db.db, ctxA.tenantId, RANGE);
    expect(again.rows).toBeGreaterThan(0);
    expect((await getAnalyticsOverview(web, ctxA, RANGE)).kpis.sessions.value).toBe(2);
    await withTenant(web._db.db, ctxA.tenantId, (tx) =>
      tx.execute(sql`UPDATE analytics_events SET occurred_at = now() - interval '200 days' WHERE tenant_id = ${ctxA.tenantId}`),
    );
    const res = await runAnalyticsMaintenance(web._db.db);
    expect(res.failed).toBe(0);
    expect(res.prunedEvents).toBeGreaterThanOrEqual(5);
    const left = await withTenant(web._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.analyticsEvents));
    expect(left).toHaveLength(0);
    expect((await getAnalyticsOverview(web, ctxA, RANGE)).kpis.sessions.value).toBe(2);
  });
});

describe("profit and the sales channel filter (real database)", () => {
  const MAY = { from: "2026-05-01", to: "2026-05-31" };
  beforeAll(async () => {
    const online = await order(ctxA.tenantId, { placedAt: "2026-05-05T06:00:00Z", subtotal: 100_000 });
    const offline = await order(ctxA.tenantId, { placedAt: "2026-05-06T06:00:00Z", subtotal: 50_000, source: "admin", channel: "offline" });
    await withTenant(web._db.db, ctxA.tenantId, async (tx) => {
      await tx.insert(schema.orderItems).values([
        // Cost prices are taken as entered (tax-inclusive): 2 x 30000.
        { tenantId: ctxA.tenantId, orderId: online, productTitle: "Tea", quantity: 2, unitPrice: 50_000, total: 100_000, costPrice: 30_000 },
        // No cost price: counted as zero and reported.
        { tenantId: ctxA.tenantId, orderId: offline, productTitle: "Honey", quantity: 1, unitPrice: 50_000, total: 50_000 },
      ]);
      const base = { tenantId: ctxA.tenantId, currency: "INR", description: "test", createdBy: ctxA.actor.type === "staff" ? ctxA.actor.userId : "" };
      await tx.insert(schema.expenses).values([
        { ...base, date: "2026-05-05", category: "packaging", amount: 5_000, orderId: online },
        { ...base, date: "2026-05-10", category: "rent", amount: 20_000 },
        // Stock bought is not an expense of the period: the goods are costed when sold.
        { ...base, date: "2026-05-11", category: "inventory_purchase", amount: 99_000 },
        // Outside the range.
        { ...base, date: "2026-06-01", category: "rent", amount: 20_000 },
      ]);
    });
  });

  it("gross profit is net sales less product cost; net profit also takes off order costs and store expenses", async () => {
    const o = await getAnalyticsOverview(web, ctxA, MAY);
    expect(o.breakdown.netSales.value).toBe(150_000);
    expect(o.profit).toMatchObject({ productCost: 60_000, orderCosts: 5_000, storeExpenses: 20_000, missingCostLines: 1 });
    expect(o.profit.grossProfit.value).toBe(90_000);
    expect(o.profit.netProfit?.value).toBe(65_000);

    const r = await getAnalyticsReport(web, ctxA, { ...MAY, id: "sales_over_time" });
    const card = (key: string) => r.summary?.find((x) => x.key === key)?.value;
    expect(card("gross_profit")).toBe(90_000);
    expect(card("net_profit")).toBe(65_000);
    expect(card("orders")).toBe(2);
    expect(card("product_cost")).toBe(60_000);
    expect(r.note).toMatch(/1 order line has no cost price/);
  });

  it("the channel filter splits sales and profit; store expenses are left out of a single channel", async () => {
    const on = await getAnalyticsOverview(web, ctxA, { ...MAY, channel: "online" });
    expect(on.kpis.orders.value).toBe(1);
    expect(on.breakdown.netSales.value).toBe(100_000);
    expect(on.profit.grossProfit.value).toBe(40_000);
    expect(on.profit.storeExpenses).toBeNull();
    expect(on.profit.netProfit?.value).toBe(35_000);

    const off = await getAnalyticsOverview(web, ctxA, { ...MAY, channel: "offline" });
    expect(off.kpis.orders.value).toBe(1);
    expect(off.breakdown.netSales.value).toBe(50_000);
    expect(off.byChannel).toEqual([{ channel: "POS / Offline", total: 50_000, orders: 1 }]);

    const rep = await getAnalyticsReport(web, ctxA, { ...MAY, id: "sales_by_channel" });
    expect(rep.rows).toEqual([
      { channel: "Online", orders: 1, total: 100_000 },
      { channel: "POS / Offline", orders: 1, total: 50_000 },
    ]);
  });

  it("staff without finance access see gross profit but not net profit", async () => {
    const analyst = { ...ctxA, permissions: ["analytics.read"] } as TenantContext;
    const o = await getAnalyticsOverview(web, analyst, MAY);
    expect(o.profit.grossProfit.value).toBe(90_000);
    expect(o.profit.netProfit).toBeNull();
    expect(o.profit.storeExpenses).toBeNull();
    const r = await getAnalyticsReport(web, analyst, { ...MAY, id: "sales_over_time" });
    expect(r.summary?.some((x) => x.key === "net_profit")).toBe(false);
  });
});

describe("profit is tax-inclusive and uses the shipping adjustment (real database)", () => {
  const JULY = { from: "2026-07-01", to: "2026-07-31" };
  beforeAll(async () => {
    // Total 118 000 = 100 000 goods + 10 000 shipping + 8 000 tax. The courier cost 8 000, so the merchant subtracts 2 000.
    const id = await order(ctxA.tenantId, { placedAt: "2026-07-05T06:00:00Z", subtotal: 100_000, shipping: 10_000, tax: 8_000 });
    await withTenant(web._db.db, ctxA.tenantId, async (tx) => {
      await tx.insert(schema.orderItems).values({ tenantId: ctxA.tenantId, orderId: id, productTitle: "Tea", quantity: 1, unitPrice: 100_000, total: 100_000, taxableValuePaise: 100_000, taxPaise: 8_000, costPrice: 30_000 });
      await tx.insert(schema.orderAdjustments).values([
        { tenantId: ctxA.tenantId, orderId: id, type: "shipping", amount: -2_000, remarks: "Courier cheaper" },
        // A claim is an order cost, not shipping.
        { tenantId: ctxA.tenantId, orderId: id, type: "damage_claims", amount: 1_500, remarks: "Broken jar" },
      ]);
    });
  });

  it("gross profit is total sales less product cost and the adjusted shipping cost", async () => {
    const o = await getAnalyticsOverview(web, ctxA, JULY);
    expect(o.breakdown.totalSales.value).toBe(118_000);
    expect(o.profit.shippingCost).toBe(8_000);
    expect(o.profit.productCost).toBe(30_000);
    expect(o.profit.grossProfit.value).toBe(118_000 - 30_000 - 8_000);
    const r = await getAnalyticsReport(web, ctxA, { ...JULY, id: "sales_over_time" });
    expect(r.summary?.find((x) => x.key === "shipping_cost")?.value).toBe(8_000);
    // Damage and claims come off net profit, not gross.
    expect(o.profit.orderCosts).toBe(1_500);
    expect(o.profit.netProfit?.value).toBe(118_000 - 30_000 - 8_000 - 1_500);
  });

  it("profit by product counts the line with its tax", async () => {
    const r = await getAnalyticsReport(web, ctxA, { ...JULY, id: "profit_by_product" });
    expect(r.rows).toEqual([{ product: "Tea", units: 1, sales: 108_000, cost: 30_000, profit: 78_000, margin: 72.2 }]);
  });
});
