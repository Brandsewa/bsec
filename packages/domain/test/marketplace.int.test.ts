import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  createProduct,
  createRuntime,
  decideRequest,
  getB2bBuyer,
  getSellerProfile,
  getSelling,
  joinSeller,
  leaveSeller,
  listMySellers,
  listPriceLists,
  provisionTenant,
  publishListing,
  reviewMarketplaceSeller,
  saveB2bSettings,
  saveCompany,
  saveSellerProfile,
  savePriceList,
  savePriceListItems,
  searchMarketplace,
  syncStoreListings,
  getB2bSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime; // platform
let web: Runtime; // app_rw
let admin: string;
let seq = 0;
const GSTIN_A = "27AAPFU0939F1ZV";
const GSTIN_B = "29AAGCB7383J1Z4";

const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? "";
const causeOf = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: Error & { cause?: Error }) => x);
  return `${e?.message ?? ""} ${e?.cause?.message ?? ""}`;
};

interface Store {
  id: string;
  ctx: TenantContext;
  email: string;
}

async function makeStore(opts: { gstin?: string; state?: string; app?: boolean } = {}): Promise<Store> {
  const slug = `mkt-${Date.now()}-${++seq}`;
  const email = `owner@${slug}.test`;
  const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "growth", owner: { email, name: "Owner" }, source: "platform_admin" });
  const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
  const db = rt._db.db;
  if (opts.app !== false) await db.insert(schema.tenantApps).values({ tenantId: r.tenantId, appKey: "marketplace" });
  await db.update(schema.storeSettings).set({ sellsFood: false, address: { state: opts.state ?? "Maharashtra" } }).where(eq(schema.storeSettings.tenantId, r.tenantId));
  if (opts.gstin) {
    await db.insert(schema.complianceDocuments).values({ tenantId: r.tenantId, kind: "gst", number: opts.gstin, legalName: `${slug} Traders`, state: opts.state ?? "Maharashtra", certificateKey: `compliance/${r.tenantId}/gst/x.pdf`, status: "verified" });
  }
  return { id: r.tenantId, ctx, email };
}

/** A seller with two products (one hidden on the published list) and a second, private price list. */
async function makeSeller(joinPolicy: "open" | "request" = "open") {
  const s = await makeStore({ gstin: GSTIN_A });
  const current = await getB2bSettings(web, s.ctx);
  await saveB2bSettings(web, s.ctx, { ...current, enabled: true, defaultTermId: "net-30" });
  const category = await primaryCategory(web, s.ctx);
  for (const [i, price] of [100_000, 50_000].entries()) {
    await createProduct(web, s.ctx, { title: `Tea ${i} ${s.id.slice(-6)}`, status: "active", primaryCategoryId: category, variants: [{ sku: `${s.id.slice(-8)}-${i}`, title: "Default Title", price, trackInventory: false }] });
  }
  const variants = await withTenant(web._db.db, s.id, (tx) =>
    tx.select({ id: schema.variants.id, price: schema.variants.price }).from(schema.variants).where(eq(schema.variants.tenantId, s.id)),
  );
  const hidden = variants.find((v) => Number(v.price) === 50_000)!;
  await listPriceLists(web, s.ctx);
  const list = await savePriceList(web, s.ctx, { name: "Marketplace wholesale", basePriceListId: null, adjustmentBps: -2000 });
  await savePriceList(web, s.ctx, { name: "Private deals", basePriceListId: null, adjustmentBps: -5000 });
  await savePriceListItems(web, s.ctx, { id: list.id, items: [{ variantId: hidden.id, hidden: true, fixedPrice: null, minQty: null, step: null, breaks: [] }] });
  await saveSellerProfile(web, s.ctx, { displayName: `Hill Tea ${seq}`, about: "Tea", city: "Pune", state: "Maharashtra" });
  const listing = await publishListing(web, s.ctx, { priceListId: list.id, mode: "wholesale", joinPolicy, categoryCode: "beverages", terms: { returns: "", cancellation: "", notes: "" } });
  return { ...s, listId: list.id, listingId: listing.id, productCount: listing.products };
}

const approve = (tenantId: string) => reviewMarketplaceSeller(rt, admin, { tenantId, decision: "approved" });
const found = async (buyer: Store, sellerId: string) => (await searchMarketplace(web, buyer.ctx, { mode: "wholesale" })).items.filter((i) => i.sellerId === sellerId);
const join = (buyer: Store, seller: { id: string; listingId: string }) => joinSeller(web, buyer.ctx, { sellerId: seller.id, listingId: seller.listingId, contact: { email: buyer.email, name: "Owner" } });
const companiesOf = (sellerId: string) => withTenant(web._db.db, sellerId, (tx) => tx.select().from(schema.b2bCompanies).where(eq(schema.b2bCompanies.tenantId, sellerId)));

