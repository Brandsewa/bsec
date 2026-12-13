import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { encryptSecret } from "@bs/payments";
import type { Transporter } from "nodemailer";
import { setPlatformEmailTransportFactory } from "../src/system/platform-mailer.ts";
import {
  addToWishlist,
  createAdminDiscount,
  createSegment,
  previewSegmentRules,
  validateDiscount,
  createProduct,
  createRuntime,
  createWishlistShare,
  getCustomerWishlistCounts,
  getCustomerWishlistView,
  getPopularWishlistProducts,
  getSharedWishlist,
  getWishlist,
  getWishlistSettings,
  getWishlistView,
  mergeWishlist,
  provisionTenant,
  removeFromWishlist,
  revokeWishlistShare,
  sweepWishlistAlerts,
  updateWishlistSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let web: Runtime;

interface Store {
  ctx: TenantContext;
  customerId: string;
  products: Array<{ productId: string; variantId: string }>;
}
let a: Store;
let b: Store;

const pricing = (s: Store) => ({ tenantId: s.ctx.tenantId, currency: "INR" });

async function makeStore(slug: string): Promise<Store> {
  const t = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "A" }, planCode: "starter", source: "platform_admin" });
  const ctx: TenantContext = {
    tenantId: t.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: t.ownerId },
    roles: ["store_owner"],
    permissions: ["products.read", "products.write", "customers.read", "settings.read", "settings.write"],
    requestId: "req-test",
  };
  const category = await primaryCategory(web, ctx);
  const products: Store["products"] = [];
  for (const [i, price] of [10000, 20000, 30000].entries()) {
    await createProduct(web, ctx, { title: `Item ${i}`, status: "active", primaryCategoryId: category, variants: [{ sku: `${slug}-${i}`, title: "Default Title", price }] });
  }
  const customerId = await withTenant(web._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx.select({ id: schema.variants.id, productId: schema.variants.productId, sku: schema.variants.sku }).from(schema.variants).where(eq(schema.variants.tenantId, ctx.tenantId)).orderBy(schema.variants.sku);
    products.push(...rows.map((r) => ({ productId: r.productId, variantId: r.id })));
    const [c] = await tx.insert(schema.customers).values({ tenantId: ctx.tenantId, email: `shopper@${slug}.test`, name: "Shopper" }).returning({ id: schema.customers.id });
    return c!.id;
  });
  return { ctx, customerId, products };
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  a = await makeStore("wish-a");
  b = await makeStore("wish-b");
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

const db = () => web._db.db;
const events = (s: Store) =>
  withTenant(db(), s.ctx.tenantId, (tx) => tx.select().from(schema.wishlistEvents).where(eq(schema.wishlistEvents.tenantId, s.ctx.tenantId)).orderBy(schema.wishlistEvents.id));

