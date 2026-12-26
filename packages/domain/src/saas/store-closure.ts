import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { verifyPassword } from "@bs/auth";
import { schema, withTenant, type Db } from "@bs/db";
import { saasDb, type Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { invalidateHostCache } from "../host-resolver.ts";
import { clearStorefrontAccessCache } from "../storefront/access-cache.ts";
import { checkRateLimit } from "../system/rate-limit.ts";
import { assertCanTransitionTenant } from "../system/tenant-lifecycle.ts";
import { cancelTenantSubscription, dropGatewaySubscription, type SubscriptionBillingProvider } from "./billing.ts";
import { PAUSED_FOR_PLAN_SUFFIX } from "./trial-lapse.ts";

/**
 * A merchant closes their own store (ADR-075).
 *
 * The store moves to status `closed`: shoppers get a neutral "store closed" page (503, not indexed), there is no checkout, no feeds
 * and no marketing e-mail, and staff see only the closed screen and billing. Nothing is deleted. The data is kept for at least 90
 * days; the owner can reactivate on any day while it exists, and deletion is only ever a manual Super Admin action.
 *
 * The writes go through the self-service role (app_saas), like signup and plan payment: the tenant runtime cannot write `tenants`.
 * Every function takes the store from `ctx`, never from input.
 */

export const CLOSURE_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export const CLOSURE_REASON_CODES = ["not_selling", "moving_platform", "too_expensive", "missing_features", "temporary_break", "other"] as const;
export type ClosureReasonCode = (typeof CLOSURE_REASON_CODES)[number];

export interface ClosureBlocker {
  kind: "failed_charge" | "unpaid_invoice" | "payment_processing";
  description: string;
  /** Minor units (paise or cents); null when the amount is not known yet. */
  amountMinor: number | null;
  currency: string;
}

export interface ClosureWarnings {
  openOrders: number;
  unpaidRefunds: number;
  shipmentsInProgress: number;
}

export interface StoreClosureView {
  storeName: string;
  /** Set while the store is closed. */
  closure: { closedAt: string; retainUntil: string } | null;
  /** Only filled for the store owner; other staff see the dates only. */
  isOwner: boolean;
  blockers: ClosureBlocker[];
  warnings: ClosureWarnings;
  /** While closed: the plan lapsed, so it must be chosen and paid before reactivating. */
  needsPlan: boolean;
  /** False for an owner who only signs in with Google or an e-mail code: they set a password before closing. */
  hasPassword: boolean;
  retentionDays: number;
}

type Sub = typeof schema.subscriptions.$inferSelect;

async function latestSub(db: Db, tenantId: string): Promise<Sub | undefined> {
  const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)).orderBy(desc(schema.subscriptions.createdAt)).limit(1);
  return sub;
}

function ownerUserId(ctx: TenantContext, what: string): string {
  // Support sessions and staff without the owner role can never close or reopen a store.
  if (!ctx.roles.includes("store_owner") || ctx.actor.type !== "staff") throw new Error(`Forbidden: Only the store owner can ${what}.`);
  return ctx.actor.userId;
}

async function openClosure(db: Db, tenantId: string) {
  const [row] = await db
    .select()
    .from(schema.tenantClosures)
    .where(and(eq(schema.tenantClosures.tenantId, tenantId), isNull(schema.tenantClosures.reactivatedAt)))
    .limit(1);
  return row;
}

