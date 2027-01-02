/** The buying side: search, seller profiles, joining and leaving. Every query runs as the reseller, so RLS decides. */
import { and, asc, eq, ilike, ne, notInArray, or, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { MarketplaceJoinPolicy, MarketplaceMembershipStatus, MarketplaceMode, MarketplaceTerms } from "@bs/contracts";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { escapeLikePattern } from "../media-services.ts";
import { assertMarketplaceActive, bad, categories, dbOf, inStore, notFound, precondition, readStoreFacts, resolveTenantPrimaryUrl, writeAudit, type Tx } from "./common.ts";
import { sellerReviews } from "./purchases.ts";
import { getTenantPaymentMethods } from "../admin/payment-methods.ts";
import { activateMember, companyWithGstin, deactivateMember, provisionMember } from "./provision.ts";
import { dropshipOpen, openPurchases } from "./open-items.ts";

const sellers = schema.marketplaceSellers;
const listings = schema.marketplaceListings;
const items = schema.marketplaceListingProducts;
const prices = schema.marketplaceListingPrices;
const members = schema.marketplaceMemberships;
const PAGE_SIZE = 24;

const listed = () => and(eq(listings.status, "published"), eq(sellers.status, "approved"));

export async function searchMarketplace(rt: Runtime, ctx: TenantContext, input: { mode: MarketplaceMode; category?: string | undefined; q?: string | undefined; page?: number | undefined }) {
  assertPermission(ctx, "products.read");
  const page = Math.max(1, input.page ?? 1);
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const blockedBy = (await tx.select({ id: members.tenantId }).from(members).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.status, "blocked")))).map((r) => r.id);
    const like = input.q?.trim() ? `%${escapeLikePattern(input.q.trim())}%` : null;
    const where = and(
      listed(),
      eq(listings.mode, input.mode),
      ne(listings.tenantId, ctx.tenantId),
      blockedBy.length ? notInArray(listings.tenantId, blockedBy) : undefined,
      input.category ? eq(items.categoryCode, input.category) : undefined,
      like ? or(ilike(items.title, like), ilike(sellers.displayName, like)) : undefined,
    );
    const from = () =>
      tx
        .select({
          listingId: listings.id,
          sellerId: listings.tenantId,
          sellerName: sellers.displayName,
          storeNumber: sellers.storeNumber,
          mode: listings.mode,
          joinPolicy: listings.joinPolicy,
          productId: items.id,
          title: items.title,
          imageUrl: items.imageUrl,
          categoryCode: items.categoryCode,
          inStock: items.inStock,
          fromPrice: prices.fromPrice,
          minQty: prices.minQty,
        })
        .from(items)
        .innerJoin(listings, and(eq(listings.tenantId, items.tenantId), eq(listings.id, items.listingId)))
        .innerJoin(sellers, eq(sellers.tenantId, listings.tenantId))
        .leftJoin(prices, eq(prices.listingProductId, items.id));
    const rows = await from().where(where).orderBy(asc(items.title), asc(items.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(items)
      .innerJoin(listings, and(eq(listings.tenantId, items.tenantId), eq(listings.id, items.listingId)))
      .innerJoin(sellers, eq(sellers.tenantId, listings.tenantId))
      .where(where);
    return {
      items: rows.map((r) => ({ ...r, mode: r.mode as MarketplaceMode, joinPolicy: r.joinPolicy as MarketplaceJoinPolicy, fromPrice: r.fromPrice === null ? null : Number(r.fromPrice) })),
      total: Number(count?.n ?? 0),
      page,
      pageSize: PAGE_SIZE,
      categories: await categories(tx),
    };
  });
}

async function membershipWith(tx: Tx, resellerId: string, sellerId: string) {
  const [row] = await tx.select().from(members).where(and(eq(members.resellerTenantId, resellerId), eq(members.tenantId, sellerId))).limit(1);
  return row ?? null;
}

