/**
 * Work done inside the seller's store when a reseller joins or leaves (ADR-081): the B2B company, its buyer and its price
 * list. Runs as the seller, in the seller's own transaction, and is safe to run again.
 */
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { addContact, saveCompany } from "../b2b/companies.ts";
import { dbOf, fullAdvanceTermId, precondition, type Tx } from "./common.ts";

const sellerContext = (tenantId: string): TenantContext => ({
  tenantId,
  storeStatus: "live",
  actor: { type: "system" },
  roles: [],
  permissions: ["customers.read", "customers.write"],
  requestId: crypto.randomUUID(),
});

export async function companyWithGstin(tx: Tx, tenantId: string, gstin: string | null) {
  if (!gstin) return null;
  const c = schema.b2bCompanies;
  const [row] = await tx.select({ id: c.id, name: c.name }).from(c).where(and(eq(c.tenantId, tenantId), eq(c.gstin, gstin))).limit(1);
  return row ?? null;
}

/** Sets up the account. Also run for a request that is still waiting, so it is only called joined once this has worked. */
export async function provisionMember(rt: Runtime, sellerId: string, membershipId: string): Promise<void> {
  const m = schema.marketplaceMemberships;
  const db = dbOf(rt);
  const found = await withTenant(db, sellerId, async (tx) => {
    const [membership] = await tx.select().from(m).where(and(eq(m.tenantId, sellerId), eq(m.id, membershipId))).limit(1);
    if (!membership || (membership.status !== "active" && membership.status !== "requested")) return null;
    const l = schema.marketplaceListings;
    const [listing] = await tx.select().from(l).where(and(eq(l.tenantId, sellerId), eq(l.id, membership.listingId))).limit(1);
    if (!listing) return null;
    return {
      membership,
      listing,
      termId: await fullAdvanceTermId(tx, sellerId),
      existing: membership.companyId ? null : await companyWithGstin(tx, sellerId, membership.resellerGstin),
    };
  });
  if (!found) return;
  const { membership, listing, termId, existing } = found;
  const ctx = sellerContext(sellerId);

  let companyId = membership.companyId;
  let created = membership.createdCompany;
  if (!companyId && existing) {
    // The seller approved linking: the company keeps its own price list and terms.
    companyId = existing.id;
    created = false;
  } else {
    if (!termId) throw precondition("This seller has no full advance payment term");
    // New, or one we created earlier that is being switched back on with this list.
    if (!companyId || created) {
      const saved = await saveCompany(rt, ctx, {
        ...(companyId ? { id: companyId } : {}),
        name: membership.resellerName,
        gstin: membership.resellerGstin,
        status: "active",
        priceListId: listing.priceListId,
        termId,
        shippingAddress: null,
        billingAddress: null,
        note: "Joined through the marketplace",
      });
      companyId = saved.id;
      created = true;
    }
  }

  await withTenant(db, sellerId, (tx) => tx.update(m).set({ companyId, createdCompany: created, updatedAt: new Date() }).where(and(eq(m.tenantId, sellerId), eq(m.id, membershipId))));
  await addContact(rt, ctx, { companyId, email: membership.contactEmail, name: membership.contactName }).catch((e: unknown) => {
    if (!(e instanceof Error) || !e.message.includes("already a contact")) throw e;
  });
}

/**
 * Turns a waiting request into a membership: the account first, the status last. A failure part way leaves the request
 * waiting, to be answered again. False when it was no longer waiting, for example withdrawn in the meantime.
 */
export async function activateMember(rt: Runtime, sellerId: string, membershipId: string, audit?: (tx: Tx) => Promise<void>): Promise<boolean> {
  await provisionMember(rt, sellerId, membershipId);
  const done = await withTenant(dbOf(rt), sellerId, async (tx) => {
    const m = schema.marketplaceMemberships;
    const [row] = await tx.update(m).set({ status: "active", updatedAt: new Date() }).where(and(eq(m.tenantId, sellerId), eq(m.id, membershipId), eq(m.status, "requested"))).returning({ id: m.id });
    if (row) await audit?.(tx);
    return Boolean(row);
  });
  if (!done) await deactivateMember(rt, sellerId, membershipId, false);
  return done;
}

/** Switches off the company the marketplace created (or any company, when the seller blocks). */
export async function deactivateMember(rt: Runtime, sellerId: string, membershipId: string, blocked: boolean): Promise<void> {
  await withTenant(dbOf(rt), sellerId, async (tx) => {
    const m = schema.marketplaceMemberships;
    const [membership] = await tx.select().from(m).where(and(eq(m.tenantId, sellerId), eq(m.id, membershipId))).limit(1);
    if (!membership?.companyId || (!membership.createdCompany && !blocked)) return;
    const c = schema.b2bCompanies;
    await tx.update(c).set({ status: "inactive", updatedAt: new Date() }).where(and(eq(c.tenantId, sellerId), eq(c.id, membership.companyId)));
    await tx.insert(schema.auditLogs).values({ tenantId: sellerId, actorType: "system", actorId: null, action: "b2b.company_updated", targetType: "b2b_company", targetId: membership.companyId, diff: { status: "inactive", marketplace: blocked ? "blocked" : "left" } });
  });
}
