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
  addToStore,
  releaseStock,
  restockReturn,
  getOrderSplit,
  cartNeedsOnlinePayment,
  sweepDropship,
  advanceAdminOrder,
  createReview,
  getB2bOrder,
  listPurchases,
  receiveStock,
  replyToReview,
  decideProof,
  getLabelFileUrl,
  getLabelJob,
  requestLabelUpload,
  sendProof,
  setProduction,
  submitLabel,
  addDeposit,
  addToCart,
  createAdminDraftOrder,
  decideDeposit,
  finishDispatch,
  forwardOrders,
  getDropshipOverview,
  getOrCreateCart,
  holdStock,
  placeOrder,
  refundBalance,
  installApp,
  isAppActive,
  updatePlatformApp,
  sendRefundedOrder,
  refundAdminOrder,
  sendNow,
  setStorage,
  shipDispatch,
  type CertificateStorage,
  reportBankPayment,
  sendSalesOrder,
  setMarketplaceReviewHidden,
  submitPurchaseOrder,
  verifyB2bPayment,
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

const marketplaceList = async () => (await rt._db.db.select({ ids: schema.platformApps.allowedTenantIds }).from(schema.platformApps).where(eq(schema.platformApps.key, "marketplace")))[0]!.ids;
/** What Super Admin does when it names a store for the app. */
const grant = async (tenantId: string) =>
  rt._db.db.update(schema.platformApps).set({ allowedTenantIds: [...(await marketplaceList()), tenantId] }).where(eq(schema.platformApps.key, "marketplace"));

async function makeStore(opts: { gstin?: string; state?: string; app?: boolean } = {}): Promise<Store> {
  const slug = `mkt-${Date.now()}-${++seq}`;
  const email = `owner@${slug}.test`;
  const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "growth", owner: { email, name: "Owner" }, source: "platform_admin" });
  const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
  const db = rt._db.db;
  if (opts.app !== false) {
    await db.insert(schema.tenantApps).values({ tenantId: r.tenantId, appKey: "marketplace" });
    await grant(r.tenantId);
  }
  await db.update(schema.storeSettings).set({ sellsFood: false, address: { state: opts.state ?? "Maharashtra" } }).where(eq(schema.storeSettings.tenantId, r.tenantId));
  if (opts.gstin) {
    await db.insert(schema.complianceDocuments).values({ tenantId: r.tenantId, kind: "gst", number: opts.gstin, legalName: `${slug} Traders`, state: opts.state ?? "Maharashtra", certificateKey: `compliance/${r.tenantId}/gst/x.pdf`, status: "verified" });
  }
  return { id: r.tenantId, ctx, email };
}