export async function getSellerProfile(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "products.read");
  const storeUrl = await resolveTenantPrimaryUrl(dbOf(rt), input.id);
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const [seller] = await tx.select().from(sellers).where(and(eq(sellers.tenantId, input.id), eq(sellers.status, "approved"))).limit(1);
    if (!seller) throw notFound("Seller");
    const own = await tx.select().from(listings).where(and(eq(listings.tenantId, input.id), eq(listings.status, "published"))).orderBy(listings.mode);
    const rows = await tx
      .select({ listingId: items.listingId, id: items.id, title: items.title, imageUrl: items.imageUrl, inStock: items.inStock, storageDays: items.storageDays, fromPrice: prices.fromPrice, minQty: prices.minQty })
      .from(items)
      .leftJoin(prices, eq(prices.listingProductId, items.id))
      .where(eq(items.tenantId, input.id))
      .orderBy(asc(items.title))
      .limit(600);
    const membership = await membershipWith(tx, ctx.tenantId, input.id);
    return {
      sellerId: seller.tenantId,
      displayName: seller.displayName,
      about: seller.about,
      city: seller.city,
      state: seller.state,
      storeNumber: seller.storeNumber,
      memberSince: seller.submittedAt.toISOString(),
      fssaiNumber: seller.fssaiNumber,
      ...(await sellerReviews(tx, input.id)),
      listings: own.map((l) => ({
        id: l.id,
        mode: l.mode as MarketplaceMode,
        joinPolicy: l.joinPolicy as MarketplaceJoinPolicy,
        terms: l.terms as MarketplaceTerms,
        minOrderValue: l.minOrderValue,
        products: rows
          .filter((r) => r.listingId === l.id)
          .map((r) => ({ id: r.id, title: r.title, imageUrl: r.imageUrl, inStock: r.inStock, storageDays: r.storageDays, fromPrice: r.fromPrice === null ? null : Number(r.fromPrice), minQty: r.minQty })),
      })),
      membership: membership ? { status: membership.status as MarketplaceMembershipStatus, mode: membership.mode as MarketplaceMode, listingId: membership.listingId } : null,
      storeUrl: membership?.status === "active" && storeUrl ? `${storeUrl}/account/trade` : null,
    };
  });
}

export async function joinSeller(
  rt: Runtime,
  ctx: TenantContext,
  input: { sellerId: string; listingId: string; contact: { email: string; name: string } },
): Promise<{ status: MarketplaceMembershipStatus }> {
  assertPermission(ctx, "products.write");
  if (input.sellerId === ctx.tenantId) throw bad("This is your own store");
  const email = input.contact.email.trim().toLowerCase();
  if (!email) throw bad("Your account has no email address");

  const mine = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const [listing] = await tx
      .select({ id: listings.id, mode: listings.mode, joinPolicy: listings.joinPolicy, sellerState: sellers.state })
      .from(listings)
      .innerJoin(sellers, eq(sellers.tenantId, listings.tenantId))
      .where(and(listed(), eq(listings.tenantId, input.sellerId), eq(listings.id, input.listingId)))
      .limit(1);
    if (!listing) throw notFound("Listing");
    const facts = await readStoreFacts(tx, ctx.tenantId);
    if (facts.country !== "IN") throw precondition("The marketplace is for stores in India for now");
    // An unregistered store may only buy wholesale from a seller in its own state (plan section 12).
    const sameState = facts.gstState.trim().toLowerCase() === listing.sellerState.trim().toLowerCase() && facts.gstState !== "";
    if (!facts.gstin && !(listing.mode === "wholesale" && sameState)) throw precondition("Add and verify your GSTIN in Settings > GSTIN and FSSAI first");
    // Dropship customers pay online: cash on delivery is never offered for goods the seller ships.
    if (listing.mode === "dropship") {
      const online = (await getTenantPaymentMethods(tx, ctx.tenantId)).some((m) => m.provider !== "cod" && m.status === "active");
      if (!online) throw precondition("Connect an online payment gateway in Settings > Payments first");
    }
    const current = await membershipWith(tx, ctx.tenantId, input.sellerId);
    if (current && current.status === "blocked") throw precondition("This seller is not accepting your requests");
    if (current && (current.status === "active" || current.status === "requested")) {
      if (current.listingId === listing.id) return { id: current.id, status: current.status as MarketplaceMembershipStatus, listing, facts, current, done: true as const };
      throw precondition("You already buy from this seller another way. Leave that first");
    }
    return { listing, facts, current, done: false as const };
  });
  if (mine.done) {
    // A retry after a failure part way: finish setting up the account.
    if (mine.status === "active") await provisionMember(rt, input.sellerId, mine.id);
    else if (mine.listing.joinPolicy === "open") {
      // Still waiting on an open listing: either the set-up failed, or the seller has to agree to link a company.
      const linking = mine.current.createdCompany ? null : await withTenant(dbOf(rt), input.sellerId, (tx) => companyWithGstin(tx, input.sellerId, mine.facts.gstin));
      if (!linking && (await activateMember(rt, input.sellerId, mine.id))) return { status: "active" as const };
    }
    return { status: mine.status };
  }

  const { listing, facts, current } = mine;
  // Read as the seller: a company they already have with this GSTIN means they decide whether to link it.
  const known = current?.companyId ? null : await withTenant(dbOf(rt), input.sellerId, (tx) => companyWithGstin(tx, input.sellerId, facts.gstin));
  const opens = listing.joinPolicy === "open" && !known;
  const values = {
    listingId: listing.id,
    mode: listing.mode,
    status: "requested" as const,
    resellerName: facts.legalName ?? facts.name,
    resellerGstin: facts.gstin,
    resellerState: facts.gstState,
    contactName: input.contact.name.trim() || facts.name,
    contactEmail: email,
    termsAcceptedAt: new Date(),
    updatedAt: new Date(),
  };
  const id = await inStore(rt, ctx.tenantId, async (tx) => {
    const [row] = current
      ? await tx.update(members).set(values).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.id, current.id))).returning({ id: members.id })
      : await tx.insert(members).values({ tenantId: input.sellerId, resellerTenantId: ctx.tenantId, ...values }).returning({ id: members.id });
    if (!row) throw new Error("The request could not be saved");
    await writeAudit(tx, ctx, "marketplace.join", row.id, { sellerId: input.sellerId, mode: listing.mode, open: opens });
    return row.id;
  });
  const joined = opens && (await activateMember(rt, input.sellerId, id));
  return { status: joined ? ("active" as const) : ("requested" as const) };
}

