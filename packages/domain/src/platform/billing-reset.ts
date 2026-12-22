import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";
import { dropGatewaySubscription, type SubscriptionBillingProvider } from "../saas/billing.ts";
import { tierForPlan } from "../saas/plan-tiers.ts";
import { PAUSED_FOR_PLAN_SUFFIX } from "../saas/trial-lapse.ts";

/**
 * "Reset billing" (owner request 2026-12-22): puts chosen stores back to a fresh trial on their current plan, to clear the
 * irregularities left by earlier billing changes before live payments. For each store: the gateway subscription is cancelled at
 * once, running promotions are ended, the subscription becomes "trialing" with no dunning flags, and a store paused only for want
 * of a plan reopens. Products, orders and invoices are untouched. A store that is free for life is left alone unless asked for.
 */

export const BILLING_RESET_PHRASE = "RESET BILLING";

export interface BillingResetStore {
  tenantId: string;
  name: string;
  slug: string;
  storeStatus: string;
  planCode: string | null;
  subscriptionStatus: string | null;
  periodEnd: string | null;
  /** Null when there is no gateway subscription. */
  payment: "approved" | "unapproved" | null;
  promotion: string | null;
  lifetimeFree: boolean;
}

export interface BillingResetResult {
  reset: number;
  failed: Array<{ tenantId: string; name: string; error: string }>;
}

async function assertOwner(rt: Runtime, staffUserId: string): Promise<void> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_owner", "resetting billing");
}

async function latestSubscription(db: Db, tenantId: string) {
  const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)).orderBy(desc(schema.subscriptions.createdAt)).limit(1);
  return sub;
}

async function storeRows(db: Db): Promise<BillingResetStore[]> {
  const tenants = await db
    .select({ id: schema.tenants.id, name: schema.tenants.name, slug: schema.tenants.slug, status: schema.tenants.status })
    .from(schema.tenants)
    .where(and(eq(schema.tenants.kind, "store"), sql`${schema.tenants.status} NOT IN ('deleted', 'deletion_requested')`))
    .orderBy(schema.tenants.createdAt);
  if (tenants.length === 0) return [];
  const ids = tenants.map((t) => t.id);
  const plans = new Map((await db.select({ id: schema.plans.id, code: schema.plans.code }).from(schema.plans)).map((p) => [p.id, p.code]));
  const grants = await db.select().from(schema.tenantPromotions).where(and(inArray(schema.tenantPromotions.tenantId, ids), eq(schema.tenantPromotions.status, "active")));
  const byTenant = new Map(grants.map((g) => [g.tenantId, g]));
  const out: BillingResetStore[] = [];
  for (const t of tenants) {
    const sub = await latestSubscription(db, t.id);
    const grant = byTenant.get(t.id);
    out.push({
      tenantId: t.id,
      name: t.name,
      slug: String(t.slug),
      storeStatus: t.status,
      planCode: sub?.planId ? (plans.get(sub.planId) ?? null) : null,
      subscriptionStatus: sub?.status ?? null,
      periodEnd: sub?.currentPeriodEnd?.toISOString() ?? null,
      payment: sub?.providerSubscriptionId ? (sub.authorizedAt || sub.status === "active" ? "approved" : "unapproved") : null,
      promotion: grant ? (grant.promotionCode ?? grant.kind.replaceAll("_", " ")) : null,
      lifetimeFree: grant?.kind === "lifetime_free",
    });
  }
  return out;
}

export async function previewBillingReset(rt: Runtime, staffUserId: string): Promise<{ phrase: string; stores: BillingResetStore[] }> {
  await assertOwner(rt, staffUserId);
  return { phrase: BILLING_RESET_PHRASE, stores: await storeRows(rt._db.db) };
}