/** A seller with two products (one hidden on the published list) and a second, private price list. */
async function makeSeller(joinPolicy: "open" | "request" = "open", mode: "wholesale" | "private_label" | "dropship" = "wholesale") {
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
  const listing = await publishListing(web, s.ctx, { priceListId: list.id, mode, joinPolicy, categoryCode: "beverages", terms: { returns: "", cancellation: "", notes: "", ...(mode === "dropship" ? { courier: { sameState: { base: 6_000, perExtra: 2_000 }, otherState: { base: 8_000, perExtra: 3_000 } }, minCourierDeposit: 50_000 } : {}) } });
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
    expect(await errorOf(publishListing(web, seller.ctx, { priceListId: seller.listId, mode: "dropship", joinPolicy: "open", categoryCode: "other", terms: { returns: "", cancellation: "", notes: "" } }))).toMatch(/courier charges/);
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

  it("stays a request when the buyer account cannot be set up, and joins once it can", async () => {
    const seller = await makeSeller("request");
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B });
    await join(buyer, seller);
    const [request] = (await getSelling(web, seller.ctx)).requests;
    const terms = await getB2bSettings(web, seller.ctx);
    await saveB2bSettings(web, seller.ctx, { ...terms, paymentTerms: terms.paymentTerms.filter((t) => t.advancePercent !== 100) });
    expect(await errorOf(decideRequest(web, seller.ctx, { id: request!.id, decision: "approve" }))).toMatch(/full advance/);
    expect((await getSelling(web, seller.ctx)).requests[0]).toMatchObject({ id: request!.id, status: "requested" });
    expect((await found(buyer, seller.id))[0]!.fromPrice).toBeNull();

    await saveB2bSettings(web, seller.ctx, terms);
    await decideRequest(web, seller.ctx, { id: request!.id, decision: "approve" });
    expect((await found(buyer, seller.id))[0]!.fromPrice).toBe(80_000);
    expect(await companiesOf(seller.id)).toHaveLength(1);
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

describe("wholesale from order to stock", () => {
  it("copies products, receives a delivered purchase once at its cost, and takes one review", async () => {
    const seller = await makeSeller();
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B, state: "Karnataka" });
    const stranger = await makeStore({ gstin: GSTIN_B });
    await join(buyer, seller);

    const profile = await getSellerProfile(web, buyer.ctx, { id: seller.id });
    const offered = profile.listings[0]!.products.map((p) => p.id);
    expect(await errorOf(addToStore(web, stranger.ctx, { sellerId: seller.id, listingProductIds: offered }))).toMatch(/Join this seller/);
    expect(await addToStore(web, buyer.ctx, { sellerId: seller.id, listingProductIds: offered })).toEqual({ added: 1, skipped: 0 });
    expect(await addToStore(web, buyer.ctx, { sellerId: seller.id, listingProductIds: offered })).toEqual({ added: 0, skipped: 1 });

    const mine = () => withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.variants).where(eq(schema.variants.tenantId, buyer.id)));
    const [copy] = await mine();
    expect(Number(copy!.price)).toBe(100_000); // the seller's MRP, for the reseller to change
    const [draft] = await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.products).where(eq(schema.products.tenantId, buyer.id)));
    expect(draft!.status).toBe("draft");

    // A size the reseller deleted comes back on "Add to my store", so its stock can still be received.
    await withTenant(web._db.db, buyer.id, (tx) => tx.delete(schema.variants).where(eq(schema.variants.tenantId, buyer.id)));
    expect(await addToStore(web, buyer.ctx, { sellerId: seller.id, listingProductIds: offered })).toEqual({ added: 1, skipped: 0 });
    const [restored] = await mine();
    expect(restored!.sku).toBe(copy!.sku);

    // The reseller's buyer account orders on the seller's store, as B2B does today.
    const [customer] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, seller.id), eq(schema.customers.email, buyer.email))));
    await withTenant(web._db.db, seller.id, (tx) => tx.update(schema.customers).set({ emailVerified: true, phone: "9876543210" }).where(eq(schema.customers.id, customer!.id)));
    const b2bBuyer = (await getB2bBuyer(web, seller.id, customer!.id))!;
    const [sellerVariant] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, seller.id), eq(schema.variants.price, 100_000n))));
    const address = { fullName: "Chai Corner", phone: "9876543210", addressLine1: "1 MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "IN" };
    const po = await submitPurchaseOrder(web, seller.id, b2bBuyer, { lines: [{ variantId: sellerVariant!.id, quantity: 3 }], shippingAddress: address });
    const current = await getB2bOrder(web, seller.ctx, { id: po.id });
    const sent = await sendSalesOrder(web, seller.ctx, { id: po.id, lines: current.lines.map((l) => ({ id: l.id, quantity: l.quantity, unitPrice: l.unitPrice })), shippingAmount: 0, packagingAmount: 0, otherAmount: 0, termName: "Full advance", advancePercent: 100, balanceDue: "before_dispatch", balanceDays: 0, allowOnline: false, allowBankTransfer: true, validDays: 7 });

    expect((await listPurchases(web, buyer.ctx))[0]).toMatchObject({ stage: "so_sent", canReceive: false, canReview: false });
    expect(await errorOf(receiveStock(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id }))).toMatch(/not marked/);
    expect(await errorOf(createReview(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id, rating: 5, body: "" }))).toMatch(/delivered/);

    await reportBankPayment(web, seller.id, b2bBuyer, { id: po.id, amount: sent.money.advanceAmount, reference: "UTR-MKT" });
    const paid = await getB2bOrder(web, seller.ctx, { id: po.id });
    await verifyB2bPayment(web, seller.ctx, { paymentId: paid.payments[0]!.id, approve: true });
    const placed = await getB2bOrder(web, seller.ctx, { id: po.id });
    await advanceAdminOrder(web, seller.ctx, { id: placed.orderId!, to: "delivered" });

    const [bought] = await listPurchases(web, buyer.ctx);
    expect(bought).toMatchObject({ units: 3, missing: [], canReceive: true, canReview: true });
    expect(await receiveStock(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id })).toEqual({ units: 3 });
    expect(await errorOf(receiveStock(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id }))).toMatch(/already received/);
    const levels = await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, restored!.id)));
    expect(levels.reduce((n, l) => n + l.onHand, 0)).toBe(3);
    expect(Number((await mine())[0]!.costPrice)).toBe(80_000);

    await createReview(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id, rating: 4, body: "Good tea" });
    expect(await errorOf(createReview(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id, rating: 5, body: "" }))).toMatch(/already reviewed/);
    const selling = await getSelling(web, seller.ctx);
    expect(selling).toMatchObject({ average: 4 });
    await replyToReview(web, seller.ctx, { id: selling.reviews[0]!.id, reply: "Thank you" });

    // The database: a seller cannot write, change or remove a review; a stranger sees no purchase.
    const reviews = schema.marketplaceReviews;
    const as = <T>(tenantId: string, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(web._db.db, tenantId, fn);
    expect(await causeOf(as(seller.id, (tx) => tx.update(reviews).set({ rating: 5 }).where(eq(reviews.tenantId, seller.id))))).toMatch(/Only the reply/);
    expect(await as(seller.id, (tx) => tx.delete(reviews).where(eq(reviews.tenantId, seller.id)).returning())).toEqual([]);
    expect(await causeOf(as(seller.id, (tx) => tx.insert(reviews).values({ tenantId: seller.id, resellerTenantId: stranger.id, b2bOrderId: crypto.randomUUID(), resellerName: "Fake", rating: 5 })))).toMatch(/row-level security/);
    expect(await as(stranger.id, (tx) => tx.select().from(schema.marketplacePurchases).where(eq(schema.marketplacePurchases.tenantId, seller.id)))).toEqual([]);

    await setMarketplaceReviewHidden(rt, admin, { id: selling.reviews[0]!.id, hidden: true });
    expect((await getSellerProfile(web, buyer.ctx, { id: seller.id })).reviews).toEqual([]);
  });
});