describe("shopper wishlist", () => {
  it("saves once, records the price and the history, and removes", async () => {
    const p = a.products[0]!;
    await addToWishlist(db(), pricing(a), a.customerId, { productId: p.productId });
    await addToWishlist(db(), pricing(a), a.customerId, { productId: p.productId, variantId: p.variantId });
    const list = await getWishlist(db(), a.ctx.tenantId, a.customerId);
    expect(list).toHaveLength(1);
    expect(list[0]!.variantId).toBe(p.variantId);
    const [row] = await withTenant(db(), a.ctx.tenantId, (tx) => tx.select().from(schema.wishlistItems).where(eq(schema.wishlistItems.customerId, a.customerId)));
    expect(row!.priceAtSave).toBe(10000);
    expect(await removeFromWishlist(db(), a.ctx.tenantId, a.customerId, p.productId)).toBe(true);
    expect(await removeFromWishlist(db(), a.ctx.tenantId, a.customerId, p.productId)).toBe(false);
    expect((await events(a)).map((e) => e.action)).toEqual(["saved", "removed"]);
  });

  it("never reaches another store's products or lists", async () => {
    await expect(addToWishlist(db(), pricing(a), a.customerId, { productId: b.products[0]!.productId })).rejects.toThrow(/not available/);
    await mergeWishlist(db(), pricing(b), b.customerId, [{ productId: b.products[0]!.productId }]);
    expect(await getWishlist(db(), a.ctx.tenantId, b.customerId)).toEqual([]);
    const view = await getWishlistView(db(), pricing(a), [{ productId: b.products[0]!.productId }]);
    expect(view[0]!.product).toBeNull();
    const token = await createWishlistShare(db(), b.ctx.tenantId, b.customerId);
    expect(await getSharedWishlist(db(), a.ctx.tenantId, token)).toBeNull();
    expect(await getSharedWishlist(db(), b.ctx.tenantId, token)).toHaveLength(1);
    await revokeWishlistShare(db(), b.ctx.tenantId, b.customerId);
    expect(await getSharedWishlist(db(), b.ctx.tenantId, token)).toBeNull();
  });

  it("merges a guest list as a union, ignoring unknown products and another product's variant", async () => {
    const [p0, p1] = a.products as [Store["products"][number], Store["products"][number]];
    await addToWishlist(db(), pricing(a), a.customerId, { productId: p0.productId });
    const added = await mergeWishlist(db(), pricing(a), a.customerId, [
      { productId: p0.productId },
      { productId: p1.productId, variantId: p0.variantId },
      { productId: "0199a0c2-0000-7000-8000-00000000ffff" },
    ]);
    expect(added).toBe(1);
    const list = await getWishlist(db(), a.ctx.tenantId, a.customerId);
    expect(list.map((i) => i.productId).sort()).toEqual([p0.productId, p1.productId].sort());
    expect(list.find((i) => i.productId === p1.productId)!.variantId).toBeNull();
  });

  it("keeps the saved product when its variant is deleted, and hides it when unpublished", async () => {
    const p = a.products[2]!;
    await addToWishlist(db(), pricing(a), a.customerId, { productId: p.productId, variantId: p.variantId });
    await withTenant(db(), a.ctx.tenantId, async (tx) => {
      await tx.delete(schema.inventoryMovements).where(eq(schema.inventoryMovements.variantId, p.variantId));
      await tx.delete(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, p.variantId));
      await tx.delete(schema.variants).where(and(eq(schema.variants.tenantId, a.ctx.tenantId), eq(schema.variants.id, p.variantId)));
    });
    const kept = (await getWishlist(db(), a.ctx.tenantId, a.customerId)).find((i) => i.productId === p.productId);
    expect(kept).toMatchObject({ variantId: null });
    await withTenant(db(), a.ctx.tenantId, (tx) => tx.update(schema.products).set({ status: "draft" }).where(eq(schema.products.id, p.productId)));
    const view = await getWishlistView(db(), pricing(a), [{ productId: p.productId }]);
    expect(view[0]!.product).toBeNull();
  });
});

describe("merchant insights", () => {
  it("defaults to off and saves settings with an audit row", async () => {
    expect((await getWishlistSettings(db(), a.ctx.tenantId)).enabled).toBe(false);
    await updateWishlistSettings(web, a.ctx, { enabled: true, label: "favourites", backInStockAlerts: true, priceDropAlerts: true, sharing: true });
    expect(await getWishlistSettings(db(), a.ctx.tenantId)).toMatchObject({ enabled: true, label: "favourites" });
    const logs = await withTenant(db(), a.ctx.tenantId, (tx) => tx.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "wishlist_settings.update")));
    expect(logs).toHaveLength(1);
    await expect(updateWishlistSettings(web, { ...a.ctx, permissions: [], roles: [] }, await getWishlistSettings(db(), a.ctx.tenantId))).rejects.toThrow();
  });

  it("shows popularity, counts and one customer's list, only to staff who may read customers", async () => {
    const popular = await getPopularWishlistProducts(web, a.ctx, { page: 1, limit: 10 });
    expect(popular.total).toBeGreaterThanOrEqual(2);
    expect(popular.items.every((i) => i.savers >= 1 && i.buyers === 0)).toBe(true);
    const counts = await getCustomerWishlistCounts(web, a.ctx, [a.customerId, b.customerId]);
    expect(counts[a.customerId]).toBeGreaterThanOrEqual(2);
    expect(counts[b.customerId]).toBeUndefined();
    const view = await getCustomerWishlistView(web, a.ctx, { id: a.customerId });
    expect(view.count).toBe(view.items.length);
    expect(view.history.length).toBeGreaterThan(0);
    expect(view.interests.categories.length).toBeGreaterThan(0);
    await expect(getCustomerWishlistView(web, { ...a.ctx, permissions: [], roles: [] }, { id: a.customerId })).rejects.toThrow();
  });
});

describe("alerts", () => {
  it("marks sold-out items and writes only to subscribed customers", async () => {
    const p = a.products[0]!;
    await withTenant(db(), a.ctx.tenantId, async (tx) => {
      await tx.update(schema.variants).set({ trackInventory: true, allowBackorder: false }).where(eq(schema.variants.id, p.variantId));
      await tx.execute(sql`UPDATE inventory_levels SET on_hand = 0, reserved = 0 WHERE variant_id = ${p.variantId}`);
    });
    expect((await sweepWishlistAlerts(db(), a.ctx.tenantId)).emailsSent).toBe(0);
    const row = () =>
      withTenant(db(), a.ctx.tenantId, (tx) => tx.select().from(schema.wishlistItems).where(and(eq(schema.wishlistItems.customerId, a.customerId), eq(schema.wishlistItems.productId, p.productId)))).then((r) => r[0]!);
    expect((await row()).awaitingRestock).toBe(true);
    await withTenant(db(), a.ctx.tenantId, (tx) => tx.execute(sql`UPDATE inventory_levels SET on_hand = 5 WHERE variant_id = ${p.variantId}`));
    // Not subscribed: nothing is sent and the alert stays pending.
    expect((await sweepWishlistAlerts(db(), a.ctx.tenantId)).emailsSent).toBe(0);
    expect((await row()).awaitingRestock).toBe(true);
    expect((await row()).alertedAt).toBeNull();
  });
});