/** What is still owed to the platform. Closing is refused while this is not empty. */
async function closureBlockers(db: Db, tenantId: string): Promise<ClosureBlocker[]> {
  const blockers: ClosureBlocker[] = [];
  const [tenant] = await db.select({ country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  const international = Boolean(tenant?.country && tenant.country !== "IN");
  const currency = international ? "USD" : "INR";
  const sub = await latestSub(db, tenantId);

  // A paid plan whose renewal failed. A trial that ended with nothing paid (paymentRequired) owes nothing.
  if (sub?.status === "past_due" && !sub.paymentRequired) {
    const [plan] = sub.planId ? await db.select().from(schema.plans).where(eq(schema.plans.id, sub.planId)).limit(1) : [];
    const yearly = sub.interval === "yearly";
    const amount = !plan
      ? null
      : international
        ? Number((yearly ? plan.priceYearlyUsdCents : plan.priceMonthlyUsdCents) ?? 0) || null
        : yearly
          ? plan.priceYearlyPaise
          : plan.priceMonthlyPaise;
    blockers.push({ kind: "failed_charge", description: `Plan renewal that did not go through${plan ? ` (${plan.name}, ${sub.interval})` : ""}`, amountMinor: amount, currency });
  }

  const unpaid = await db
    .select({ number: schema.platformInvoices.number, amount: schema.platformInvoices.amountPaise, currency: schema.platformInvoices.currency })
    .from(schema.platformInvoices)
    .where(and(eq(schema.platformInvoices.tenantId, tenantId), eq(schema.platformInvoices.status, "issued")));
  for (const inv of unpaid) blockers.push({ kind: "unpaid_invoice", description: `Invoice ${inv.number}`, amountMinor: inv.amount, currency: inv.currency });

  // A payment the merchant approved whose charge has not been confirmed yet.
  if (sub?.pendingPlanId && sub.authorizedAt && ["pending", "cancelled"].includes(sub.status)) {
    blockers.push({ kind: "payment_processing", description: "A plan payment that is still being processed. Try again in a few minutes", amountMinor: null, currency });
  }
  return blockers;
}

/** Things the owner should finish first. They warn; they never block. */
async function closureWarnings(db: Db, tenantId: string): Promise<ClosureWarnings> {
  return withTenant(db, tenantId, async (tx) => {
    const one = async (q: ReturnType<typeof sql>) => Number((await tx.execute<{ n: string }>(q)).rows[0]?.n ?? 0);
    return {
      openOrders: await one(sql`SELECT count(*)::text AS n FROM orders WHERE tenant_id = ${tenantId} AND status <> 'cancelled' AND fulfillment_status NOT IN ('fulfilled', 'delivered', 'rto', 'rto_delivered') AND archived_at IS NULL`),
      unpaidRefunds: await one(sql`SELECT count(*)::text AS n FROM refunds WHERE tenant_id = ${tenantId} AND status NOT IN ('completed', 'processed', 'failed', 'cancelled', 'rejected')`),
      shipmentsInProgress: await one(sql`SELECT count(*)::text AS n FROM fulfillments WHERE tenant_id = ${tenantId} AND status NOT IN ('delivered', 'cancelled', 'rto_delivered', 'failed')`),
    };
  });
}

/** True when the plan lapsed, so reactivating needs a plan first. A store with no subscription, a free or comped one never lapses. */
async function planLapsed(db: Db, tenantId: string, now: Date): Promise<boolean> {
  const sub = await latestSub(db, tenantId);
  if (!sub || sub.provider === "comped") return false;
  const [free] = await db
    .select({ id: schema.tenantPromotions.id })
    .from(schema.tenantPromotions)
    .where(
      and(
        eq(schema.tenantPromotions.tenantId, tenantId),
        eq(schema.tenantPromotions.status, "active"),
        sql`${schema.tenantPromotions.kind} IN ('lifetime_free', 'free_months')`,
        sql`(${schema.tenantPromotions.kind} = 'lifetime_free' OR ${schema.tenantPromotions.endsAt} > ${now.toISOString()})`,
      ),
    )
    .limit(1);
  if (free) return false;
  if (sub.status === "active") return Boolean(sub.cancelAt && sub.cancelAt <= now);
  if (sub.status === "trialing") return Boolean(sub.currentPeriodEnd && sub.currentPeriodEnd <= now && !sub.authorizedAt);
  return true;
}

async function passwordHashOf(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ password: schema.accounts.password })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.providerId, "credential")))
    .limit(1);
  return row?.password ?? null;
}

export async function getStoreClosure(rt: Runtime, ctx: TenantContext, now: Date = new Date()): Promise<StoreClosureView> {
  assertPermission(ctx, "settings.read");
  const db = saasDb(rt);
  const [tenant] = await db.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
  if (!tenant) throw new Error("Not Found: store");
  const open = await openClosure(db, ctx.tenantId);
  const isOwner = ctx.roles.includes("store_owner") && ctx.actor.type === "staff";
  const closure = open ? { closedAt: open.closedAt.toISOString(), retainUntil: open.retainUntil.toISOString() } : null;
  const none = { openOrders: 0, unpaidRefunds: 0, shipmentsInProgress: 0 };
  if (!isOwner || ctx.actor.type !== "staff") {
    return { storeName: tenant.name, closure, isOwner: false, blockers: [], warnings: none, needsPlan: false, hasPassword: false, retentionDays: CLOSURE_RETENTION_DAYS };
  }
  return {
    storeName: tenant.name,
    closure,
    isOwner,
    blockers: closure ? [] : await closureBlockers(db, ctx.tenantId),
    warnings: closure ? none : await closureWarnings(db, ctx.tenantId),
    needsPlan: closure ? await planLapsed(db, ctx.tenantId, now) : false,
    hasPassword: Boolean(await passwordHashOf(db, ctx.actor.userId)),
    retentionDays: CLOSURE_RETENTION_DAYS,
  };
}