describe("private label", () => {
  const PDF = new TextEncoder().encode("%PDF-1.7 test");
  const storage: CertificateStorage = {
    presignUpload: async () => ({ uploadUrl: "https://storage.test/put", headers: {} }),
    inspect: async () => ({ bytes: 100, head: PDF }),
    presignView: async (key) => `https://storage.test/${key}`,
    remove: async () => undefined,
  };

  it("cannot leave the seller until the reseller approves the newest proof", async () => {
    const seller = await makeSeller("open", "private_label");
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B, state: "Karnataka" });
    await join(buyer, seller);
    const [customer] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, seller.id), eq(schema.customers.email, buyer.email))));
    await withTenant(web._db.db, seller.id, (tx) => tx.update(schema.customers).set({ emailVerified: true, phone: "9876543210" }).where(eq(schema.customers.id, customer!.id)));
    const b2bBuyer = (await getB2bBuyer(web, seller.id, customer!.id))!;
    const [variant] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, seller.id), eq(schema.variants.price, 100_000n))));
    const address = { fullName: "Chai Corner", phone: "9876543210", addressLine1: "1 MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "IN" };
    const po = await submitPurchaseOrder(web, seller.id, b2bBuyer, { lines: [{ variantId: variant!.id, quantity: 2 }], shippingAddress: address });
    const ref = { sellerId: seller.id, b2bOrderId: po.id };
    const current = await getB2bOrder(web, seller.ctx, { id: po.id });
    const sent = await sendSalesOrder(web, seller.ctx, { id: po.id, lines: current.lines.map((l) => ({ id: l.id, quantity: l.quantity, unitPrice: l.unitPrice })), shippingAmount: 0, packagingAmount: 0, otherAmount: 0, termName: "Full advance", advancePercent: 100, balanceDue: "before_dispatch", balanceDays: 0, allowOnline: false, allowBankTransfer: true, validDays: 7 });
    await reportBankPayment(web, seller.id, b2bBuyer, { id: po.id, amount: sent.money.advanceAmount, reference: "UTR-PL" });
    const paid = await getB2bOrder(web, seller.ctx, { id: po.id });
    await verifyB2bPayment(web, seller.ctx, { paymentId: paid.payments[0]!.id, approve: true });
    const orderId = (await getB2bOrder(web, seller.ctx, { id: po.id })).orderId!;
    const ship = () => advanceAdminOrder(web, seller.ctx, { id: orderId, to: "delivered" });

    expect(await errorOf(ship())).toMatch(/label proof/);
    expect((await getSelling(web, seller.ctx)).labelOrders).toMatchObject([{ b2bOrderId: po.id, status: null }]);
    expect(await errorOf(sendProof(web, seller.ctx, { b2bOrderId: po.id, files: [{ key: "x", name: "x" }], note: "" }, storage))).toMatch(/does not belong/);

    const art = await requestLabelUpload(web, buyer.ctx, { ...ref, mime: "application/pdf", bytes: 100 }, storage);
    await submitLabel(web, buyer.ctx, { ...ref, brandName: "Chai Corner", contactLine: "care@chai.test", notes: "Gold", artwork: [{ key: art.key, name: "logo.pdf" }] }, storage);
    const proof = async () => {
      const up = await requestLabelUpload(web, seller.ctx, { ...ref, mime: "application/pdf", bytes: 100 }, storage);
      await sendProof(web, seller.ctx, { b2bOrderId: po.id, files: [{ key: up.key, name: "proof.pdf" }], note: "Check the FSSAI line" }, storage);
      return up.key;
    };
    await proof();
    // A paid order that has not left keeps the pair together.
    expect(await errorOf(leaveSeller(web, buyer.ctx, { sellerId: seller.id }))).toMatch(/still open/);
    expect(await errorOf(setProduction(web, seller.ctx, { b2bOrderId: po.id, stage: "in_production" }))).toMatch(/not approved/);
    expect(await errorOf(ship())).toMatch(/label proof/);
    await decideProof(web, buyer.ctx, { ...ref, version: 1, decision: "changes", note: "Bigger name" });
    const newest = await proof();
    expect(await errorOf(decideProof(web, buyer.ctx, { ...ref, version: 1, decision: "approve", note: "" }))).toMatch(/newer proof/);

    // The database: the seller cannot approve its own proof, a third store sees nothing.
    const jobs = schema.marketplaceLabelJobs;
    expect(await causeOf(withTenant(web._db.db, seller.id, (tx) => tx.update(jobs).set({ status: "approved" }).where(eq(jobs.tenantId, seller.id))))).toMatch(/not allowed/);
    const third = await makeStore({ gstin: GSTIN_B });
    expect(await withTenant(web._db.db, third.id, (tx) => tx.select().from(jobs).where(eq(jobs.tenantId, seller.id)))).toEqual([]);
    expect(await errorOf(getLabelFileUrl(web, third.ctx, { ...ref, key: newest }, storage))).toMatch(/Not Found/);

    await decideProof(web, buyer.ctx, { ...ref, version: 2, decision: "approve", note: "" });
    expect((await getLabelFileUrl(web, buyer.ctx, { ...ref, key: newest }, storage)).url).toContain(newest);
    await setProduction(web, seller.ctx, { b2bOrderId: po.id, stage: "in_production" });
    await setProduction(web, seller.ctx, { b2bOrderId: po.id, stage: "ready" });
    await ship();
    expect((await getLabelJob(web, buyer.ctx, ref)).job).toMatchObject({ status: "ready", brandName: "Chai Corner", proofVersion: 2 });
    expect((await listPurchases(web, buyer.ctx))[0]).toMatchObject({ privateLabel: true, labelStatus: "ready", stage: expect.stringMatching(/delivered|closed/) });
  });
});

