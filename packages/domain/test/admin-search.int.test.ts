/** Merchant Dashboard search on real Postgres: store isolation, permissions, escaping, exclusions and the rate limit. */
import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { ADMIN_SEARCH_PRIMARY, ADMIN_SEARCH_SECONDARY, type AdminSearchType } from "@bs/contracts";
import { STORE_PERMISSIONS } from "@bs/auth";
import { createRuntime, listProducts, provisionTenant, searchAdminRecords, RateLimitExceededError, type Runtime, type TenantContext } from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let a: TenantContext;
let b: TenantContext;

const ALL: AdminSearchType[] = [...ADMIN_SEARCH_PRIMARY, ...ADMIN_SEARCH_SECONDARY];

async function store(platform: Runtime, name: string): Promise<TenantContext> {
  const rand = Math.random().toString(36).slice(2, 8);
  const t = await provisionTenant(platform, {
    storeName: name,
    slug: `search-${rand}`,
    owner: { email: `owner-${rand}@search.test`, name: `Owner ${name}` },
    planCode: "starter",
    source: "platform_admin",
  });
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: "req-search" };
}

/** The same records in each store, so a leak across stores would be visible. */
async function seed(ctx: TenantContext, marker: string) {
  const address = { fullName: "Meera Nair", line1: "1 Road", city: "Kochi", state: "KL", pincode: "682001" };
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const tenantId = ctx.tenantId;
    const order = (number: string, extra: Record<string, unknown> = {}) => ({
      tenantId,
      number,
      email: "meera@example.test",
      phone: "+91 98765-43210",
      currency: "INR",
      baseCurrency: "INR",
      subtotal: 1000,
      grandTotal: 1000,
      shippingAddress: address,
      billingAddress: address,
      source: "online",
      idempotencyKey: `${marker}-${number}`,
      ...extra,
    });
    await tx.insert(schema.orders).values([order("#1001"), order("PEND-1001"), order("#1002", { archivedAt: new Date() })] as never);
    await tx.insert(schema.customers).values([
      { tenantId, name: `Meera ${marker}`, email: "meera@example.test", phone: "+919876543210" },
      { tenantId, name: "Meera Deleted", email: "gone@example.test", deletedAt: new Date() },
      { tenantId, name: "Percent 100% Real", email: "percent@example.test" },
      { tenantId, name: "Percent 100X Real", email: "other@example.test" },
    ] as never);
    const [product] = await tx.insert(schema.products).values({ tenantId, title: `Linen Shirt ${marker}`, slug: "linen-shirt", status: "active" } as never).returning({ id: schema.products.id });
    await tx.insert(schema.variants).values({ tenantId, productId: product!.id, title: "Default", sku: "LIN_01", barcode: "8901234567890", price: 500, optionValues: {} } as never);
    await tx.insert(schema.brands).values({ tenantId, name: "Meera Weaves", slug: "meera-weaves" } as never);
  });
}

const find = async (ctx: TenantContext, q: string, types: AdminSearchType[] = ALL) => (await searchAdminRecords(rt, ctx, { q, types, limit: 10 })).groups;
const titles = async (ctx: TenantContext, q: string, type: AdminSearchType) => (await find(ctx, q, [type]))[0]?.items.map((i) => i.title) ?? [];

beforeAll(async () => {
  env = await startTestDb();
  const platform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  a = await store(platform, "Search A");
  b = await store(platform, "Search B");
  await seed(a, "alpha");
  await seed(b, "bravo");
}, 300_000);

describe("searchAdminRecords", () => {
  it("runs every type's query against the real schema", async () => {
    await expect(find(a, "zz-no-such-thing")).resolves.toEqual([]);
  });

  it("returns only the asking store's records", async () => {
    expect(await titles(a, "linen", "product")).toEqual(["Linen Shirt alpha"]);
    expect(await titles(b, "linen", "product")).toEqual(["Linen Shirt bravo"]);
    expect(await titles(a, "meera@example.test", "customer")).toEqual(["Meera alpha"]);
    expect(await find(a, "bravo")).toEqual([]);
  });

  it("finds orders by number, email, phone and name, hiding PEND holds and badging archived ones", async () => {
    for (const q of ["#1001", "1001", "meera@example", "9876543210", "meera nair"]) {
      expect(await titles(a, q, "order")).toContain("#1001");
      expect(await titles(a, q, "order")).not.toContain("PEND-1001");
    }
    const [archived] = await find(a, "1002", ["order"]);
    expect(archived?.items[0]).toMatchObject({ title: "#1002", status: "archived", exact: true, money: { amount: 1000, currency: "INR" } });
  });

  it("finds products by SKU and barcode", async () => {
    expect(await titles(a, "LIN_01", "product")).toEqual(["Linen Shirt alpha"]);
    expect(await titles(a, "8901234567890", "product")).toEqual(["Linen Shirt alpha"]);
  });

  it("excludes deleted records and treats % and _ literally", async () => {
    expect(await titles(a, "Meera", "customer")).toEqual(["Meera alpha"]);
    expect(await titles(a, "100%", "customer")).toEqual(["Percent 100% Real"]);
    expect(await titles(a, "N_01", "product")).toHaveLength(1);
    expect(await titles(a, "L_N", "product")).toEqual([]);
  });

  it("finds store members only through this store's memberships", async () => {
    expect(await titles(a, "Owner Search", "member")).toEqual(["Owner Search A"]);
  });

  it("limits each type and says there is more", async () => {
    const [group] = (await searchAdminRecords(rt, a, { q: "percent", types: ["customer"], limit: 1 })).groups;
    expect(group).toMatchObject({ hasMore: true });
    expect(group?.items).toHaveLength(1);
  });

  it("lists find what the palette finds, so See all results is never empty", async () => {
    expect((await listProducts(rt, a, { search: "LIN_01" })).items.map((p) => p.title)).toEqual(["Linen Shirt alpha"]);
    expect((await listProducts(rt, a, { search: "8901234567890" })).items).toHaveLength(1);
    expect((await listProducts(rt, a, { search: "L_N" })).items).toHaveLength(0);
  });

  it("queries only the types the member may read", async () => {
    const catalogOnly = { ...a, permissions: ["products.read"] };
    const groups = await find(catalogOnly, "meera");
    expect(groups.map((g) => g.type)).toEqual(["brand"]);
    await expect(find(catalogOnly, "meera", ["order", "customer"])).rejects.toThrow(/Forbidden/);
    await expect(find({ ...a, actor: { type: "anonymous" } }, "meera")).rejects.toThrow(/Forbidden/);
  });

  it("limits one member's searches per minute without touching another store", async () => {
    await rt._db.db.execute(sql`UPDATE rate_limit_counters SET count = 240 WHERE key LIKE ${`search:admin:${a.tenantId}:%`}`);
    await expect(find(a, "meera", ["customer"])).rejects.toBeInstanceOf(RateLimitExceededError);
    await expect(find(b, "meera", ["customer"])).resolves.toHaveLength(1);
  });
});