export async function leaveSeller(rt: Runtime, ctx: TenantContext, input: { sellerId: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  const id = await inStore(rt, ctx.tenantId, async (tx) => {
    const current = await membershipWith(tx, ctx.tenantId, input.sellerId);
    if (!current || current.status === "blocked") throw notFound("Seller");
    if (current.status === "active" && current.mode === "dropship") {
      const open = await dropshipOpen(tx, input.sellerId, ctx.tenantId);
      const left = [
        open.parcels ? `${open.parcels} parcel(s) not finished` : "",
        open.units ? `${open.units} unit(s) still held for you (sell them, or get them back and say so under Dropship)` : "",
        open.balance > 0 ? "courier money the seller has to pay back" : open.balance < 0 ? "courier money you still owe the seller" : "",
        open.pending ? "a courier payment the seller has not answered" : "",
      ].filter(Boolean);
      if (left.length) throw precondition(`You cannot leave yet: ${left.join(", ")}`);
    }
    if (current.status === "active" && current.companyId && current.mode !== "wholesale") {
      const waiting = await withTenant(dbOf(rt), input.sellerId, (seller) => openPurchases(seller, input.sellerId, current.companyId as string, current.termsAcceptedAt));
      if (waiting.length) throw precondition(`You cannot leave yet: order ${waiting.join(", ")} is still open. Wait for it, or ask the seller to cancel or decline it`);
    }
    // Their goods are no longer shipped by the seller, so these are ordinary products again.
    const d = schema.marketplaceDropshipVariants;
    await tx.delete(d).where(and(eq(d.tenantId, ctx.tenantId), eq(d.sellerTenantId, input.sellerId)));
    await tx.update(members).set({ status: "left", updatedAt: new Date() }).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.id, current.id)));
    await writeAudit(tx, ctx, "marketplace.leave", current.id, { sellerId: input.sellerId });
    return current.id;
  });
  await deactivateMember(rt, input.sellerId, id, false);
  return { ok: true };
}

export async function listMySellers(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "products.read");
  const rows = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    return tx
      .select({ sellerId: members.tenantId, mode: members.mode, status: members.status, sellerName: sellers.displayName, storeNumber: sellers.storeNumber })
      .from(members)
      .leftJoin(sellers, eq(sellers.tenantId, members.tenantId))
      .where(and(eq(members.resellerTenantId, ctx.tenantId), notInArray(members.status, ["left", "blocked"])))
      .orderBy(asc(sellers.displayName));
  });
  const out = [];
  for (const r of rows) {
    const url = r.status === "active" ? await resolveTenantPrimaryUrl(dbOf(rt), r.sellerId) : null;
    out.push({ ...r, sellerName: r.sellerName ?? "Seller not listed right now", storeNumber: r.storeNumber ?? 0, listed: r.sellerName !== null, mode: r.mode as MarketplaceMode, status: r.status as MarketplaceMembershipStatus, storeUrl: url ? `${url}/account/trade` : null });
  }
  return out;
}