beforeAll(async () => {
  // Its own database: the reused test container may hold another branch's schema.
  env = await startTestDb({ ownDatabase: true });
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  await rt._db.db.delete(schema.platformEmailSettings);
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  admin = (await seedPlatformStaff(rt._db.db, { email: `mkt-admin-${Date.now()}@platform.test`, role: "platform_admin" })).userId;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("publishing and finding", () => {
  it("shows nothing until Super Admin approves, then only the published list without hidden products", async () => {
    const seller = await makeSeller();
    const buyer = await makeStore({ gstin: GSTIN_B, state: "Karnataka" });
    expect(seller.productCount).toBe(1);
    expect(await found(buyer, seller.id)).toEqual([]);

    await approve(seller.id);
    const results = await found(buyer, seller.id);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ fromPrice: 80_000, mode: "wholesale" });
    // The private list's price (half off) never appears anywhere.
    const profile = await getSellerProfile(web, buyer.ctx, { id: seller.id });
    expect(profile.listings.map((l) => l.products.map((p) => p.fromPrice))).toEqual([[80_000]]);
  });

  it("refuses to publish without verified documents, and Dropship", async () => {
    const s = await makeStore();
    const selling = await getSelling(web, s.ctx);
    expect(selling.missing.join(" ")).toMatch(/GSTIN/);
    const seller = await makeSeller();
    expect(await errorOf(publishListing(web, seller.ctx, { priceListId: seller.listId, mode: "dropship" as "wholesale", joinPolicy: "open", categoryCode: "other", terms: { returns: "", cancellation: "", notes: "" } }))).toMatch(/Dropship/);
  });

  it("pauses listings when the seller stops qualifying", async () => {
    const seller = await makeSeller();
    await approve(seller.id);
    await rt._db.db.update(schema.complianceDocuments).set({ status: "rejected" }).where(eq(schema.complianceDocuments.tenantId, seller.id));
    expect(await syncStoreListings(web._db.db, seller.id)).toEqual({ rebuilt: 0, unpublished: 1 });
    expect(await found(await makeStore({ gstin: GSTIN_B }), seller.id)).toEqual([]);
  });
});

describe("joining", () => {
  it("creates the company on full advance, and the reseller gets that list's prices", async () => {
    const seller = await makeSeller();
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B, state: "Karnataka" });
    expect(await join(buyer, seller)).toEqual({ status: "active" });
    expect(await join(buyer, seller)).toEqual({ status: "active" }); // a retry changes nothing

    const companies = await companiesOf(seller.id);
    expect(companies).toHaveLength(1);
    // The store's default term is Net 30; a marketplace joiner never gets it.
    expect(companies[0]).toMatchObject({ gstin: GSTIN_B, priceListId: seller.listId, termId: "full-advance", status: "active" });

    const [customer] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, seller.id), eq(schema.customers.email, buyer.email))));
    await withTenant(web._db.db, seller.id, (tx) => tx.update(schema.customers).set({ emailVerified: true }).where(eq(schema.customers.id, customer!.id)));
    expect((await getB2bBuyer(web, seller.id, customer!.id))?.company.priceListId).toBe(seller.listId);
    expect((await listMySellers(web, buyer.ctx)).map((r) => r.status)).toEqual(["active"]);

    await leaveSeller(web, buyer.ctx, { sellerId: seller.id });
    expect((await companiesOf(seller.id))[0]!.status).toBe("inactive");
    expect(await join(buyer, seller)).toEqual({ status: "active" });
    expect((await companiesOf(seller.id)).map((c) => c.status)).toEqual(["active"]);
  });

  it("hides prices on an on-request list until the seller approves", async () => {
    const seller = await makeSeller("request");
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B });
    const other = await makeStore({ gstin: GSTIN_B });
    expect((await found(buyer, seller.id))[0]!.fromPrice).toBeNull();
    expect(await join(buyer, seller)).toEqual({ status: "requested" });
    expect(await companiesOf(seller.id)).toHaveLength(0);
    expect((await found(buyer, seller.id))[0]!.fromPrice).toBeNull();

    const [request] = (await getSelling(web, seller.ctx)).requests;
    await decideRequest(web, seller.ctx, { id: request!.id, decision: "approve" });
    expect((await found(buyer, seller.id))[0]!.fromPrice).toBe(80_000);
    expect((await found(other, seller.id))[0]!.fromPrice).toBeNull();
    expect(await companiesOf(seller.id)).toHaveLength(1);

    await decideRequest(web, seller.ctx, { id: request!.id, decision: "block" });
    expect(await found(buyer, seller.id)).toEqual([]);
    expect((await companiesOf(seller.id))[0]!.status).toBe("inactive");
    expect(await errorOf(join(buyer, seller))).toMatch(/not accepting/);
  });

  it("asks the seller first when they already have a company with that GSTIN, and keeps its price list", async () => {
    const seller = await makeSeller();
    await approve(seller.id);
    const lists = await listPriceLists(web, seller.ctx);
    const agreed = lists.find((l) => l.name === "Private deals")!;
    const existing = await saveCompany(web, seller.ctx, { name: "Old customer", gstin: GSTIN_B, status: "active", priceListId: agreed.id, termId: null, shippingAddress: null, billingAddress: null });
    const buyer = await makeStore({ gstin: GSTIN_B });
    expect(await join(buyer, seller)).toEqual({ status: "requested" });
    const [request] = (await getSelling(web, seller.ctx)).requests;
    expect(request!.existingCompany).toBe("Old customer");
    await decideRequest(web, seller.ctx, { id: request!.id, decision: "approve" });
    const companies = await companiesOf(seller.id);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ id: existing.id, priceListId: agreed.id });
  });

  it("lets an unregistered store join wholesale only in the seller's state", async () => {
    const seller = await makeSeller();
    await approve(seller.id);
    expect(await errorOf(join(await makeStore({ state: "Karnataka" }), seller))).toMatch(/GSTIN/);
    expect(await join(await makeStore({ state: "Maharashtra" }), seller)).toEqual({ status: "active" });
  });
});