const blockedMessage = (blockers: ClosureBlocker[]) =>
  `Conflict: Pay what is owed before closing the store (${blockers.map((b) => b.description).join("; ")}). Open Settings, Plan and billing.`;

/**
 * Stops future plan charges. A charging subscription ends at the end of the paid period, so a store reactivated within it keeps what
 * was paid for; one that never charged is cancelled at once. If the gateway refuses, the store is not closed.
 */
async function stopPlanCharges(rt: Runtime, tenantId: string, provider?: SubscriptionBillingProvider): Promise<void> {
  const sub = await latestSub(saasDb(rt), tenantId);
  if (!sub?.providerSubscriptionId || sub.cancelAt) return;
  try {
    if (sub.status === "active" || sub.authorizedAt) await cancelTenantSubscription(rt, tenantId, provider);
    else await dropGatewaySubscription(rt, tenantId, { force: true, provider });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Already over at the gateway: nothing can be charged any more.
    if (/not cancellable in (cancelled|completed|expired) status|already (been )?cancelled|does not exist/i.test(message)) return;
    throw new Error(`Bad Request: Your automatic plan payment could not be stopped, so the store was not closed (${message}). Please try again or contact support.`, { cause: err });
  }
}

export interface CloseStoreInput {
  confirmName: string;
  password: string;
  reasonCode: ClosureReasonCode;
  reason?: string | undefined;
}

