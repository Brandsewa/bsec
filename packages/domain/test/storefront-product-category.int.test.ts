import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createRuntime, getStorefrontProduct, provisionTenant, type Runtime, type TenantContext } from "../src/index.ts";
import { createActiveProduct } from "./helpers/factories.ts";

// The product page's breadcrumb needs the product's main category (docs/SEO-PLATFORM-GAPS-PLAN.md G6).
let env: TestDb;
let rt: Runtime;
let rtWeb: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;

const mk = (s: { tenantId: string; ownerId: string }): TenantContext => ({
  tenantId: s.tenantId,
  storeStatus: "live",
  actor: { type: "staff", userId: s.ownerId },
  roles: ["store_owner"],
  permissions: ["products.read", "products.write", "content.write", "settings.write"],
  requestId: "req-test",
});

beforeAll(async () => {
  process.env.TENANT_SECRETS_KEY = "test-secret-key-32-chars-long-abc!!";
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  ctxA = mk(await provisionTenant(rt, { storeName: "pc-a", slug: "pc-a", owner: { email: "owner@pc-a.test", name: "A" }, planCode: "starter", source: "platform_admin" }));
  ctxB = mk(await provisionTenant(rt, { storeName: "pc-b", slug: "pc-b", owner: { email: "owner@pc-b.test", name: "B" }, planCode: "starter", source: "platform_admin" }));
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("storefront product category", () => {
  it("returns the product's primary category with its name and slug", async () => {
    const p = await createActiveProduct(rtWeb, ctxA, { title: "Category Crumb Tea", sku: "PC-1" });
    const detail = await getStorefrontProduct(rtWeb, ctxA, p.product.slug);
    expect(detail?.category).toEqual({ name: "Test Catalog", slug: expect.any(String) });
  });

  it("never returns another store's category", async () => {
    const a = await createActiveProduct(rtWeb, ctxA, { title: "Only In A", sku: "PC-2" });
    await createActiveProduct(rtWeb, ctxB, { title: "Only In B", sku: "PC-3" });
    expect(await getStorefrontProduct(rtWeb, ctxB, a.product.slug)).toBeNull();
  });
});
