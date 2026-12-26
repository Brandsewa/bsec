/**
 * Lookbook app against a real database (ADR-079): nothing shows until the app is on, a lookbook only ever uses its own
 * store's products and pictures, and shoppers only see listed products.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  createLookbook,
  createProduct,
  createRuntime,
  getLookbook,
  installApp,
  listLookbooks,
  provisionTenant,
  removeLookbook,
  resolveBlockData,
  setAppStatus,
  updateLookbook,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let web: Runtime;
let ctx: TenantContext;
let other: TenantContext;
let listed: string;
let draft: string;
let foreign: string;
let picture: string;
let foreignPicture: string;

const id = () => crypto.randomUUID();
const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;

async function newStore(slug: string): Promise<TenantContext> {
  const t = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `o@${slug}.test`, name: "A" }, planCode: "starter", source: "platform_admin" });
  return {
    tenantId: t.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: t.ownerId },
    roles: ["store_owner"],
    permissions: ["products.read", "products.write", "content.write", "apps.manage"],
    requestId: "r",
  };
}

const addPicture = async (tenant: TenantContext) => {
  const [row] = await withTenant(web._db.db, tenant.tenantId, (tx) =>
    tx.insert(schema.media).values({ tenantId: tenant.tenantId, storageKey: `${tenant.tenantId}/products/${id()}.png`, mime: "image/png", bytes: 10 }).returning({ id: schema.media.id }),
  );
  return row!.id;
};

const blocks = (handle: string, rail: string) => [
  { id: "b1", type: "RunwayLookbook" as const, version: 1, props: { lookbookHandle: handle } },
  { id: "b2", type: "RailSlider" as const, version: 1, props: { lookbookHandle: rail } },
];

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  ctx = await newStore("look-a");
  other = await newStore("look-b");
  const category = await primaryCategory(web, ctx);
  listed = (await createProduct(web, ctx, { title: "Green hoodie", status: "active", primaryCategoryId: category, variants: [{ sku: "H-1", title: "Default", price: 150000 }] })).id;
  draft = (await createProduct(web, ctx, { title: "Unfinished", status: "draft", variants: [{ sku: "H-2", title: "Default", price: 100 }] })).id;
  foreign = (await createProduct(web, other, { title: "Theirs", status: "draft", variants: [{ sku: "X-1", title: "Default", price: 100 }] })).id;
  picture = await addPicture(ctx);
  foreignPicture = await addPicture(other);
  await rt._db.db.update(schema.platformApps).set({ allowedTenantIds: [ctx.tenantId, other.tenantId] }).where(eq(schema.platformApps.key, "lookbook"));
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("Lookbook app", () => {
  let looksId: string;
  let looksHandle: string;
  let railId: string;
  let railHandle: string;

  it("does nothing until the app is installed", async () => {
    expect(await listLookbooks(web, ctx)).toEqual({ active: false, lookbooks: [] });
    expect(await errorOf(createLookbook(web, ctx, { name: "Summer", kind: "looks" }))).toMatch(/not switched on/);
    await installApp(web, ctx, "lookbook");
    const looks = await createLookbook(web, ctx, { name: "Summer", kind: "looks" });
    const again = await createLookbook(web, ctx, { name: "Summer", kind: "rail" });
    expect([looks.handle, again.handle]).toEqual(["summer", "summer-2"]);
    [looksId, looksHandle, railId, railHandle] = [looks.id, looks.handle, again.id, again.handle];
  });

  it("only accepts this store's products and pictures", async () => {
    const look = { id: id(), title: "Weekend", imageMediaId: picture, products: [{ productId: foreign }] };
    expect(await errorOf(updateLookbook(web, ctx, { id: looksId, name: "Summer", looks: [look] }))).toMatch(/no longer exists/);
    const withForeignPicture = { ...look, imageMediaId: foreignPicture, products: [] };
    expect(await errorOf(updateLookbook(web, ctx, { id: looksId, name: "Summer", looks: [withForeignPicture] }))).toMatch(/media library/);
    const saved = await updateLookbook(web, ctx, { id: looksId, name: "Summer", looks: [{ ...look, products: [{ productId: listed, x: 40, y: 55 }, { productId: draft }] }] });
    expect(saved.products.map((p) => [p.title, p.listed]).sort()).toEqual([["Green hoodie", true], ["Unfinished", false]]);
    const usages = await rt._db.db.select().from(schema.mediaUsages).where(and(eq(schema.mediaUsages.tenantId, ctx.tenantId), eq(schema.mediaUsages.ownerType, "lookbook")));
    expect(usages.map((u) => u.mediaId)).toEqual([picture]);
    await updateLookbook(web, ctx, { id: railId, name: "Rail", rail: [{ id: id(), productId: listed, frontMediaId: picture }] });
  });

  it("gives blocks the listed products only, at the store's price", async () => {
    const data = await resolveBlockData(web, ctx, blocks(looksHandle, railHandle));
    const look = data["b1"];
    expect(look?.kind).toBe("lookbook");
    if (look?.kind !== "lookbook") return;
    expect(look.looks[0]!.products.map((p) => [p.product.title, p.product.priceMin, p.x])).toEqual([["Green hoodie", 150000, 40]]);
    const rail = data["b2"];
    expect(rail?.kind === "rail" && rail.items.map((i) => i.product.title)).toEqual(["Green hoodie"]);
    // A block pointing at the other kind, or at nothing, shows nothing rather than the wrong thing.
    const swapped = await resolveBlockData(web, ctx, blocks(railHandle, "missing"));
    expect(swapped["b1"]).toEqual({ kind: "lookbook", looks: [] });
    expect(swapped["b2"]).toEqual({ kind: "rail", items: [] });
  });

  it("keeps stores apart and draws nothing while switched off", async () => {
    await installApp(web, other, "lookbook");
    expect((await listLookbooks(web, other)).lookbooks).toEqual([]);
    expect(await errorOf(getLookbook(web, other, looksId))).toMatch(/Not Found/);
    expect(await errorOf(removeLookbook(web, other, looksId))).toMatch(/Not Found/);
    expect((await resolveBlockData(web, other, blocks(looksHandle, railHandle)))["b1"]).toEqual({ kind: "lookbook", looks: [] });
    await setAppStatus(web, ctx, "lookbook", "disabled");
    expect(await resolveBlockData(web, ctx, blocks(looksHandle, railHandle))).toEqual({});
  });

  it("forgets its pictures when removed", async () => {
    await setAppStatus(web, ctx, "lookbook", "installed");
    await removeLookbook(web, ctx, looksId);
    await removeLookbook(web, ctx, railId);
    expect(await rt._db.db.select().from(schema.mediaUsages).where(and(eq(schema.mediaUsages.tenantId, ctx.tenantId), eq(schema.mediaUsages.ownerType, "lookbook")))).toHaveLength(0);
  });
});
