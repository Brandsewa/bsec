/** The selling side: profile, publishing a price list, and who has asked to join. */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import type { MarketplaceJoinPolicy, MarketplaceMode, MarketplaceTerms } from "@bs/contracts";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { assertB2bPlan } from "../b2b/entitlement.ts";
import { assertMarketplaceActive, bad, categories, inStore, notFound, precondition, readStoreFacts, sellerMissing, writeAudit, type Tx } from "./common.ts";
import { activateMember, companyWithGstin, deactivateMember } from "./provision.ts";
import { rebuildListing } from "./sync.ts";
import { sellerReviews } from "./purchases.ts";
import { sellerLabelOrders } from "./labels.ts";

const sellers = schema.marketplaceSellers;
const listings = schema.marketplaceListings;
const members = schema.marketplaceMemberships;

async function sellerRow(tx: Tx, tenantId: string) {
  const [row] = await tx.select().from(sellers).where(eq(sellers.tenantId, tenantId)).limit(1);
  return row ?? null;
}

export async function getSelling(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "products.read");
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const seller = await sellerRow(tx, ctx.tenantId);
    const priceLists = await tx.select({ id: schema.priceLists.id, name: schema.priceLists.name }).from(schema.priceLists).where(eq(schema.priceLists.tenantId, ctx.tenantId)).orderBy(schema.priceLists.name);
    const own = await tx.select().from(listings).where(eq(listings.tenantId, ctx.tenantId)).orderBy(listings.mode);
    const counts = await tx
      .select({ listingId: schema.marketplaceListingProducts.listingId, n: sql<number>`count(*)::int`, category: sql<string>`mode() within group (order by ${schema.marketplaceListingProducts.categoryCode})` })
      .from(schema.marketplaceListingProducts)
      .where(eq(schema.marketplaceListingProducts.tenantId, ctx.tenantId))
      .groupBy(schema.marketplaceListingProducts.listingId);
    // Contact details are personal data: only staff who may see customers get the request list.
    const rows = ctx.permissions.includes("customers.read")
      ? await tx.select().from(members).where(and(eq(members.tenantId, ctx.tenantId), inArray(members.status, ["requested", "active", "blocked"]))).orderBy(desc(members.createdAt)).limit(200)
      : [];
    const requests = [];
    for (const r of rows) {
      requests.push({
        id: r.id,
        resellerName: r.resellerName,
        resellerState: r.resellerState,
        resellerGstin: r.resellerGstin,
        contactName: r.contactName,
        contactEmail: r.contactEmail,
        mode: r.mode as MarketplaceMode,
        status: r.status as "requested" | "active" | "blocked",
        existingCompany: r.status === "requested" && !r.companyId ? ((await companyWithGstin(tx, ctx.tenantId, r.resellerGstin))?.name ?? null) : null,
        companyId: r.companyId,
        createdAt: r.createdAt.toISOString(),
      });
    }
    return {
      sellerId: ctx.tenantId,
      missing: await sellerMissing(tx, ctx.tenantId),
      seller: seller
        ? { displayName: seller.displayName, about: seller.about, city: seller.city, state: seller.state, status: seller.status as "pending" | "approved" | "rejected" | "suspended", reason: seller.reason, storeNumber: seller.storeNumber }
        : null,
      priceLists,
      listings: own.map((l) => ({
        id: l.id,
        priceListId: l.priceListId,
        priceListName: priceLists.find((p) => p.id === l.priceListId)?.name ?? "",
        mode: l.mode as MarketplaceMode,
        joinPolicy: l.joinPolicy as MarketplaceJoinPolicy,
        status: l.status as "published" | "unpublished",
        terms: l.terms as MarketplaceTerms,
        products: Number(counts.find((c) => c.listingId === l.id)?.n ?? 0),
        categoryCode: counts.find((c) => c.listingId === l.id)?.category ?? "other",
        syncedAt: l.syncedAt.toISOString(),
      })),
      requests,
      categories: await categories(tx),
      ...(await sellerReviews(tx, ctx.tenantId)),
      labelOrders: await sellerLabelOrders(tx, ctx.tenantId),
    };
  });
}

/** Sends the profile to Super Admin. A rejected seller who saves again goes back into the queue. */
export async function saveSellerProfile(rt: Runtime, ctx: TenantContext, input: { displayName: string; about: string; city: string; state: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "settings.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const displayName = input.displayName.trim();
    const city = input.city.trim();
    const state = input.state.trim();
    if (displayName.length < 2 || !city || !state) throw bad("Enter the business name, city and state");
    const facts = await readStoreFacts(tx, ctx.tenantId);
    const existing = await sellerRow(tx, ctx.tenantId);
    const values = { displayName, about: input.about.trim(), city, state, storeNumber: facts.storeNumber, fssaiNumber: facts.fssaiNumber, updatedAt: new Date() };
    if (!existing) await tx.insert(sellers).values({ tenantId: ctx.tenantId, ...values });
    else {
      const resubmit = existing.status === "rejected" ? { status: "pending", reason: null, submittedAt: new Date() } : {};
      await tx.update(sellers).set({ ...values, ...resubmit }).where(eq(sellers.tenantId, ctx.tenantId));
    }
    await writeAudit(tx, ctx, "marketplace.profile_saved", ctx.tenantId, { displayName });
  });
  return { ok: true };
}

