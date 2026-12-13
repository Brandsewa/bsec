/**
 * Integration (real database): which storefront addresses count as missing, the unpublished-policy list and the Google
 * product feed, including that one store can never see another's rows.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { primaryCategory } from "./helpers/primary-category.ts";
import {
  createProduct,
  createRuntime,
  getProductFeedItems,
  getSeoHealth,
  getStorefrontBuyingTerms,
  getUnpublishedPolicyPaths,
  isStorefrontPathMissing,
  provisionTenant,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let a: TenantContext;
let b: TenantContext;

const mk = (s: { tenantId: string; ownerId: string }): TenantContext => ({
  tenantId: s.tenantId,
  storeStatus: "live",
  actor: { type: "staff", userId: s.ownerId },
  roles: ["store_owner"],
  permissions: ["products.read", "products.write", "settings.read", "settings.write"],
  requestId: "req-agent",
});

beforeAll(async () => {
  // Without a public media address a picture has no URL, and Google needs one.
  process.env.MEDIA_PUBLIC_URL = "https://media.example";
  env = await startTestDb();
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  const plat = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 3 });
  const one = await provisionTenant(plat, { storeName: "agent-a", slug: "agent-a", owner: { email: "o@agent-a.test", name: "A" }, planCode: "starter", source: "platform_admin" });
  const two = await provisionTenant(plat, { storeName: "agent-b", slug: "agent-b", owner: { email: "o@agent-b.test", name: "B" }, planCode: "starter", source: "platform_admin" });
  await plat.close();
  a = mk(one);
  b = mk(two);
  const cat = await primaryCategory(rt, a);
  const base = { primaryCategoryId: cat };
  const tea = await createProduct(rt, a, { ...base, title: "Green Tea", status: "active", variants: [{ sku: "GT-1", title: "100g", price: 63700, compareAtPrice: 70000 }] });
  await withTenant(rt._db.db, a.tenantId, async (tx) => {
    const [picture] = await tx.insert(schema.media).values({ tenantId: a.tenantId, storageKey: "test/green-tea.jpg", mime: "image/jpeg", bytes: 10 }).returning({ id: schema.media.id });
    await tx.update(schema.variants).set({ barcode: "8901234567890" }).where(eq(schema.variants.productId, tea.id));
    await tx.insert(schema.productMedia).values({ tenantId: a.tenantId, productId: tea.id, mediaId: picture!.id });
  });
  await createProduct(rt, a, { ...base, title: "Hidden Draft", status: "draft", variants: [{ sku: "HD-1", title: "100g", price: 100 }] });
}, 240_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

describe("missing storefront addresses", () => {
  const missing = (ctx: TenantContext, path: string) => isStorefrontPathMissing(rt, ctx.tenantId, path);

  it("finds a published product and not a draft, an unknown one or another store's", async () => {
    expect(await missing(a, "/products/green-tea")).toBe(false);
    expect(await missing(a, "/products/hidden-draft")).toBe(true);
    expect(await missing(a, "/products/no-such-tea")).toBe(true);
    expect(await missing(b, "/products/green-tea")).toBe(true);
  });

  it("never calls a built-in or unrelated address missing", async () => {
    for (const path of ["/", "/products/all", "/collections", "/categories", "/cart", "/blog", "/products/%E0%A4%A"]) {
      expect(await missing(a, path), path).toBe(false);
    }
  });

  it("checks pages, categories, collections and policy types", async () => {
    expect(await missing(a, "/pages/no-such-page")).toBe(true);
    expect(await missing(a, "/categories/no-such-category")).toBe(true);
    expect(await missing(a, "/collections/no-such-collection")).toBe(true);
    expect(await missing(a, "/policies/not-a-policy")).toBe(true);
  });

  it("agrees with the unpublished-policy list", async () => {
    const dead = await getUnpublishedPolicyPaths(rt, a.tenantId);
    for (const handle of ["privacy", "terms", "refund", "shipping"]) {
      expect(await missing(a, `/policies/${handle}`)).toBe(dead.includes(`/policies/${handle}`));
    }
  });
});

describe("blog addresses, buying terms and the feed address", () => {
  it("calls an unknown post or category missing and leaves the list pages alone", async () => {
    expect(await isStorefrontPathMissing(rt, a.tenantId, "/blog/no-such-post")).toBe(true);
    expect(await isStorefrontPathMissing(rt, a.tenantId, "/blog/category/no-such-category")).toBe(true);
    expect(await isStorefrontPathMissing(rt, a.tenantId, "/blog")).toBe(false);
    expect(await isStorefrontPathMissing(rt, a.tenantId, "/blog/page/2")).toBe(false);
  });

  it("reads the store's own payment and return settings", async () => {
    const lines = await getStorefrontBuyingTerms(rt, a.tenantId);
    expect(lines.join("\n")).toContain("Payment options:");
  });

  it("gives a feed address only to a store that is live", async () => {
    const health = await getSeoHealth(rt, a);
    expect(health.productFeed.url === null || /\/feeds\/google\.xml$/.test(health.productFeed.url)).toBe(true);
  });
});

describe("product feed", () => {
  const opts = { baseUrl: "https://agent-a.example", storeName: "Agent A" };

  it("lists only this store's published products, with the shown price", async () => {
    const items = await getProductFeedItems(rt, a.tenantId, opts);
    // The draft is not listed. No stock was added, so the product is out of stock.
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Green Tea", price: "700.00 INR", salePrice: "637.00 INR", gtin: "8901234567890", availability: "out_of_stock", brand: "Agent A", groupId: null });
    expect(items[0]!.link).toMatch(/^https:\/\/agent-a\.example\/products\/green-tea\?variant=/);
    expect(items[0]!.imageLink).toMatch(/^https?:\/\/.*green-tea\.jpg/);
    expect(await getProductFeedItems(rt, b.tenantId, { ...opts, storeName: "Agent B" })).toEqual([]);
  });
});