describe("dropship from held stock", () => {
  it("holds bought stock, sends customer orders from it, and takes courier money from the balance", async () => {
    const seller = await makeSeller("open", "dropship");
    await approve(seller.id);
    const buyer = await makeStore({ gstin: GSTIN_B, state: "Karnataka" });
    expect(await errorOf(join(buyer, seller))).toMatch(/online payment gateway/);
    await withTenant(web._db.db, buyer.id, (tx) => tx.insert(schema.paymentMethods).values({ tenantId: buyer.id, provider: "razorpay", displayName: "Razorpay", status: "active" }).onConflictDoUpdate({ target: [schema.paymentMethods.tenantId, schema.paymentMethods.provider], set: { status: "active" } }));
    await join(buyer, seller);

    const product = (await getSellerProfile(web, buyer.ctx, { id: seller.id })).listings[0]!.products[0]!;
    const [listed] = (await getDropshipOverview(web, seller.ctx)).storage;
    await setStorage(web, seller.ctx, { listingProductId: listed!.id, storageDays: 60, warnDays: 60 });
    await addToStore(web, buyer.ctx, { sellerId: seller.id, listingProductIds: [product.id] });
    const [mine] = await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.variants).where(eq(schema.variants.tenantId, buyer.id)));

    // Buy five units, which the seller then holds.
    const [customer] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, seller.id), eq(schema.customers.email, buyer.email))));
    await withTenant(web._db.db, seller.id, (tx) => tx.update(schema.customers).set({ emailVerified: true, phone: "9876543210" }).where(eq(schema.customers.id, customer!.id)));
    const b2bBuyer = (await getB2bBuyer(web, seller.id, customer!.id))!;
    const [sellerVariant] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, seller.id), eq(schema.variants.price, 100_000n))));
    const address = { fullName: "Chai Corner", phone: "9876543210", addressLine1: "1 MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "IN" };
    const po = await submitPurchaseOrder(web, seller.id, b2bBuyer, { lines: [{ variantId: sellerVariant!.id, quantity: 5 }], shippingAddress: address });
    expect(await errorOf(holdStock(web, seller.ctx, { b2bOrderId: po.id }))).toMatch(/not paid/);
    const current = await getB2bOrder(web, seller.ctx, { id: po.id });
    const sent = await sendSalesOrder(web, seller.ctx, { id: po.id, lines: current.lines.map((l) => ({ id: l.id, quantity: l.quantity, unitPrice: l.unitPrice })), shippingAmount: 0, packagingAmount: 0, otherAmount: 0, termName: "Full advance", advancePercent: 100, balanceDue: "before_dispatch", balanceDays: 0, allowOnline: false, allowBankTransfer: true, validDays: 7 });
    await reportBankPayment(web, seller.id, b2bBuyer, { id: po.id, amount: sent.money.advanceAmount, reference: "UTR-DS" });
    const paid = await getB2bOrder(web, seller.ctx, { id: po.id });
    await verifyB2bPayment(web, seller.ctx, { paymentId: paid.payments[0]!.id, approve: true });
    expect((await getDropshipOverview(web, seller.ctx)).selling[0]!.toHold).toHaveLength(1);
    expect(await holdStock(web, seller.ctx, { b2bOrderId: po.id })).toEqual({ units: 5 });
    expect(await errorOf(holdStock(web, seller.ctx, { b2bOrderId: po.id }))).toMatch(/already held/);
    expect((await getDropshipOverview(web, buyer.ctx)).buying[0]!.held[0]).toMatchObject({ remaining: 5, warning: true });
    await listPurchases(web, buyer.ctx);
    await receiveStock(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: po.id });

    // The reseller's shoppers cannot pay cash for these.
    await withTenant(web._db.db, buyer.id, (tx) => tx.update(schema.products).set({ status: "active" }).where(eq(schema.products.tenantId, buyer.id)));
    const shopper: TenantContext = { tenantId: buyer.id, storeStatus: "live", actor: { type: "anonymous" }, roles: [], permissions: ["settings.write"], requestId: "shop" };
    const cart = await getOrCreateCart(web, shopper);
    await addToCart(web, shopper, { token: cart.token, variantId: mine!.id, quantity: 1 });
    expect(await errorOf(placeOrder(web, shopper, { cartToken: cart.token, email: "p@x.test", phone: "9876543210", fullName: "Priya", addressLine1: "2 Road", city: "Mumbai", state: "Maharashtra", pincode: "400001", paymentMethod: "cod", idempotencyKey: `k-${buyer.id}` } as never))).toMatch(/paid online/);

    const sale = (quantity = 2) =>
      createAdminDraftOrder(web, buyer.ctx, { email: "priya@example.test", phone: "9876543210", shippingAddress: { fullName: "Priya", addressLine1: "2 Road", city: "Mumbai", state: "Maharashtra", pincode: "400001", phone: "9876543210" }, billingAddress: null, items: [{ variantId: mine!.id, quantity }], paymentOutcome: "paid", notes: "", tags: [] } as never);
    await sale();
    expect(await sendNow(web, buyer.ctx)).toEqual({ requested: 1 });
    expect(await forwardOrders(web._db.db, buyer.id)).toEqual({ requested: 0, cancelled: 0 });
    let [dispatch] = (await getDropshipOverview(web, seller.ctx)).selling[0]!.dispatches;
    expect(dispatch).toMatchObject({ status: "requested", shipTo: { city: "Mumbai" } });
    const ship = () => shipDispatch(web, seller.ctx, { id: dispatch!.id, carrier: "India Post", trackingNumber: "EE123" });
    expect(await errorOf(ship())).toMatch(/balance is too low/);
    expect((await getDropshipOverview(web, buyer.ctx)).buying[0]!.held[0]!.remaining).toBe(5);

    await addDeposit(web, buyer.ctx, { sellerId: seller.id, amount: 50_000, reference: "UTR-COURIER" });
    const [deposit] = (await getDropshipOverview(web, seller.ctx)).selling[0]!.entries;
    expect(await errorOf(ship())).toMatch(/balance is too low/); // not counted until confirmed
    await decideDeposit(web, seller.ctx, { id: deposit!.id, decision: "confirm" });
    // Seller is in Maharashtra, and so is the shopper: the same-state rate for up to 500 g... two units weigh 1 kg.
    expect(await ship()).toEqual({ charge: 8_000 });
    await sendNow(web, buyer.ctx);
    const [order] = await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.orders).where(eq(schema.orders.tenantId, buyer.id)));
    const fulfilments = await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.fulfillments).where(eq(schema.fulfillments.tenantId, buyer.id)));
    expect(fulfilments).toMatchObject([{ carrier: "India Post", awb: "EE123" }]);
    expect(order!.status).toBe("fulfilled");

    await finishDispatch(web, seller.ctx, { id: dispatch!.id, outcome: "delivered" });
    await sendNow(web, buyer.ctx);
    expect((await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.orders).where(eq(schema.orders.id, order!.id))))[0]!.status).toBe("delivered");

    // A second parcel comes back: units return to held stock and the courier is charged both ways.
    await sale();
    await sendNow(web, buyer.ctx);
    [dispatch] = (await getDropshipOverview(web, seller.ctx)).selling[0]!.dispatches.filter((d) => d.status === "requested");
    await ship();
    await finishDispatch(web, seller.ctx, { id: dispatch!.id, outcome: "returned" });
    const after = (await getDropshipOverview(web, buyer.ctx)).buying[0]!;
    expect(after.held[0]!.remaining).toBe(3);
    expect(after.balance).toBe(50_000 - 8_000 * 3);
    expect(await errorOf(refundBalance(web, seller.ctx, { resellerId: buyer.id, amount: 90_000, reference: "x" }))).toMatch(/more than the balance/);

    // The database: the reseller cannot confirm its own money or mark a parcel sent.
    const as = <T>(tenantId: string, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(web._db.db, tenantId, fn);
    const entries = schema.marketplaceCourierEntries;
    expect(await causeOf(as(buyer.id, (tx) => tx.insert(entries).values({ tenantId: seller.id, resellerTenantId: buyer.id, kind: "deposit", amount: 1, status: "confirmed" })))).toMatch(/row-level security/);
    await sale(1);
    await sendNow(web, buyer.ctx);
    const d = schema.marketplaceDispatches;
    expect(await causeOf(as(buyer.id, (tx) => tx.update(d).set({ status: "shipped" }).where(and(eq(d.resellerTenantId, buyer.id), eq(d.status, "requested")))))).toMatch(/not allowed/);
    const third = await makeStore({ gstin: GSTIN_B });
    expect(await as(third.id, (tx) => tx.select().from(d).where(eq(d.tenantId, seller.id)))).toEqual([]);
    expect(await as(third.id, (tx) => tx.select().from(schema.marketplaceHeldStock).where(eq(schema.marketplaceHeldStock.tenantId, seller.id)))).toEqual([]);
  });
});