export async function closeStore(
  rt: Runtime,
  ctx: TenantContext,
  input: CloseStoreInput,
  opts: { billingProvider?: SubscriptionBillingProvider | undefined; now?: Date | undefined } = {},
): Promise<{ closedAt: string; retainUntil: string }> {
  // "settings.read" survives a read-only store; the owner check is what actually guards this.
  assertPermission(ctx, "settings.read");
  const userId = ownerUserId(ctx, "close the store");
  const db = saasDb(rt);
  const now = opts.now ?? new Date();
  if (!CLOSURE_REASON_CODES.includes(input.reasonCode)) throw new Error("Bad Request: Choose a reason.");

  const [tenant] = await db.select({ name: schema.tenants.name, status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
  if (!tenant) throw new Error("Not Found: Store not found.");
  if (tenant.status === "closed") throw new Error("Conflict: This store is already closed.");
  if (input.confirmName.trim() !== tenant.name.trim()) throw new Error(`Bad Request: Type the store name "${tenant.name}" to confirm.`);

  // Step-up: the account password again (ADR-049), rate limited so an open session cannot be used to guess it.
  const limit = await checkRateLimit(db, { key: `staff:close-store:${userId}`, limit: 5, windowSeconds: 900 });
  if (!limit.allowed) throw new Error(`Bad Request: Too many tries. Please wait ${Math.ceil(limit.retryAfter / 60)} minutes and try again.`);
  const hash = await passwordHashOf(db, userId);
  if (!hash) throw new Error('Bad Request: Set a password first (use "Forgot password" on the sign-in page), then close the store.');
  if (!(await verifyPassword({ hash, password: input.password }))) throw new Error("Bad Request: Your password is not right.");

  const owed = await closureBlockers(db, ctx.tenantId);
  if (owed.length > 0) throw new Error(blockedMessage(owed));
  assertCanTransitionTenant(tenant.status, "closed");
  await stopPlanCharges(rt, ctx.tenantId, opts.billingProvider);

  const retainUntil = new Date(now.getTime() + CLOSURE_RETENTION_DAYS * DAY_MS);
  const reason = input.reason?.trim().slice(0, 1000) || null;
  await withTenant(db, ctx.tenantId, async (tx) => {
    const [locked] = await tx.select({ status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).for("update").limit(1);
    if (!locked) throw new Error("Not Found: Store not found.");
    if (locked.status === "closed") throw new Error("Conflict: This store is already closed.");
    assertCanTransitionTenant(locked.status, "closed");
    // A charge may have failed while we were talking to the gateway.
    const still = await closureBlockers(tx, ctx.tenantId);
    if (still.length > 0) throw new Error(blockedMessage(still));

    await tx.update(schema.tenants).set({ status: "closed", updatedAt: now }).where(eq(schema.tenants.id, ctx.tenantId));
    await tx.insert(schema.tenantClosures).values({ tenantId: ctx.tenantId, closedBy: userId, reasonCode: input.reasonCode, reason, previousStatus: locked.status, closedAt: now, retainUntil });
    const detail = { reasonCode: input.reasonCode, reason, previousStatus: locked.status, retainUntil: retainUntil.toISOString() };
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: userId,
      action: "store.closed",
      targetType: "tenant",
      targetId: ctx.tenantId,
      diff: { status: { before: locked.status, after: "closed" }, ...detail },
    });
    await tx.insert(schema.platformAuditLogs).values({ actorUserId: userId, actorType: "store_owner", action: "tenant.closed_by_owner", targetType: "tenant", targetId: ctx.tenantId, tenantId: ctx.tenantId, diff: detail });
  });
  await refreshAfterStatusChange(rt, ctx);
  return { closedAt: now.toISOString(), retainUntil: retainUntil.toISOString() };
}

export async function reactivateStore(rt: Runtime, ctx: TenantContext, now: Date = new Date()): Promise<{ status: string }> {
  assertPermission(ctx, "settings.read");
  const userId = ownerUserId(ctx, "reactivate the store");
  const db = saasDb(rt);
  const status = await withTenant(db, ctx.tenantId, async (tx) => {
    const [tenant] = await tx.select({ status: schema.tenants.status, suspendedReason: schema.tenants.suspendedReason }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).for("update").limit(1);
    if (!tenant) throw new Error("Not Found: Store not found.");
    // Anything else (including a store queued for deletion) is not the owner's to reopen.
    if (tenant.status !== "closed") throw new Error("Conflict: This store is not closed.");
    const closure = await openClosure(tx, ctx.tenantId);
    if (!closure) throw new Error("Conflict: This store has no closure to undo. Please contact support.");
    if (await planLapsed(tx, ctx.tenantId, now)) throw new Error("Conflict: Your plan has ended. Choose a plan and pay, then reactivate the store.");

    // A store paused only for want of a plan opens once it has one; a suspension by staff stays.
    const restored = closure.previousStatus === "suspended" && tenant.suspendedReason?.endsWith(PAUSED_FOR_PLAN_SUFFIX) ? "active" : closure.previousStatus;
    assertCanTransitionTenant("closed", restored);
    await tx
      .update(schema.tenants)
      .set({ status: restored, ...(restored === "active" ? { suspendedReason: null } : {}), updatedAt: now })
      .where(eq(schema.tenants.id, ctx.tenantId));
    await tx.update(schema.tenantClosures).set({ reactivatedAt: now, reactivatedBy: userId }).where(eq(schema.tenantClosures.id, closure.id));
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: userId,
      action: "store.reactivated",
      targetType: "tenant",
      targetId: ctx.tenantId,
      diff: { status: { before: "closed", after: restored } },
    });
    await tx.insert(schema.platformAuditLogs).values({ actorUserId: userId, actorType: "store_owner", action: "tenant.reactivated_by_owner", targetType: "tenant", targetId: ctx.tenantId, tenantId: ctx.tenantId, diff: { status: restored } });
    return restored;
  });
  await refreshAfterStatusChange(rt, ctx);
  return { status };
}

/** The storefront gate caches host and status reads for a short time; drop them here, other processes follow within a minute. */
async function refreshAfterStatusChange(rt: Runtime, ctx: TenantContext): Promise<void> {
  invalidateHostCache();
  clearStorefrontAccessCache(ctx.tenantId);
  await invalidateCache(rt, ctx, { type: "store_or_seo_updated" });
}

/** Staff actions that change a store's status refuse a store its owner closed: only the owner reopens it (ADR-075). */
export function assertNotClosedByOwner(status: string): void {
  if (status === "closed") throw new Error("Conflict: The owner closed this store. Only the owner can reopen it.");
}