export async function runBillingReset(
  rt: Runtime,
  staffUserId: string,
  input: { tenantIds: string[]; days: number; phrase: string; includeLifetime?: boolean | undefined },
  meta?: AuditMeta,
  deps: { provider?: SubscriptionBillingProvider } = {},
): Promise<BillingResetResult> {
  await assertOwner(rt, staffUserId);
  if (input.phrase !== BILLING_RESET_PHRASE) throw new Error(`Bad Request: type ${BILLING_RESET_PHRASE} to confirm`);
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 365) throw new Error("Bad Request: the trial must be 1 to 365 days");
  const wanted = new Set(input.tenantIds);
  const stores = (await storeRows(rt._db.db)).filter((s) => wanted.has(s.tenantId));
  if (stores.length === 0) throw new Error("Bad Request: choose at least one store");

  // The run is recorded before anything is touched (payments are cancelled outside the database): no record, no reset.
  await writePlatformAudit(rt._db.db, staffUserId, "billing.reset", "platform", "billing", null, { days: input.days, stores: stores.map((s) => s.slug) }, meta);

  const result: BillingResetResult = { reset: 0, failed: [] };
  // One store at a time: a gateway that refuses one cancellation must not stop the others.
  for (const store of stores) {
    try {
      if (store.lifetimeFree && !input.includeLifetime) throw new Error("Free for life: left as it is");
      if (!store.subscriptionStatus) throw new Error("This store has no subscription record");
      const cancelled = await dropGatewaySubscription(rt, store.tenantId, { force: true, provider: deps.provider });
      await rt._db.db.transaction(async (tx) => {
        const [sub] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, store.tenantId)).orderBy(desc(schema.subscriptions.createdAt)).for("update").limit(1);
        if (!sub) throw new Error("This store has no subscription record");
        const now = new Date();
        const end = new Date(now.getTime() + input.days * 24 * 60 * 60 * 1000);
        const ended = await tx
          .update(schema.tenantPromotions)
          .set({ status: "cancelled", endedAt: now })
          .where(and(eq(schema.tenantPromotions.tenantId, store.tenantId), eq(schema.tenantPromotions.status, "active")))
          .returning({ id: schema.tenantPromotions.id });
        await tx
          .update(schema.subscriptions)
          .set({
            status: "trialing",
            provider: sub.provider === "comped" || sub.provider === "manual" ? "razorpay" : sub.provider,
            providerSubscriptionId: null,
            queuedProviderSubscriptionId: null,
            authorizedAt: null,
            cancelAt: null,
            introPricePaise: null,
            introEndsAt: null,
            introNextPlanCode: null,
            currentPeriodStart: now,
            currentPeriodEnd: end,
            paymentRequired: false,
            pastDueSince: null,
            dunningStage: 0,
            updatedAt: now,
          })
          .where(eq(schema.subscriptions.id, sub.id));
        const tier = tierForPlan(store.planCode);
        await tx.insert(schema.tenantSizeTiers).values({ tenantId: store.tenantId, tier }).onConflictDoUpdate({ target: schema.tenantSizeTiers.tenantId, set: { tier, updatedAt: now } });
        const [tenant] = await tx.select({ status: schema.tenants.status, reason: schema.tenants.suspendedReason }).from(schema.tenants).where(eq(schema.tenants.id, store.tenantId)).for("update").limit(1);
        const reopen = tenant?.status === "suspended" && Boolean(tenant.reason?.endsWith(PAUSED_FOR_PLAN_SUFFIX));
        await tx
          .update(schema.tenants)
          .set({ trialEndsAt: end, ...(reopen ? { status: "active", suspendedReason: null } : {}), updatedAt: now })
          .where(eq(schema.tenants.id, store.tenantId));
        await writePlatformAudit(tx, staffUserId, "billing.store_reset", "tenant", store.tenantId, store.tenantId, {
          days: input.days,
          trialEndsAt: end.toISOString(),
          previousStatus: sub.status,
          previousPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
          promotionsEnded: ended.length,
          subscriptionCancelled: cancelled,
          reopened: reopen,
        }, meta);
      });
      result.reset += 1;
    } catch (err) {
      result.failed.push({ tenantId: store.tenantId, name: store.name, error: (err instanceof Error ? err.message : String(err)).replace(/^(Bad Request|Conflict): /, "") });
    }
  }
  return result;
}