export async function publishListing(
  rt: Runtime,
  ctx: TenantContext,
  input: { priceListId: string; mode: MarketplaceMode; joinPolicy: MarketplaceJoinPolicy; categoryCode: string; terms: MarketplaceTerms },
): Promise<{ id: string; products: number }> {
  assertPermission(ctx, "products.write");
  await assertB2bPlan(rt._db.db, ctx.tenantId);
  if (input.mode === "dropship" && !input.terms.courier) throw bad("Set your courier charges for dropship");
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const missing = await sellerMissing(tx, ctx.tenantId);
    if (missing.length) throw precondition(missing.join(". "));
    const seller = await sellerRow(tx, ctx.tenantId);
    if (!seller) throw precondition("Save your seller profile first");
    if (seller.status === "suspended") throw precondition("Your marketplace selling is suspended");
    const [list] = await tx.select({ id: schema.priceLists.id }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, input.priceListId))).limit(1);
    if (!list) throw notFound("Price list");
    if (!(await categories(tx)).some((c) => c.code === input.categoryCode)) throw bad("Choose a category");
    const own = await tx.select().from(listings).where(eq(listings.tenantId, ctx.tenantId));
    if (own.some((l) => l.priceListId === input.priceListId && l.mode !== input.mode)) throw bad("This price list is already published another way");
    const existing = own.find((l) => l.mode === input.mode);
    const values = { priceListId: input.priceListId, joinPolicy: input.joinPolicy, terms: input.terms, status: "published", updatedAt: new Date() };
    const [row] = existing
      ? await tx.update(listings).set(values).where(and(eq(listings.tenantId, ctx.tenantId), eq(listings.id, existing.id))).returning({ id: listings.id })
      : await tx.insert(listings).values({ tenantId: ctx.tenantId, mode: input.mode, ...values }).returning({ id: listings.id });
    if (!row) throw new Error("The listing could not be saved");
    const products = await rebuildListing(tx, ctx.tenantId, row.id, input.categoryCode);
    await writeAudit(tx, ctx, "marketplace.published", row.id, { mode: input.mode, priceListId: input.priceListId, joinPolicy: input.joinPolicy, products });
    return { id: row.id, products };
  });
}

export async function unpublishListing(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const [row] = await tx.update(listings).set({ status: "unpublished", updatedAt: new Date() }).where(and(eq(listings.tenantId, ctx.tenantId), eq(listings.id, input.id))).returning({ id: listings.id });
    if (!row) throw notFound("Listing");
    await writeAudit(tx, ctx, "marketplace.unpublished", row.id, {});
  });
  return { ok: true };
}

export async function syncListing(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ products: number }> {
  assertPermission(ctx, "products.write");
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    return { products: await rebuildListing(tx, ctx.tenantId, input.id) };
  });
}

export async function decideRequest(rt: Runtime, ctx: TenantContext, input: { id: string; decision: "approve" | "reject" | "block" }): Promise<{ ok: true }> {
  assertPermission(ctx, "customers.write");
  const answered = "Conflict: this request was already answered";
  const row = await inStore(rt, ctx.tenantId, async (tx) => {
    const [row] = await tx.select().from(members).where(and(eq(members.tenantId, ctx.tenantId), eq(members.id, input.id))).for("update").limit(1);
    if (!row) throw notFound("Request");
    if (input.decision !== "block" && row.status !== "requested") throw new Error(answered);
    if (input.decision !== "approve") {
      await tx.update(members).set({ status: input.decision === "reject" ? "rejected" : "blocked", updatedAt: new Date() }).where(and(eq(members.tenantId, ctx.tenantId), eq(members.id, row.id)));
      await writeAudit(tx, ctx, `marketplace.request_${input.decision}`, row.id, { resellerTenantId: row.resellerTenantId });
    }
    return row;
  });
  if (input.decision === "approve") {
    const done = await activateMember(rt, ctx.tenantId, row.id, (tx) => writeAudit(tx, ctx, "marketplace.request_approve", row.id, { resellerTenantId: row.resellerTenantId }));
    if (!done) throw new Error(answered);
  } else {
    // Declining also switches off an account left by an approval that failed part way.
    await deactivateMember(rt, ctx.tenantId, row.id, input.decision === "block");
  }
  return { ok: true };
}