/** A dropship seller and a joined reseller who has bought `units` of one product and had them held. */
async function dropshipPair(units = 6) {
  const seller = await makeSeller("open", "dropship");
  await approve(seller.id);
  const buyer = await makeStore({ gstin: GSTIN_B, state: "Karnataka" });
  await withTenant(web._db.db, buyer.id, (tx) => tx.insert(schema.paymentMethods).values({ tenantId: buyer.id, provider: "razorpay", displayName: "Razorpay", status: "active" }).onConflictDoUpdate({ target: [schema.paymentMethods.tenantId, schema.paymentMethods.provider], set: { status: "active" } }));
  await join(buyer, seller);
  const product = (await getSellerProfile(web, buyer.ctx, { id: seller.id })).listings[0]!.products[0]!;
  await addToStore(web, buyer.ctx, { sellerId: seller.id, listingProductIds: [product.id] });
  const [mine] = await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.variants).where(eq(schema.variants.tenantId, buyer.id)));
  const [sellerVariant] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, seller.id), eq(schema.variants.price, 100_000n))));
  const [customer] = await withTenant(web._db.db, seller.id, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, seller.id), eq(schema.customers.email, buyer.email))));
  await withTenant(web._db.db, seller.id, (tx) => tx.update(schema.customers).set({ emailVerified: true, phone: "9876543210" }).where(eq(schema.customers.id, customer!.id)));
  const b2bBuyer = (await getB2bBuyer(web, seller.id, customer!.id))!;

  /** A paid purchase order; returns the order it created in the seller's store. */
  const buy = async (quantity: number) => {
    const po = await submitPurchaseOrder(web, seller.id, b2bBuyer, { lines: [{ variantId: sellerVariant!.id, quantity }], shippingAddress: { fullName: "Chai Corner", phone: "9876543210", addressLine1: "1 MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "IN" } });
    const current = await getB2bOrder(web, seller.ctx, { id: po.id });
    const sent = await sendSalesOrder(web, seller.ctx, { id: po.id, lines: current.lines.map((l) => ({ id: l.id, quantity: l.quantity, unitPrice: l.unitPrice })), shippingAmount: 0, packagingAmount: 0, otherAmount: 0, termName: "Full advance", advancePercent: 100, balanceDue: "before_dispatch", balanceDays: 0, allowOnline: false, allowBankTransfer: true, validDays: 7 });
    await reportBankPayment(web, seller.id, b2bBuyer, { id: po.id, amount: sent.money.advanceAmount, reference: `UTR-${po.id}` });
    const paid = await getB2bOrder(web, seller.ctx, { id: po.id });
    await verifyB2bPayment(web, seller.ctx, { paymentId: paid.payments[0]!.id, approve: true });
    const [row] = await withTenant(web._db.db, seller.id, (tx) => tx.select({ orderId: schema.b2bOrders.orderId }).from(schema.b2bOrders).where(eq(schema.b2bOrders.id, po.id)));
    return { id: po.id, orderId: row!.orderId! };
  };
  const first = await buy(units);
  await holdStock(web, seller.ctx, { b2bOrderId: first.id });
  await listPurchases(web, buyer.ctx);
  await receiveStock(web, buyer.ctx, { sellerId: seller.id, b2bOrderId: first.id });

  const sale = (quantity = 1) =>
    createAdminDraftOrder(web, buyer.ctx, { email: "priya@example.test", phone: "9876543210", shippingAddress: { fullName: "Priya", addressLine1: "2 Road", city: "Mumbai", state: "Maharashtra", pincode: "400001", phone: "9876543210" }, billingAddress: null, items: [{ variantId: mine!.id, quantity }], paymentOutcome: "paid", notes: "", tags: [] } as never);
  const fund = async (amount: number, reference: string) => {
    await addDeposit(web, buyer.ctx, { sellerId: seller.id, amount, reference });
    const entry = (await getDropshipOverview(web, seller.ctx)).selling[0]!.entries.find((e) => e.status === "pending")!;
    await decideDeposit(web, seller.ctx, { id: entry.id, decision: "confirm" });
  };
  const side = async () => (await getDropshipOverview(web, seller.ctx)).selling[0]!;
  const ship = async (id: string) => shipDispatch(web, seller.ctx, { id, carrier: "India Post", trackingNumber: `EE-${id.slice(-6)}` });
  const waiting = async () => (await side()).dispatches.filter((d) => d.status === "requested");
  const orderStatus = async (orderNumber: string) => (await withTenant(web._db.db, buyer.id, (tx) => tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, buyer.id), eq(schema.orders.number, orderNumber)))))[0]!;
  return { seller, buyer, mine: mine!, sellerVariant: sellerVariant!, buy, sale, fund, side, ship, waiting, orderStatus };
}