describe("the database itself (ADR-080)", () => {
  it("keeps a third store out and stops either side granting itself access", async () => {
    const seller = await makeSeller("request");
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B });
    const third = await makeStore({ gstin: GSTIN_B });
    await join(buyer, seller);

    const as = <T>(tenantId: string, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(web._db.db, tenantId, fn);
    const members = schema.marketplaceMemberships;
    expect(await as(third.id, (tx) => tx.select().from(members).where(eq(members.tenantId, seller.id)))).toEqual([]);
    expect(await as(third.id, (tx) => tx.select().from(schema.marketplaceListingPrices).where(eq(schema.marketplaceListingPrices.tenantId, seller.id)))).toEqual([]);
    expect(await as(third.id, (tx) => tx.update(schema.marketplaceListings).set({ joinPolicy: "open" }).where(eq(schema.marketplaceListings.tenantId, seller.id)).returning())).toEqual([]);
    // Another store's own tables stay closed.
    expect(await as(third.id, (tx) => tx.select().from(schema.priceLists).where(eq(schema.priceLists.tenantId, seller.id)))).toEqual([]);
    // The reseller cannot approve itself on an on-request list.
    expect(await causeOf(as(buyer.id, (tx) => tx.update(members).set({ status: "active" }).where(eq(members.resellerTenantId, buyer.id))))).toMatch(/row-level security/);
    // Nor write a membership in another store's name.
    expect(await causeOf(as(third.id, (tx) => tx.insert(members).values({ tenantId: seller.id, resellerTenantId: buyer.id, listingId: seller.listingId, mode: "wholesale", status: "requested", resellerName: "x", contactEmail: "x@x.test" })))).toMatch(/row-level security|duplicate/);
    // A seller cannot approve itself, or lift a suspension.
    await reviewMarketplaceSeller(rt, admin, { tenantId: seller.id, decision: "suspended", reason: "test" });
    expect(await causeOf(as(seller.id, (tx) => tx.update(schema.marketplaceSellers).set({ status: "approved" }).where(eq(schema.marketplaceSellers.tenantId, seller.id))))).toMatch(/platform staff/);
    expect(await causeOf(as(seller.id, (tx) => tx.update(schema.marketplaceSellers).set({ status: "pending" }).where(eq(schema.marketplaceSellers.tenantId, seller.id))))).toMatch(/platform staff/);
    expect(await found(third, seller.id)).toEqual([]);
  });

  it("forces row level security on every marketplace table", async () => {
    const rows = await rt._db.db.execute<{ relname: string; on: boolean; forced: boolean }>(sql`
      select relname, relrowsecurity as on, relforcerowsecurity as forced from pg_class
       where relname like 'marketplace\\_%' and relkind = 'r' and relname <> 'marketplace_categories'`);
    expect(rows.rows).toHaveLength(5);
    expect(rows.rows.every((r) => r.on && r.forced)).toBe(true);
  });
});
