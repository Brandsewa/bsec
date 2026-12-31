/** Super Admin approves who may sell (ADR-081). Runs on the platform service only. */
import { asc, desc, eq } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";

const sellers = schema.marketplaceSellers;
type Status = "pending" | "approved" | "rejected" | "suspended";

export async function listMarketplaceSellers(rt: Runtime, userId: string, status: Status = "pending") {
  await assertPlatformStaff(rt, userId);
  const rows = await rt._db.db
    .select({ seller: sellers, storeName: schema.tenants.name })
    .from(sellers)
    .innerJoin(schema.tenants, eq(schema.tenants.id, sellers.tenantId))
    .where(eq(sellers.status, status))
    .orderBy(asc(sellers.submittedAt))
    .limit(200);
  return rows.map(({ seller: s, storeName }) => ({ tenantId: s.tenantId, storeName, displayName: s.displayName, about: s.about, city: s.city, state: s.state, status: s.status as Status, reason: s.reason, submittedAt: s.submittedAt.toISOString() }));
}

export async function reviewMarketplaceSeller(rt: Runtime, userId: string, input: { tenantId: string; decision: "approved" | "rejected" | "suspended"; reason?: string | undefined }, meta?: AuditMeta): Promise<{ ok: true }> {
  const staff = await assertPlatformStaff(rt, userId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_admin", "reviewing marketplace sellers");
  const reason = input.reason?.trim() || null;
  if (input.decision !== "approved" && !reason) throw new Error("Bad Request: say why");
  await rt._db.db.transaction(async (tx) => {
    const [row] = await tx.select().from(sellers).where(eq(sellers.tenantId, input.tenantId)).for("update").limit(1);
    if (!row) throw new Error("Not Found: seller");
    await tx.update(sellers).set({ status: input.decision, reason: input.decision === "approved" ? null : reason, reviewedAt: new Date(), reviewedBy: userId, updatedAt: new Date() }).where(eq(sellers.tenantId, input.tenantId));
    await writePlatformAudit(tx, userId, `marketplace.seller_${input.decision}`, "marketplace_seller", input.tenantId, input.tenantId, { reason }, meta);
    await tx.insert(schema.auditLogs).values({ tenantId: input.tenantId, actorType: "platform_staff", actorId: userId, action: `marketplace.seller_${input.decision}`, targetType: "marketplace", targetId: input.tenantId, diff: { reason } });
  });
  return { ok: true };
}

export async function listMarketplaceReviews(rt: Runtime, userId: string) {
  await assertPlatformStaff(rt, userId);
  const r = schema.marketplaceReviews;
  const rows = await rt._db.db
    .select({ review: r, sellerName: schema.tenants.name })
    .from(r)
    .innerJoin(schema.tenants, eq(schema.tenants.id, r.tenantId))
    .orderBy(desc(r.createdAt))
    .limit(200);
  return rows.map(({ review: v, sellerName }) => ({ id: v.id, sellerName, resellerName: v.resellerName, rating: v.rating, body: v.body, reply: v.reply, hidden: v.hidden, createdAt: v.createdAt.toISOString() }));
}

export async function setMarketplaceReviewHidden(rt: Runtime, userId: string, input: { id: string; hidden: boolean }, meta?: AuditMeta): Promise<{ ok: true }> {
  const staff = await assertPlatformStaff(rt, userId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_admin", "moderating marketplace reviews");
  await rt._db.db.transaction(async (tx) => {
    const r = schema.marketplaceReviews;
    const [row] = await tx.update(r).set({ hidden: input.hidden }).where(eq(r.id, input.id)).returning({ tenantId: r.tenantId });
    if (!row) throw new Error("Not Found: review");
    await writePlatformAudit(tx, userId, input.hidden ? "marketplace.review_hidden" : "marketplace.review_shown", "marketplace_review", input.id, row.tenantId, {}, meta);
  });
  return { ok: true };
}