describe("segments, offers and price drops", () => {
  let other: string;

  const preview = (field: string, op: string, value: unknown) =>
    previewSegmentRules(web, a.ctx, { rules: { match: "all", conditions: [{ field, op, value }] } }).then((r) => r.count);

  beforeAll(async () => {
    await addToWishlist(db(), pricing(a), a.customerId, { productId: a.products[1]!.productId });
    other = await withTenant(db(), a.ctx.tenantId, async (tx) => {
      const [c] = await tx.insert(schema.customers).values({ tenantId: a.ctx.tenantId, email: "other@wish-a.test", name: "Other" }).returning({ id: schema.customers.id });
      return c!.id;
    });
  });

  it("finds customers by what they saved", async () => {
    const product = a.products[1]!.productId;
    expect(await preview("wishlisted_product", "has", product)).toBe(1);
    expect(await preview("wishlisted_product", "has_not", product)).toBe(1);
    expect(await preview("wishlist_count", "gte", 1)).toBe(1);
    expect(await preview("wishlisted_at", "within_days", 7)).toBe(1);
  });

  it("gives a segment's code only to its members", async () => {
    const staff: TenantContext = { ...a.ctx, permissions: [...a.ctx.permissions, "customers.write", "discounts.write"] };
    const segment = await createSegment(web, staff, {
      name: "Saved item 1",
      kind: "automatic",
      rules: { match: "all", conditions: [{ field: "wishlisted_product", op: "has", value: a.products[1]!.productId }] },
    });
    await createAdminDiscount(web, staff, { code: "SAVED10", title: "Saved 10%", type: "percent", value: 10, customerEligibility: { type: "segment", segmentId: segment.id } });
    const check = (customerId: string) => validateDiscount(web, a.ctx, { code: "SAVED10", cartSubtotal: 50000, cartTotalQty: 1, customerId });
    expect((await check(a.customerId)).valid).toBe(true);
    expect((await check(other)).valid).toBe(false);
  });

  it("emails a subscribed customer about a price drop once", async () => {
    const p = a.products[1]!;
    await withTenant(db(), a.ctx.tenantId, async (tx) => {
      await tx.update(schema.customers).set({ acceptsMarketing: true, marketingState: "subscribed" }).where(eq(schema.customers.id, a.customerId));
      await tx.update(schema.variants).set({ price: sql`15000`, trackInventory: false }).where(eq(schema.variants.id, p.variantId));
    });
    // No mail service yet: the failure is recorded once and retried the next day, not every hour.
    await rt._db.db.delete(schema.platformEmailSettings);
    expect((await sweepWishlistAlerts(db(), a.ctx.tenantId)).emailsSent).toBe(0);
    expect((await sweepWishlistAlerts(db(), a.ctx.tenantId, new Date(Date.now() + 3_600_000))).emailsSent).toBe(0);
    const attempts = await withTenant(db(), a.ctx.tenantId, (tx) => tx.select().from(schema.emailLog).where(eq(schema.emailLog.template, "wishlist_alert")));
    expect(attempts).toHaveLength(1);

    const enc = encryptSecret("test-password");
    await rt._db.db.insert(schema.platformEmailSettings).values({
      id: "default", provider: "zoho_zeptomail", host: "smtp.example.test", port: 587, secureMode: "starttls", username: "emailapikey",
      passwordCiphertext: enc.ciphertext, passwordIv: enc.iv, keyVersion: enc.keyVersion, fromEmail: "no-reply@example.test", fromName: "Test", enabled: true,
    }).onConflictDoUpdate({ target: schema.platformEmailSettings.id, set: { enabled: true, passwordCiphertext: enc.ciphertext, passwordIv: enc.iv } });
    setPlatformEmailTransportFactory(() => ({ sendMail: async () => ({ messageId: "m" }) }) as unknown as Transporter);
    const first = await sweepWishlistAlerts(db(), a.ctx.tenantId, new Date(Date.now() + 2 * 86_400_000));
    expect(first.emailsSent).toBe(1);
    expect((await sweepWishlistAlerts(db(), a.ctx.tenantId, new Date(Date.now() + 4 * 86_400_000))).emailsSent).toBe(0);
    setPlatformEmailTransportFactory(null);
  });
});