describe("dropship, the audit findings", () => {
  const quiet = { error: () => {} };

  it("moves orders and tracking on the schedule alone, at the seller's weights", async () => {
    const p = await dropshipPair();
    await p.fund(100_000, "UTR-1");
    // The reseller's own weight does not change the courier charge.
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.variants).set({ weightGrams: 9_000 }).where(eq(schema.variants.id, p.mine.id)));
    await p.sale();
    await sweepDropship(web._db.db, quiet);
    const [parcel] = await p.waiting();
    expect(parcel).toBeDefined();
    expect(await p.ship(parcel!.id)).toEqual({ charge: 6_000 });
    await sweepDropship(web._db.db, quiet);
    expect((await p.orderStatus(parcel!.orderNumber)).status).toBe("fulfilled");
    // Delivered, then the unsold units go back before the next run: the order is still closed.
    await finishDispatch(web, p.seller.ctx, { id: parcel!.id, outcome: "delivered" });
    await releaseStock(web, p.buyer.ctx, { sellerId: p.seller.id });
    await sweepDropship(web._db.db, quiet);
    expect((await p.orderStatus(parcel!.orderNumber)).status).toBe("delivered");
  });

  it("withdraws what the reseller sent itself, and a stopped order holds nothing else up", async () => {
    const p = await dropshipPair();
    await p.fund(100_000, "UTR-2");
    await p.sale();
    const [own] = await withTenant(web._db.db, p.buyer.id, (tx) => tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.tenantId, p.buyer.id)));
    await Promise.all([sendNow(web, p.buyer.ctx), sendNow(web, p.buyer.ctx)]);
    expect(await p.waiting()).toHaveLength(1);
    await advanceAdminOrder(web, p.buyer.ctx, { id: own!.id, to: "shipped", carrier: "Own van" });
    await sendNow(web, p.buyer.ctx);
    expect(await p.waiting()).toHaveLength(0);

    await p.sale();
    await p.sale();
    await sendNow(web, p.buyer.ctx);
    const [stopped, other] = await p.waiting();
    await p.ship(stopped!.id);
    await p.ship(other!.id);
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.orders).set({ status: "cancelled" }).where(and(eq(schema.orders.tenantId, p.buyer.id), eq(schema.orders.number, stopped!.orderNumber))));
    await Promise.all([sendNow(web, p.buyer.ctx), sendNow(web, p.buyer.ctx)]);
    expect((await p.orderStatus(other!.orderNumber)).status).toBe("fulfilled");
  });

  it("never spends the same money twice, and lets nobody walk away from money or goods", async () => {
    const p = await dropshipPair();
    await p.fund(62_000, "UTR-3");
    expect(await errorOf(p.fund(62_000, "utr-3"))).toMatch(/already recorded/);
    expect(await errorOf(leaveSeller(web, p.buyer.ctx, { sellerId: p.seller.id }))).toMatch(/cannot leave yet/);

    const refunds = await Promise.allSettled(["R-1", "R-2"].map((reference) => refundBalance(web, p.seller.ctx, { resellerId: p.buyer.id, amount: 62_000, reference })));
    expect(refunds.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await p.side()).balance).toBe(0);
    expect(await errorOf(leaveSeller(web, p.buyer.ctx, { sellerId: p.seller.id }))).toMatch(/still held/);
    expect(await releaseStock(web, p.buyer.ctx, { sellerId: p.seller.id })).toEqual({ units: 6 });
    await leaveSeller(web, p.buyer.ctx, { sellerId: p.seller.id });
    expect(await withTenant(web._db.db, p.buyer.id, (tx) => tx.select().from(schema.marketplaceDropshipVariants))).toEqual([]);

    const members = schema.marketplaceMemberships;
    expect(await causeOf(withTenant(web._db.db, p.buyer.id, (tx) => tx.update(members).set({ companyId: null, createdCompany: false }).where(eq(members.resellerTenantId, p.buyer.id))))).toMatch(/Only the seller/);
  });

  it("refuses to hold goods that already left, and stops a suspended seller taking more", async () => {
    const p = await dropshipPair();
    const gone = await p.buy(2);
    await advanceAdminOrder(web, p.seller.ctx, { id: gone.orderId, to: "delivered", carrier: "India Post" });
    expect((await p.side()).toHold).toHaveLength(0);
    expect(await errorOf(holdStock(web, p.seller.ctx, { b2bOrderId: gone.id }))).toMatch(/already been sent/);

    await p.sale();
    await reviewMarketplaceSeller(rt, admin, { tenantId: p.seller.id, decision: "suspended", reason: "test" });
    expect(await errorOf(addDeposit(web, p.buyer.ctx, { sellerId: p.seller.id, amount: 1_000, reference: "UTR-4" }))).toMatch(/not selling/);
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 0 });
  });

  it("restocks a returned parcel once, and always lets a debt be paid and the pair be left", async () => {
    const p = await dropshipPair(2);
    await p.fund(6_000, "UTR-5");
    await p.sale();
    await sendNow(web, p.buyer.ctx);
    const [parcel] = await p.waiting();
    await p.ship(parcel!.id);
    await finishDispatch(web, p.seller.ctx, { id: parcel!.id, outcome: "returned" });
    const back = (await getDropshipOverview(web, p.buyer.ctx)).buying[0]!;
    expect(back.dispatches[0]).toMatchObject({ charge: 12_000, restocked: false });
    const stock = async () => (await withTenant(web._db.db, p.buyer.id, (tx) => tx.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, p.mine.id))))[0]!.onHand;
    const before = await stock();
    expect(await restockReturn(web, p.buyer.ctx, { id: parcel!.id, add: true })).toEqual({ units: 1 });
    expect(await errorOf(restockReturn(web, p.buyer.ctx, { id: parcel!.id, add: true }))).toMatch(/already dealt with/);
    expect(await stock()).toBe(before + 1);

    await reviewMarketplaceSeller(rt, admin, { tenantId: p.seller.id, decision: "suspended", reason: "test" });
    expect((await listMySellers(web, p.buyer.ctx))[0]).toMatchObject({ listed: false });
    expect(await errorOf(addDeposit(web, p.buyer.ctx, { sellerId: p.seller.id, amount: 7_000, reference: "UTR-6" }))).toMatch(/not selling/);
    await p.fund(6_000, "UTR-6");
    await releaseStock(web, p.buyer.ctx, { sellerId: p.seller.id });
    await leaveSeller(web, p.buyer.ctx, { sellerId: p.seller.id });
  });

  it("asks the seller only for what it holds, and leaves the rest to the reseller", async () => {
    const p = await dropshipPair(3);
    await p.fund(100_000, "UTR-9");
    // Two units of the reseller's own on the shelf beside the three the seller holds.
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.inventoryLevels).set({ onHand: 5 }).where(eq(schema.inventoryLevels.variantId, p.mine.id)));
    await p.sale(2);
    await p.sale(2);
    await p.sale(1);
    await sendNow(web, p.buyer.ctx);
    expect((await p.waiting()).map((d) => d.items.split(" ")[0]).sort()).toEqual(["1", "2"]);
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 0 });
    const yours = async () => (await getDropshipOverview(web, p.buyer.ctx)).buying[0]!.yours;
    expect((await yours()).map((y) => y.items.split(" ")[0])).toEqual(["1", "1"]);
    // The order page offers the reseller only their own share.
    const [first] = await withTenant(web._db.db, p.buyer.id, (tx) => tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.tenantId, p.buyer.id)).orderBy(schema.orders.createdAt));
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: first!.id })).lines.map((l) => l.units)).toEqual([2]);
    expect((await p.side()).reserved).toBe(3);
    // Stock held afterwards does not take over orders already waiting for the reseller.
    const more = await p.buy(4);
    await holdStock(web, p.seller.ctx, { b2bOrderId: more.id });
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 0 });
    for (const d of await p.waiting()) await p.ship(d.id);
    await sendNow(web, p.buyer.ctx);
    expect((await p.side()).held.reduce((n, h) => n + h.remaining, 0)).toBe(4);
    expect(await p.waiting()).toHaveLength(0);
    expect((await yours()).map((y) => y.items.split(" ")[0])).toEqual(["1", "1"]);
  });

  it("shows what a suspended seller holds as waiting, and frees the products when a block leaves nothing", async () => {
    const p = await dropshipPair(2);
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.inventoryLevels).set({ onHand: 3 }).where(eq(schema.inventoryLevels.variantId, p.mine.id)));
    await p.sale(3);
    await reviewMarketplaceSeller(rt, admin, { tenantId: p.seller.id, decision: "suspended", reason: "test" });
    const { yours } = (await getDropshipOverview(web, p.buyer.ctx)).buying[0]!;
    expect(yours.map((y) => [y.waiting, y.items.split(" ")[0]])).toEqual([[false, "1"], [true, "2"]]);

    const [membership] = await withTenant(web._db.db, p.seller.id, (tx) => tx.select().from(schema.marketplaceMemberships).where(eq(schema.marketplaceMemberships.tenantId, p.seller.id)));
    await decideRequest(web, p.seller.ctx, { id: membership!.id, decision: "block" });
    await releaseStock(web, p.buyer.ctx, { sellerId: p.seller.id });
    await sendNow(web, p.buyer.ctx);
    expect(await cartNeedsOnlinePayment(web, p.buyer.id, [p.mine.id])).toBe(false);
  });

  it("ends the hold cleanly, keeps a linked company's open order, and still applies a shipment after leaving", async () => {
    const p = await dropshipPair(2);
    await p.fund(100_000, "UTR-8");
    await p.sale();
    await sendNow(web, p.buyer.ctx);
    const [parcel] = await p.waiting();
    await p.ship(parcel!.id);
    await finishDispatch(web, p.seller.ctx, { id: parcel!.id, outcome: "delivered" });
    await releaseStock(web, p.buyer.ctx, { sellerId: p.seller.id });
    // Nothing is left to dropship, yet the schedule still puts the shipment on the order.
    await sweepDropship(web._db.db, { error: () => {} });
    expect((await p.orderStatus(parcel!.orderNumber)).status).toBe("delivered");
    // Ordinary products again: a new paid order is not sent to the seller.
    await p.sale();
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 0 });
    const logged = await withTenant(web._db.db, p.seller.id, (tx) => tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, p.seller.id), eq(schema.auditLogs.action, "marketplace.stock_released_by_reseller"))));
    expect(logged).toHaveLength(1);

    // As if the seller had linked a company of their own: an unsent purchase still keeps the pair together.
    await withTenant(web._db.db, p.seller.id, (tx) => tx.update(schema.marketplaceMemberships).set({ createdCompany: false }).where(eq(schema.marketplaceMemberships.tenantId, p.seller.id)));
    const open = await p.buy(1);
    // Courier money is settled first, so only the order is left.
    await refundBalance(web, p.seller.ctx, { resellerId: p.buyer.id, amount: (await p.side()).balance, reference: "R-8" });
    expect(await errorOf(leaveSeller(web, p.buyer.ctx, { sellerId: p.seller.id }))).toMatch(/still open/);
    await advanceAdminOrder(web, p.seller.ctx, { id: open.orderId, to: "delivered", carrier: "India Post" });
    await leaveSeller(web, p.buyer.ctx, { sellerId: p.seller.id });
  });

  it("still sends paid-for units after a block, and leaves the reseller's own parcel to them", async () => {
    const p = await dropshipPair();
    await p.fund(100_000, "UTR-7");
    const [membership] = await withTenant(web._db.db, p.seller.id, (tx) => tx.select().from(schema.marketplaceMemberships).where(eq(schema.marketplaceMemberships.tenantId, p.seller.id)));
    await decideRequest(web, p.seller.ctx, { id: membership!.id, decision: "block" });

    await p.sale(2);
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 1 });
    const [parcel] = await p.waiting();
    await p.ship(parcel!.id);
    await sendNow(web, p.buyer.ctx);
    expect((await p.orderStatus(parcel!.orderNumber)).status).toBe("fulfilled");

    // A second parcel of the same order, sent by the reseller and still on its way.
    const order = await p.orderStatus(parcel!.orderNumber);
    const [location] = await withTenant(web._db.db, p.buyer.id, (tx) => tx.select().from(schema.locations).where(eq(schema.locations.tenantId, p.buyer.id)));
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.insert(schema.fulfillments).values({ tenantId: p.buyer.id, orderId: order.id, locationId: location!.id, status: "label_created", awb: "OWN-1", carrier: "Own van" }));
    await finishDispatch(web, p.seller.ctx, { id: parcel!.id, outcome: "delivered" });
    await sendNow(web, p.buyer.ctx);
    expect((await p.orderStatus(parcel!.orderNumber)).status).toBe("fulfilled");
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
    expect(rows.rows).toHaveLength(14);
    expect(rows.rows.every((r) => r.on && r.forced)).toBe(true);
  });
});

describe("dropship, partly refunded orders and a suspended seller", () => {
  const orderOf = async (p: Awaited<ReturnType<typeof dropshipPair>>) =>
    (await withTenant(web._db.db, p.buyer.id, (tx) => tx.select().from(schema.orders).where(eq(schema.orders.tenantId, p.buyer.id))))[0]!;

  it("does not send a partly refunded order until the reseller says what still goes", async () => {
    const p = await dropshipPair(5);
    await p.sale(3);
    const order = await orderOf(p);
    await refundAdminOrder(web, p.buyer.ctx, { id: order.id, amount: 100 });
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 0 });
    const [line] = (await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines;
    expect(line).toMatchObject({ units: 0, waiting: 0, review: 3 });
    expect((await getDropshipOverview(web, p.buyer.ctx)).buying[0]!.yours.map((y) => y.review)).toEqual([true]);

    expect(await sendRefundedOrder(web, p.buyer.ctx, { orderId: order.id, lines: [{ orderItemId: line!.orderItemId, units: 2 }] })).toEqual({ units: 2 });
    // The scheduled run leaves the reseller's choice alone.
    await sendNow(web, p.buyer.ctx);
    expect((await p.waiting()).map((d) => d.items.split(" ")[0])).toEqual(["2"]);

    // Another refund after the request: it is withdrawn and asked about again.
    await refundAdminOrder(web, p.buyer.ctx, { id: order.id, amount: 100 });
    await sendNow(web, p.buyer.ctx);
    expect(await p.waiting()).toHaveLength(0);
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]).toMatchObject({ units: 0, review: 3 });
  });

  it("shows a suspended seller's units on the order as waiting", async () => {
    const p = await dropshipPair(3);
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.inventoryLevels).set({ onHand: 5 }).where(eq(schema.inventoryLevels.variantId, p.mine.id)));
    await p.sale(5);
    await reviewMarketplaceSeller(rt, admin, { tenantId: p.seller.id, decision: "suspended", reason: "test" });
    const order = await orderOf(p);
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]).toMatchObject({ units: 0, waiting: 3, review: 0 });
    const item = (await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]!.orderItemId;
    expect(await errorOf(sendRefundedOrder(web, p.buyer.ctx, { orderId: order.id, lines: [{ orderItemId: item, units: 3 }] }))).toMatch(/nothing the seller can be asked/);
  });

  it("sets refunded units aside, forgets the ones left out, and ignores a full refund", async () => {
    const p = await dropshipPair(2);
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.inventoryLevels).set({ onHand: 8 }).where(eq(schema.inventoryLevels.variantId, p.mine.id)));
    await p.sale(2);
    const first = await orderOf(p);
    await refundAdminOrder(web, p.buyer.ctx, { id: first.id, amount: 100 });
    await p.sale(2);
    // The newer order does not take what the refunded one is still to choose.
    expect(await sendNow(web, p.buyer.ctx)).toEqual({ requested: 0 });
    const [line] = (await getOrderSplit(web, p.buyer.ctx, { orderId: first.id })).lines;
    expect(line).toMatchObject({ review: 2 });
    await sendRefundedOrder(web, p.buyer.ctx, { orderId: first.id, lines: [{ orderItemId: line!.orderItemId, units: 1 }] });
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: first.id })).lines[0]).toMatchObject({ units: 1, refunded: 1, review: 0 });
    // The unit left out is not listed as the reseller's to send, and serves the newer order.
    expect((await getDropshipOverview(web, p.buyer.ctx)).buying[0]!.yours.map((y) => y.orderId)).not.toContain(first.id);
    await sendNow(web, p.buyer.ctx);
    expect((await p.waiting()).map((d) => d.items.split(" ")[0]).sort()).toEqual(["1", "1"]);

    // All of the money back, even while the refund is only promised: the request is withdrawn and nothing is asked.
    await refundAdminOrder(web, p.buyer.ctx, { id: first.id, amount: Number(first.grandTotal) - 100 });
    await sendNow(web, p.buyer.ctx);
    expect((await p.waiting()).every((d) => d.orderNumber !== first.number)).toBe(true);
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: first.id })).lines).toEqual([]);
  });

  it("takes the reseller's choice only on an order with a refund", async () => {
    const p = await dropshipPair(3);
    await p.sale(2);
    const order = await orderOf(p);
    const [line] = (await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines;
    expect(await errorOf(sendRefundedOrder(web, p.buyer.ctx, { orderId: order.id, lines: [{ orderItemId: line!.orderItemId, units: 1 }] }))).toMatch(/nothing the seller can be asked/);
  });

  it("lets the reseller send none, frees the units, and keeps that record from the seller", async () => {
    const p = await dropshipPair(2);
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.inventoryLevels).set({ onHand: 6 }).where(eq(schema.inventoryLevels.variantId, p.mine.id)));
    await p.sale(2);
    const order = await orderOf(p);
    await refundAdminOrder(web, p.buyer.ctx, { id: order.id, amount: 100 });
    await p.sale(2);
    const [line] = (await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines;
    expect(await sendRefundedOrder(web, p.buyer.ctx, { orderId: order.id, lines: [{ orderItemId: line!.orderItemId, units: 0 }] })).toEqual({ units: 0 });
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]).toMatchObject({ units: 0, review: 0, refunded: 2 });
    // The newer order gets the freed units, and the seller sees no empty parcel.
    await sendNow(web, p.buyer.ctx);
    expect((await p.side()).dispatches.map((d) => [d.status, d.items.split(" ")[0]])).toEqual([["requested", "2"]]);
    // A newer refund does not bring the left-out units back.
    await refundAdminOrder(web, p.buyer.ctx, { id: order.id, amount: 100 });
    await sendNow(web, p.buyer.ctx);
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]).toMatchObject({ review: 0, refunded: 2 });

    const d = schema.marketplaceDispatches;
    expect(await causeOf(withTenant(web._db.db, p.seller.id, (tx) => tx.update(d).set({ declined: [] }).where(eq(d.tenantId, p.seller.id))))).toMatch(/cannot be rewritten/);
  });

  it("asks again when the refund behind a left-out choice is cancelled or fails", async () => {
    const p = await dropshipPair(2);
    await p.sale(2);
    const order = await orderOf(p);
    const { refundId } = await refundAdminOrder(web, p.buyer.ctx, { id: order.id, amount: 100 });
    const [line] = (await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines;
    await sendRefundedOrder(web, p.buyer.ctx, { orderId: order.id, lines: [{ orderItemId: line!.orderItemId, units: 0 }] });
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.refunds).set({ status: "failed" }).where(eq(schema.refunds.id, refundId)));
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]).toMatchObject({ units: 2, refunded: 0 });
    await sendNow(web, p.buyer.ctx);
    expect((await p.waiting()).map((d) => d.items.split(" ")[0])).toEqual(["2"]);

    // A lowered request still waiting is withdrawn and made again in full.
    const second = await refundAdminOrder(web, p.buyer.ctx, { id: order.id, amount: 100 });
    await sendNow(web, p.buyer.ctx);
    await sendRefundedOrder(web, p.buyer.ctx, { orderId: order.id, lines: [{ orderItemId: line!.orderItemId, units: 1 }] });
    await withTenant(web._db.db, p.buyer.id, (tx) => tx.update(schema.refunds).set({ status: "failed" }).where(eq(schema.refunds.id, second.refundId)));
    await sendNow(web, p.buyer.ctx);
    expect((await p.waiting()).map((d) => d.items.split(" ")[0])).toEqual(["2"]);
    expect((await getOrderSplit(web, p.buyer.ctx, { orderId: order.id })).lines[0]).toMatchObject({ units: 2, refunded: 0 });
  });
});

describe("Marketplace is only for stores named in Super Admin", () => {
  it("is off for a store not on the list, whatever it installed, and cannot be opened to everyone", async () => {
    const store = await makeStore({ app: false });
    expect(await errorOf(installApp(web, store.ctx, "marketplace"))).toMatch(/App not found/);
    await grant(store.id);
    await installApp(web, store.ctx, "marketplace");
    expect(await isAppActive(web, store.id, "marketplace")).toBe(true);
    await updatePlatformApp(rt, admin, "marketplace", { allowedTenantIds: (await marketplaceList()).filter((id) => id !== store.id) });
    expect(await isAppActive(web, store.id, "marketplace")).toBe(false);
    expect(await errorOf(getDropshipOverview(web, store.ctx))).toMatch(/Marketplace app/);
    expect(await errorOf(updatePlatformApp(rt, admin, "marketplace", { visibility: "public" }))).toMatch(/only for stores you choose/);
  });
});
