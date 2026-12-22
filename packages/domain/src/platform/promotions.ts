import { assertStoreTenants } from "./platform-site.ts";
import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";
import { LAPSED_TRIAL_TIER, tierForPlan } from "../saas/plan-tiers.ts";
import { PAUSED_FOR_PLAN_SUFFIX } from "../saas/trial-lapse.ts";
import { cancelTenantSubscription, dropGatewaySubscription, type SubscriptionBillingProvider } from "../saas/billing.ts";
import { loadTrialPolicy } from "./billing-settings.ts";
import {
  addMonths,
  isValidTerm,
  LIFETIME_ENDS_AT,
  LIFETIME_PLACEHOLDER_MONTHS,
  normalizePromoCode,
  promotionProblem,
  quoteTerm,
  type PromotionKind,
  type PromotionTerms,
  type TermQuote,
} from "../saas/promotion-math.ts";

/**
 * Promotions and free periods (ADR-035, owner decisions 2026-10-17): only the platform owner creates promotions and
 * grants them; a promotion lasts at most 12 months; one active promotion per store; stores keep the promotion if they
 * change plan. Billing itself is not live yet, so a grant records what the store was promised and when it ends; the
 * quote shows what a prepaid term costs. When a free period ends without the store having paid, it is suspended until
 * a plan is chosen.
 *
 * Lifecycle of a promotion (owner request 2026-12-21, ADR-035 addendum): while nobody has used it, it can be edited freely; once
 * a store has used it, its terms are frozen (the stores were promised those terms) and it can only be switched off. A promotion
 * is archived before it can be deleted; a deleted promotion keeps its code on the grants it produced.
 *
 * A free period (free months, or 100% off) replaces the trial: the store's trial runs until the period ends, then the usual grace
 * period and pause apply if it has not set up payment (owner request 2026-12-22).
 *
 * "Lifetime free" (kind `lifetime_free`) never ends: granting it moves the store's subscription to "comped" (active, no period
 * end, nothing charged) and ending the grant puts the store back in the lapsed-trial state (grace period, then paused).
 */

export interface PromotionView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  kind: PromotionKind;
  percentOff: number | null;
  durationMonths: number;
  appliesToPlanCodes: string[];
  maxRedemptions: number | null;
  redeemedCount: number;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  /** Razorpay Dashboard offer ids for a percent-off promotion, per mode. */
  razorpayOfferIdTest: string | null;
  razorpayOfferIdLive: string | null;
  /** When it was moved to the Archive tab; null while it is in the main list. */
  archivedAt: string | null;
  createdAt: string;
}

type PromotionRow = typeof schema.promotions.$inferSelect;

function toView(r: PromotionRow): PromotionView {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    kind: r.kind as PromotionKind,
    percentOff: r.percentOff,
    durationMonths: r.durationMonths,
    appliesToPlanCodes: r.appliesToPlanCodes,
    maxRedemptions: r.maxRedemptions,
    redeemedCount: r.redeemedCount,
    validFrom: r.validFrom ? r.validFrom.toISOString() : null,
    validUntil: r.validUntil ? r.validUntil.toISOString() : null,
    isActive: r.isActive,
    razorpayOfferIdTest: r.razorpayOfferIdTest,
    razorpayOfferIdLive: r.razorpayOfferIdLive,
    archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}

function offerId(value: string | null | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  if (!/^offer_[A-Za-z0-9]{14}$/.test(v)) throw new Error("Bad Request: a Razorpay offer ID looks like offer_ followed by 14 letters and numbers");
  return v;
}

/** What is stored for the chosen kind: a lifetime promotion has no percentage and a placeholder length. */
function normalizedTerms(kind: PromotionKind, percentOff: number | null | undefined, durationMonths: number): { percentOff: number | null; durationMonths: number } {
  if (kind === "lifetime_free") return { percentOff: null, durationMonths: LIFETIME_PLACEHOLDER_MONTHS };
  return { percentOff: kind === "percent_off" ? (percentOff ?? null) : null, durationMonths };
}

async function assertOwner(rt: Runtime, staffUserId: string, action: string): Promise<void> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_owner", action);
}

export async function listPromotions(rt: Runtime, staffUserId: string): Promise<PromotionView[]> {
  await assertPlatformStaff(rt, staffUserId);
  const rows = await rt._db.db.select().from(schema.promotions).orderBy(desc(schema.promotions.createdAt));
  return rows.map(toView);
}

export interface CreatePromotionInput {
  code: string;
  name: string;
  description?: string | null | undefined;
  kind: PromotionKind;
  percentOff?: number | null | undefined;
  durationMonths: number;
  appliesToPlanCodes?: string[] | undefined;
  maxRedemptions?: number | null | undefined;
  validFrom?: string | null | undefined;
  validUntil?: string | null | undefined;
  razorpayOfferIdTest?: string | null | undefined;
  razorpayOfferIdLive?: string | null | undefined;
}

function parseDate(value: string | null | undefined, label: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Bad Request: ${label} is not a valid date`);
  return d;
}

export async function createPromotion(rt: Runtime, staffUserId: string, input: CreatePromotionInput, meta?: AuditMeta): Promise<PromotionView> {
  await assertOwner(rt, staffUserId, "creating promotions");
  const code = normalizePromoCode(input.code);
  const name = input.name.trim();
  if (!name || name.length > 80) throw new Error("Bad Request: give the promotion a name of up to 80 characters");
  const problem = promotionProblem({ kind: input.kind, percentOff: input.percentOff, durationMonths: input.durationMonths });
  if (problem) throw new Error(`Bad Request: ${problem}`);
  const terms = normalizedTerms(input.kind, input.percentOff, input.durationMonths);
  if (input.maxRedemptions != null && (!Number.isInteger(input.maxRedemptions) || input.maxRedemptions < 1)) throw new Error("Bad Request: the redemption limit must be 1 or more");
  const validFrom = parseDate(input.validFrom, "the start date");
  const validUntil = parseDate(input.validUntil, "the end date");
  if (validFrom && validUntil && validUntil <= validFrom) throw new Error("Bad Request: the end date must be after the start date");

  return rt._db.db.transaction(async (tx) => {
    const [dup] = await tx.select({ id: schema.promotions.id }).from(schema.promotions).where(eq(schema.promotions.code, code)).limit(1);
    if (dup) throw new Error(`Conflict: the promo code ${code} already exists`);
    const [row] = await tx
      .insert(schema.promotions)
      .values({
        code,
        name,
        description: input.description?.trim() || null,
        kind: input.kind,
        percentOff: terms.percentOff,
        durationMonths: terms.durationMonths,
        appliesToPlanCodes: (input.appliesToPlanCodes ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean),
        maxRedemptions: input.maxRedemptions ?? null,
        validFrom,
        validUntil,
        razorpayOfferIdTest: input.kind === "percent_off" ? offerId(input.razorpayOfferIdTest) : null,
        razorpayOfferIdLive: input.kind === "percent_off" ? offerId(input.razorpayOfferIdLive) : null,
        createdBy: staffUserId,
      })
      .returning();
    if (!row) throw new Error("Failed to create the promotion");
    await writePlatformAudit(tx, staffUserId, "promotion.created", "promotion", row.id, null, { code, kind: row.kind, durationMonths: row.durationMonths, percentOff: row.percentOff }, meta);
    return toView(row);
  });
}

export interface UpdatePromotionInput {
  id: string;
  /** Terms (code, kind, percent, length) can only change while nobody has used the promotion. */
  code?: string | undefined;
  kind?: PromotionKind | undefined;
  percentOff?: number | null | undefined;
  durationMonths?: number | undefined;
  name?: string | undefined;
  description?: string | null | undefined;
  appliesToPlanCodes?: string[] | undefined;
  maxRedemptions?: number | null | undefined;
  validFrom?: string | null | undefined;
  validUntil?: string | null | undefined;
  isActive?: boolean | undefined;
  /** Payment set-up, not a term: may be added or corrected even after stores have used the promotion. */
  razorpayOfferIdTest?: string | null | undefined;
  razorpayOfferIdLive?: string | null | undefined;
}

/** Whether any store has used this promotion (a code redemption or a grant from the store's Billing tab). */
async function promotionIsUsed(tx: Db, p: PromotionRow): Promise<boolean> {
  if (p.redeemedCount > 0) return true;
  const [grant] = await tx.select({ id: schema.tenantPromotions.id }).from(schema.tenantPromotions).where(eq(schema.tenantPromotions.promotionId, p.id)).limit(1);
  return Boolean(grant);
}

/**
 * Edits a promotion. Unused: everything may change, terms included. Used: nothing may change except switching it on or off,
 * because stores were promised those terms; the owner archives and deletes it and creates a new one instead. An archived
 * promotion cannot be changed until it is restored.
 */
export async function updatePromotion(rt: Runtime, staffUserId: string, input: UpdatePromotionInput, meta?: AuditMeta): Promise<PromotionView> {
  await assertOwner(rt, staffUserId, "changing promotions");
  return rt._db.db.transaction(async (tx) => {
    const [existing] = await tx.select().from(schema.promotions).where(eq(schema.promotions.id, input.id)).for("update").limit(1);
    if (!existing) throw new Error("Not Found: promotion not found");

    const setUpKeys = ["razorpayOfferIdTest", "razorpayOfferIdLive"];
    const given = Object.keys(input).filter((k) => k !== "id" && k !== "isActive" && input[k as keyof UpdatePromotionInput] !== undefined);
    const contentKeys = given.filter((k) => !setUpKeys.includes(k));
    if (existing.archivedAt && (given.length > 0 || input.isActive)) throw new Error("Conflict: this promotion is archived. Restore it first");
    const used = await promotionIsUsed(tx, existing);
    if (used && contentKeys.length > 0) {
      throw new Error("Conflict: stores have already used this promotion, so it can no longer be edited. Switch it off, or archive and delete it and create a new one");
    }

    const patch: Partial<typeof schema.promotions.$inferInsert> = { updatedAt: new Date() };
    if (input.code !== undefined) {
      const code = normalizePromoCode(input.code);
      if (code !== existing.code) {
        const [dup] = await tx.select({ id: schema.promotions.id }).from(schema.promotions).where(eq(schema.promotions.code, code)).limit(1);
        if (dup) throw new Error(`Conflict: the promo code ${code} already exists`);
        patch.code = code;
      }
    }
    if (input.kind !== undefined || input.percentOff !== undefined || input.durationMonths !== undefined) {
      const kind = input.kind ?? (existing.kind as PromotionKind);
      const percentOff = input.percentOff !== undefined ? input.percentOff : existing.percentOff;
      const durationMonths = input.durationMonths ?? existing.durationMonths;
      const problem = promotionProblem({ kind, percentOff, durationMonths });
      if (problem) throw new Error(`Bad Request: ${problem}`);
      const terms = normalizedTerms(kind, percentOff, durationMonths);
      patch.kind = kind;
      patch.percentOff = terms.percentOff;
      patch.durationMonths = terms.durationMonths;
    }
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name || name.length > 80) throw new Error("Bad Request: give the promotion a name of up to 80 characters");
      patch.name = name;
    }
    if (input.description !== undefined) patch.description = input.description?.trim() || null;
    if (input.appliesToPlanCodes !== undefined) patch.appliesToPlanCodes = input.appliesToPlanCodes.map((c) => c.trim().toLowerCase()).filter(Boolean);
    if (input.maxRedemptions !== undefined) {
      if (input.maxRedemptions !== null && (!Number.isInteger(input.maxRedemptions) || input.maxRedemptions < Math.max(1, existing.redeemedCount))) {
        throw new Error("Bad Request: the redemption limit cannot be below the number already redeemed");
      }
      patch.maxRedemptions = input.maxRedemptions;
    }
    const validFrom = input.validFrom !== undefined ? parseDate(input.validFrom, "the start date") : existing.validFrom;
    const validUntil = input.validUntil !== undefined ? parseDate(input.validUntil, "the end date") : existing.validUntil;
    if (validFrom && validUntil && validUntil <= validFrom) throw new Error("Bad Request: the end date must be after the start date");
    if (input.validFrom !== undefined) patch.validFrom = validFrom;
    if (input.validUntil !== undefined) patch.validUntil = validUntil;
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    if (input.razorpayOfferIdTest !== undefined) patch.razorpayOfferIdTest = offerId(input.razorpayOfferIdTest);
    if (input.razorpayOfferIdLive !== undefined) patch.razorpayOfferIdLive = offerId(input.razorpayOfferIdLive);

    const [row] = await tx.update(schema.promotions).set(patch).where(eq(schema.promotions.id, input.id)).returning();
    if (!row) throw new Error("Not Found: promotion not found");
    await writePlatformAudit(tx, staffUserId, "promotion.updated", "promotion", row.id, null, { code: row.code, previousCode: existing.code, changed: Object.keys(input).filter((k) => k !== "id") }, meta);
    return toView(row);
  });
}

/** Moves a promotion to the Archive tab (and switches it off), or restores it, still switched off. */
export async function setPromotionArchived(rt: Runtime, staffUserId: string, input: { id: string; archived: boolean }, meta?: AuditMeta): Promise<PromotionView> {
  await assertOwner(rt, staffUserId, input.archived ? "archiving promotions" : "restoring promotions");
  return rt._db.db.transaction(async (tx) => {
    const [existing] = await tx.select().from(schema.promotions).where(eq(schema.promotions.id, input.id)).for("update").limit(1);
    if (!existing) throw new Error("Not Found: promotion not found");
    if (input.archived === Boolean(existing.archivedAt)) return toView(existing);
    const [row] = await tx
      .update(schema.promotions)
      .set(input.archived ? { archivedAt: new Date(), isActive: false, updatedAt: new Date() } : { archivedAt: null, updatedAt: new Date() })
      .where(eq(schema.promotions.id, input.id))
      .returning();
    if (!row) throw new Error("Not Found: promotion not found");
    await writePlatformAudit(tx, staffUserId, input.archived ? "promotion.archived" : "promotion.restored", "promotion", row.id, null, { code: row.code }, meta);
    return toView(row);
  });
}

/**
 * Deletes an archived promotion for good. Refused while a store is still on it (cancel that grant first). Grants it produced
 * stay, with their terms and the code they were granted under.
 */
export async function deletePromotion(rt: Runtime, staffUserId: string, input: { id: string }, meta?: AuditMeta): Promise<{ ok: true }> {
  await assertOwner(rt, staffUserId, "deleting promotions");
  return rt._db.db.transaction(async (tx) => {
    const [existing] = await tx.select().from(schema.promotions).where(eq(schema.promotions.id, input.id)).for("update").limit(1);
    if (!existing) throw new Error("Not Found: promotion not found");
    if (!existing.archivedAt) throw new Error("Conflict: archive the promotion before deleting it");
    const [live] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.tenantPromotions)
      .where(and(eq(schema.tenantPromotions.promotionId, existing.id), eq(schema.tenantPromotions.status, "active")));
    if ((live?.n ?? 0) > 0) throw new Error(`Conflict: ${live?.n} store${live?.n === 1 ? " is" : "s are"} still on this promotion. Cancel ${live?.n === 1 ? "its" : "their"} grant first`);
    // The code is stored on each grant at grant time; make sure older rows have it before the link is cleared.
    await tx.update(schema.tenantPromotions).set({ promotionCode: existing.code }).where(and(eq(schema.tenantPromotions.promotionId, existing.id), sql`${schema.tenantPromotions.promotionCode} IS NULL`));
    await tx.delete(schema.promotions).where(eq(schema.promotions.id, existing.id));
    await writePlatformAudit(tx, staffUserId, "promotion.deleted", "promotion", existing.id, null, { code: existing.code, kind: existing.kind, redeemedCount: existing.redeemedCount }, meta);
    return { ok: true as const };
  });
}

export interface TenantPromotionView {
  id: string;
  promotionId: string | null;
  promotionCode: string | null;
  kind: PromotionKind;
  percentOff: number | null;
  durationMonths: number;
  planCode: string | null;
  termMonths: number;
  source: "code" | "staff";
  note: string | null;
  status: "active" | "ended" | "cancelled";
  startsAt: string;
  endsAt: string;
}

export async function listTenantPromotions(rt: Runtime, staffUserId: string, tenantId: string): Promise<TenantPromotionView[]> {
  await assertPlatformStaff(rt, staffUserId);
  const rows = await rt._db.db
    .select({ tp: schema.tenantPromotions, code: schema.promotions.code })
    .from(schema.tenantPromotions)
    .leftJoin(schema.promotions, eq(schema.promotions.id, schema.tenantPromotions.promotionId))
    .where(eq(schema.tenantPromotions.tenantId, tenantId))
    .orderBy(desc(schema.tenantPromotions.createdAt));
  return rows.map(({ tp, code }) => ({
    id: tp.id,
    promotionId: tp.promotionId,
    promotionCode: tp.promotionCode ?? code,
    kind: tp.kind as PromotionKind,
    percentOff: tp.percentOff,
    durationMonths: tp.durationMonths,
    planCode: tp.planCode,
    termMonths: tp.termMonths,
    source: tp.source as "code" | "staff",
    note: tp.note,
    status: tp.status as "active" | "ended" | "cancelled",
    startsAt: tp.startsAt.toISOString(),
    endsAt: tp.endsAt.toISOString(),
  }));
}

export interface PromotionStoreView {
  grantId: string;
  tenantId: string;
  storeName: string;
  slug: string;
  planCode: string | null;
  source: "code" | "staff";
  status: "active" | "ended" | "cancelled";
  startsAt: string;
  /** Null for lifetime free, which never ends. */
  endsAt: string | null;
}

/** The stores that received this promotion, active ones first, for the "In use" tab. Any staff can read. */
export async function listPromotionStores(rt: Runtime, staffUserId: string, promotionId: string): Promise<PromotionStoreView[]> {
  await assertPlatformStaff(rt, staffUserId);
  const rows = await rt._db.db
    .select({ tp: schema.tenantPromotions, name: schema.tenants.name, slug: schema.tenants.slug })
    .from(schema.tenantPromotions)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.tenantPromotions.tenantId))
    .where(eq(schema.tenantPromotions.promotionId, promotionId))
    .orderBy(desc(schema.tenantPromotions.createdAt));
  const views = rows.map(({ tp, name, slug }): PromotionStoreView => ({
    grantId: tp.id,
    tenantId: tp.tenantId,
    storeName: name,
    slug: String(slug),
    planCode: tp.planCode,
    source: tp.source as "code" | "staff",
    status: tp.status as PromotionStoreView["status"],
    startsAt: tp.startsAt.toISOString(),
    endsAt: tp.kind === "lifetime_free" ? null : tp.endsAt.toISOString(),
  }));
  return [...views.filter((v) => v.status === "active"), ...views.filter((v) => v.status !== "active")];
}

/** Whether a promotion can be redeemed with its code right now for this plan. Throws a plain message when it cannot. */
export function assertPromotionRedeemable(p: PromotionRow, planCode: string | null, now: Date): void {
  if (p.archivedAt) throw new Error("Bad Request: this promo code is not valid");
  if (!p.isActive) throw new Error("Bad Request: this promo code is not active");
  if (p.validFrom && now < p.validFrom) throw new Error("Bad Request: this promo code is not valid yet");
  if (p.validUntil && now > p.validUntil) throw new Error("Bad Request: this promo code has expired");
  if (p.maxRedemptions != null && p.redeemedCount >= p.maxRedemptions) throw new Error("Bad Request: this promo code has been fully redeemed");
  if (p.appliesToPlanCodes.length > 0 && (!planCode || !p.appliesToPlanCodes.includes(planCode.toLowerCase()))) {
    throw new Error("Bad Request: this promo code does not apply to the chosen plan");
  }
}

interface GrantArgs {
  tenantId: string;
  terms: PromotionTerms;
  promotion: PromotionRow | null;
  planCode: string | null;
  termMonths: number;
  source: "code" | "staff";
  note?: string | null | undefined;
  grantedBy?: string | undefined;
  now: Date;
}

async function insertGrant(tx: Db, a: GrantArgs) {
  const [active] = await tx
    .select({ id: schema.tenantPromotions.id })
    .from(schema.tenantPromotions)
    .where(and(eq(schema.tenantPromotions.tenantId, a.tenantId), eq(schema.tenantPromotions.status, "active")))
    .limit(1);
  if (active) throw new Error("Conflict: this store already has an active promotion. Cancel it before granting another");

  const [row] = await tx
    .insert(schema.tenantPromotions)
    .values({
      tenantId: a.tenantId,
      promotionId: a.promotion?.id ?? null,
      promotionCode: a.promotion?.code ?? null,
      kind: a.terms.kind,
      percentOff: a.terms.kind === "percent_off" ? (a.terms.percentOff ?? null) : null,
      durationMonths: a.terms.durationMonths,
      planCode: a.planCode,
      termMonths: a.termMonths,
      source: a.source,
      note: a.note?.trim() || null,
      startsAt: a.now,
      endsAt: a.terms.kind === "lifetime_free" ? LIFETIME_ENDS_AT : addMonths(a.now, a.terms.durationMonths),
      grantedBy: a.grantedBy ?? null,
    })
    .returning();
  if (!row) throw new Error("Failed to grant the promotion");
  const changed = a.terms.kind === "lifetime_free" ? await compSubscription(tx, a.tenantId) : isFree(a.terms) ? await startFreePeriod(tx, a.tenantId, row.endsAt) : false;
  if (changed) {
    await tx.update(schema.tenantPromotions).set({ compedSubscription: true }).where(eq(schema.tenantPromotions.id, row.id));
    row.compedSubscription = true;
  }
  if (a.promotion) {
    await tx.update(schema.promotions).set({ redeemedCount: sql`${schema.promotions.redeemedCount} + 1`, updatedAt: sql`now()` }).where(eq(schema.promotions.id, a.promotion.id));
  }
  return row;
}

async function latestSubscription(tx: Db, tenantId: string) {
  const [sub] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)).orderBy(desc(schema.subscriptions.createdAt)).for("update").limit(1);
  return sub;
}

/** Reopens a store that was paused only for want of a plan. */
async function reopenIfPausedForPlan(tx: Db, tenantId: string): Promise<void> {
  const [tenant] = await tx.select({ status: schema.tenants.status, suspendedReason: schema.tenants.suspendedReason }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).for("update").limit(1);
  if (tenant?.status === "suspended" && tenant.suspendedReason?.endsWith(PAUSED_FOR_PLAN_SUFFIX)) {
    await tx.update(schema.tenants).set({ status: "active", suspendedReason: null, updatedAt: sql`now()` }).where(eq(schema.tenants.id, tenantId));
  }
}

async function setSizeTier(tx: Db, tenantId: string, tier: ReturnType<typeof tierForPlan>): Promise<void> {
  await tx.insert(schema.tenantSizeTiers).values({ tenantId, tier }).onConflictDoUpdate({ target: schema.tenantSizeTiers.tenantId, set: { tier, updatedAt: new Date() } });
}

async function setTierForPlanId(tx: Db, tenantId: string, planId: string | null): Promise<void> {
  if (!planId) return;
  const [plan] = await tx.select({ code: schema.plans.code }).from(schema.plans).where(eq(schema.plans.id, planId)).limit(1);
  await setSizeTier(tx, tenantId, tierForPlan(plan?.code));
}

/**
 * Lifetime free: the store's subscription becomes "comped" (active, no period end, nothing charged), on its plan's full tier, and a
 * store paused only for want of a plan is reopened. Returns whether the subscription was changed (false when it was already free,
 * or the store has no subscription). A store with an approved gateway subscription is refused: it would keep being charged, so
 * the caller cancels it first.
 */
async function compSubscription(tx: Db, tenantId: string): Promise<boolean> {
  const sub = await latestSubscription(tx, tenantId);
  if (!sub) return false;
  if (sub.providerSubscriptionId && (sub.authorizedAt || sub.status === "active")) {
    throw new Error("Conflict: this store pays through a payment subscription. Cancel that subscription first, then grant lifetime free");
  }
  await reopenIfPausedForPlan(tx, tenantId);
  if (sub.provider === "comped" && sub.status === "active" && !sub.currentPeriodEnd) return false;
  await tx
    .update(schema.subscriptions)
    .set({ status: "active", provider: "comped", providerSubscriptionId: null, currentPeriodEnd: null, cancelAt: null, paymentRequired: false, pastDueSince: null, dunningStage: 0, updatedAt: new Date() })
    .where(eq(schema.subscriptions.id, sub.id));
  await setTierForPlanId(tx, tenantId, sub.planId);
  return true;
}

/** Undoes `compSubscription` when a lifetime grant ends: the store is in the lapsed-trial state (grace period, then paused until a plan is paid). */
async function uncompSubscription(tx: Db, tenantId: string): Promise<void> {
  const sub = await latestSubscription(tx, tenantId);
  if (!sub || sub.provider !== "comped" || sub.providerSubscriptionId) return;
  await tx
    .update(schema.subscriptions)
    .set({ status: "past_due", provider: "razorpay", currentPeriodEnd: new Date(), paymentRequired: true, pastDueSince: new Date(), dunningStage: 0, updatedAt: new Date() })
    .where(eq(schema.subscriptions.id, sub.id));
  await setSizeTier(tx, tenantId, LAPSED_TRIAL_TIER);
}

/** A free period replaces the trial: the store is "trialing" until the period ends. Stores already paying are left alone. */
async function startFreePeriod(tx: Db, tenantId: string, endsAt: Date): Promise<boolean> {
  const sub = await latestSubscription(tx, tenantId);
  if (!sub || sub.status === "active" || (sub.providerSubscriptionId && sub.authorizedAt)) return false;
  await reopenIfPausedForPlan(tx, tenantId);
  const end = sub.status === "trialing" && sub.currentPeriodEnd && sub.currentPeriodEnd > endsAt ? sub.currentPeriodEnd : endsAt;
  await tx
    .update(schema.subscriptions)
    .set({ status: "trialing", currentPeriodEnd: end, paymentRequired: false, pastDueSince: null, dunningStage: 0, updatedAt: new Date() })
    .where(eq(schema.subscriptions.id, sub.id));
  await setTierForPlanId(tx, tenantId, sub.planId);
  return true;
}

/** A cancelled free period gives back what was left of the normal trial, if anything; otherwise the trial sweep lapses the store. */
async function stopFreePeriod(tx: Db, tenantId: string, endsAt: Date): Promise<void> {
  const sub = await latestSubscription(tx, tenantId);
  if (!sub || sub.status !== "trialing" || sub.currentPeriodEnd?.getTime() !== endsAt.getTime()) return;
  const days = (await loadTrialPolicy(tx)).effectiveDays;
  const trialEnd = new Date((sub.currentPeriodStart ?? sub.createdAt).getTime() + days * 24 * 60 * 60 * 1000);
  const now = new Date();
  await tx.update(schema.subscriptions).set({ currentPeriodEnd: trialEnd > now ? trialEnd : now, updatedAt: now }).where(eq(schema.subscriptions.id, sub.id));
}

/** Whether the terms make the store pay nothing for a while (or ever). */
function isFree(terms: { kind: PromotionKind; percentOff?: number | null | undefined }): boolean {
  return terms.kind !== "percent_off" || terms.percentOff === 100;
}

async function currentPlanCode(tx: Db, tenantId: string): Promise<string | null> {
  const res = await tx.execute<{ code: string }>(sql`
    SELECT p.code FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.tenant_id = ${tenantId} AND s.status IN ('active', 'trialing', 'past_due')
     ORDER BY s.created_at DESC LIMIT 1
  `);
  return res.rows[0]?.code ?? null;
}

export interface GrantPromotionInput {
  tenantId: string;
  /** An existing promotion... */
  promotionId?: string | undefined;
  /** ...or custom terms (for example a free year for a partner). Exactly one of the two. */
  custom?: { kind: PromotionKind; percentOff?: number | null | undefined; durationMonths: number } | undefined;
  termMonths: number;
  note?: string | undefined;
  /** For free terms on a store with automatic payment set up: cancel that subscription first. */
  cancelSubscription?: boolean | undefined;
}

/** Platform owner only: gives a store a promotion or a free period. Capped at 12 months; one active promotion per store. */
export async function grantPromotion(rt: Runtime, staffUserId: string, input: GrantPromotionInput, meta?: AuditMeta, now: Date = new Date(), deps: { provider?: SubscriptionBillingProvider } = {}): Promise<TenantPromotionView> {
  await assertOwner(rt, staffUserId, "granting promotions");
  if ((input.promotionId ? 1 : 0) + (input.custom ? 1 : 0) !== 1) throw new Error("Bad Request: choose a promotion or enter custom terms, not both");
  if (!isValidTerm(input.termMonths)) throw new Error("Bad Request: choose a term of 6, 12 or 36 months");
  await assertStoreTenants(rt._db.db, [input.tenantId]);

  // Free terms must not leave a gateway subscription behind that would keep charging. This talks to the gateway, so it happens
  // before the transaction. One the owner never approved is dropped silently; an approved one needs `cancelSubscription`.
  const chosen = input.promotionId ? (await rt._db.db.select().from(schema.promotions).where(eq(schema.promotions.id, input.promotionId)).limit(1))[0] : undefined;
  const wanted = input.custom ?? (chosen?.isActive && !chosen.archivedAt ? { kind: chosen.kind as PromotionKind, percentOff: chosen.percentOff } : undefined);
  const [running] = await rt._db.db.select({ id: schema.tenantPromotions.id }).from(schema.tenantPromotions).where(and(eq(schema.tenantPromotions.tenantId, input.tenantId), eq(schema.tenantPromotions.status, "active"))).limit(1);
  let cancelled = false;
  if (wanted && !running && isFree(wanted)) cancelled = await dropGatewaySubscription(rt, input.tenantId, { force: Boolean(input.cancelSubscription), provider: deps.provider });

  const id = await rt._db.db.transaction(async (tx) => {
    const [tenant] = await tx.select({ id: schema.tenants.id, status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, input.tenantId)).for("update").limit(1);
    if (!tenant) throw new Error("Not Found: store not found");
    if (["deleted", "deletion_requested"].includes(tenant.status)) throw new Error("Conflict: this store is being deleted");

    let promotion: PromotionRow | null = null;
    let terms: PromotionTerms;
    if (input.promotionId) {
      const [p] = await tx.select().from(schema.promotions).where(eq(schema.promotions.id, input.promotionId)).for("update").limit(1);
      if (!p) throw new Error("Not Found: promotion not found");
      if (p.archivedAt) throw new Error("Bad Request: this promotion is archived");
      if (!p.isActive) throw new Error("Bad Request: this promotion is not active");
      promotion = p;
      terms = { kind: p.kind as PromotionKind, percentOff: p.percentOff, durationMonths: p.durationMonths };
    } else {
      terms = input.custom as PromotionTerms;
      const problem = promotionProblem(terms);
      if (problem) throw new Error(`Bad Request: ${problem}`);
      if (terms.kind === "lifetime_free") terms = { kind: "lifetime_free", percentOff: null, durationMonths: LIFETIME_PLACEHOLDER_MONTHS };
    }

    const grant = await insertGrant(tx, {
      tenantId: input.tenantId,
      terms,
      promotion,
      planCode: await currentPlanCode(tx, input.tenantId),
      termMonths: input.termMonths,
      source: "staff",
      note: input.note,
      grantedBy: staffUserId,
      now,
    });
    await writePlatformAudit(tx, staffUserId, "promotion.granted", "tenant", input.tenantId, input.tenantId, {
      grantId: grant.id,
      promotionCode: promotion?.code ?? null,
      kind: terms.kind,
      percentOff: terms.percentOff ?? null,
      durationMonths: terms.durationMonths,
      termMonths: input.termMonths,
      endsAt: grant.endsAt.toISOString(),
      subscriptionCancelled: cancelled,
    }, meta);
    return grant.id;
  });

  const [view] = (await listTenantPromotions(rt, staffUserId, input.tenantId)).filter((g) => g.id === id);
  if (!view) throw new Error("Failed to read the promotion back");
  return view;
}

/** Platform owner only: stops an active promotion early. The store goes back to list price; nothing is suspended. */
export async function cancelTenantPromotion(rt: Runtime, staffUserId: string, input: { id: string; reason?: string | undefined }, meta?: AuditMeta): Promise<{ ok: true }> {
  await assertOwner(rt, staffUserId, "cancelling promotions");
  return rt._db.db.transaction(async (tx) => {
    const [grant] = await tx.select().from(schema.tenantPromotions).where(eq(schema.tenantPromotions.id, input.id)).for("update").limit(1);
    if (!grant) throw new Error("Not Found: promotion grant not found");
    if (grant.status !== "active") throw new Error("Conflict: this promotion is no longer active");
    await tx.update(schema.tenantPromotions).set({ status: "cancelled", endedAt: new Date() }).where(eq(schema.tenantPromotions.id, input.id));
    if (grant.compedSubscription) {
      if (grant.kind === "lifetime_free") await uncompSubscription(tx, grant.tenantId);
      else await stopFreePeriod(tx, grant.tenantId, grant.endsAt);
    }
    await writePlatformAudit(tx, staffUserId, "promotion.cancelled", "tenant", grant.tenantId, grant.tenantId, { grantId: grant.id, reason: input.reason ?? null, subscriptionChanged: grant.compedSubscription }, meta);
    return { ok: true as const };
  });
}

export interface TenantSubscriptionState {
  status: string | null;
  gateway: string | null;
  /** A gateway subscription exists (approved or not). */
  hasSubscription: boolean;
  /** The owner approved it, or it is already charging. */
  approved: boolean;
  cancelAt: string | null;
}

/** What Super Admin shows about a store's payment subscription. Any staff can read; no gateway ids are returned. */
export async function getTenantSubscriptionState(rt: Runtime, staffUserId: string, tenantId: string): Promise<TenantSubscriptionState> {
  await assertPlatformStaff(rt, staffUserId);
  const [sub] = await rt._db.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)).orderBy(desc(schema.subscriptions.createdAt)).limit(1);
  return {
    status: sub?.status ?? null,
    gateway: sub?.providerSubscriptionId ? sub.provider : null,
    hasSubscription: Boolean(sub?.providerSubscriptionId),
    approved: Boolean(sub?.providerSubscriptionId && (sub.authorizedAt || sub.status === "active")),
    cancelAt: sub?.cancelAt?.toISOString() ?? null,
  };
}

/** Platform owner only: stops a store's automatic payment (at the end of the paid period when it is already charging). */
export async function cancelStoreSubscription(rt: Runtime, staffUserId: string, tenantId: string, meta?: AuditMeta, deps: { provider?: SubscriptionBillingProvider } = {}): Promise<{ cancelAt: string | null }> {
  await assertOwner(rt, staffUserId, "cancelling a store's subscription");
  await assertStoreTenants(rt._db.db, [tenantId]);
  // Recorded before the gateway call: what staff asked for must be on file even if the provider fails half way.
  await writePlatformAudit(rt._db.db, staffUserId, "billing.subscription_cancel_requested_by_staff", "tenant", tenantId, tenantId, {}, meta);
  const res = await cancelTenantSubscription(rt, tenantId, deps.provider);
  return { cancelAt: res.cancelAt?.toISOString() ?? null };
}

/**
 * A store owner applies a code after signup (Plan and billing). The same code works once per store. A free code cannot be added
 * on top of an approved subscription, and a discount only comes off a first payment. A store not yet paying may pick the plan
 * the code is for. Runs inside the caller's transaction.
 */
export async function redeemStorePromoInTx(tx: Db, input: { tenantId: string; code: string; planCode?: string | null | undefined; now?: Date | undefined }): Promise<string> {
  const [p] = await tx.select().from(schema.promotions).where(eq(schema.promotions.code, normalizePromoCode(input.code))).limit(1);
  if (!p) throw new Error("Bad Request: this promo code is not valid");
  const [again] = await tx
    .select({ id: schema.tenantPromotions.id })
    .from(schema.tenantPromotions)
    .where(and(eq(schema.tenantPromotions.tenantId, input.tenantId), eq(schema.tenantPromotions.promotionId, p.id)))
    .limit(1);
  if (again) throw new Error("Bad Request: this store has already used this promo code");

  const sub = await latestSubscription(tx, input.tenantId);
  const terms = { kind: p.kind as PromotionKind, percentOff: p.percentOff };
  if (isFree(terms) && sub?.providerSubscriptionId && (sub.authorizedAt || sub.status === "active")) {
    throw new Error("Bad Request: cancel your current subscription first, then apply this code");
  }
  if (!isFree(terms)) {
    const [paid] = await tx.select({ id: schema.platformInvoices.id }).from(schema.platformInvoices).where(and(eq(schema.platformInvoices.tenantId, input.tenantId), sql`${schema.platformInvoices.amountPaise} > 0`)).limit(1);
    if (paid) throw new Error("Bad Request: a discount code applies to the first payment only");
  }

  let planCode = await currentPlanCode(tx, input.tenantId);
  const wanted = input.planCode?.toLowerCase();
  if (wanted && wanted !== planCode && sub && sub.status !== "active") {
    const [plan] = await tx.select({ id: schema.plans.id }).from(schema.plans).where(and(eq(schema.plans.code, wanted), eq(schema.plans.isPublic, true))).limit(1);
    if (!plan) throw new Error("Bad Request: choose a plan from the list");
    assertPromotionRedeemable(p, wanted, input.now ?? new Date());
    await tx.update(schema.subscriptions).set({ planId: plan.id, updatedAt: new Date() }).where(eq(schema.subscriptions.id, sub.id));
    if (sub.status === "trialing") await setSizeTier(tx, input.tenantId, tierForPlan(wanted));
    planCode = wanted;
  }
  return redeemPromoCodeInTx(tx, { tenantId: input.tenantId, code: input.code, planCode, ...(input.now ? { now: input.now } : {}) });
}

/**
 * Redeems a promo code for a store being created (signup or staff provisioning). Runs inside the caller's transaction so
 * a bad code stops the signup before anything is created. Returns the grant id.
 */
export async function redeemPromoCodeInTx(
  tx: Db,
  input: { tenantId: string; code: string; planCode: string | null; termMonths?: number | undefined; now?: Date | undefined },
): Promise<string> {
  const code = normalizePromoCode(input.code);
  const now = input.now ?? new Date();
  const [p] = await tx.select().from(schema.promotions).where(eq(schema.promotions.code, code)).for("update").limit(1);
  if (!p) throw new Error("Bad Request: this promo code is not valid");
  assertPromotionRedeemable(p, input.planCode, now);
  const grant = await insertGrant(tx, {
    tenantId: input.tenantId,
    terms: { kind: p.kind as PromotionKind, percentOff: p.percentOff, durationMonths: p.durationMonths },
    promotion: p,
    planCode: input.planCode,
    termMonths: input.termMonths ?? 12,
    source: "code",
    now,
  });
  await tx.insert(schema.platformAuditLogs).values({
    actorType: "system",
    action: "promotion.redeemed",
    targetType: "tenant",
    targetId: input.tenantId,
    tenantId: input.tenantId,
    diff: { grantId: grant.id, code, kind: p.kind, durationMonths: p.durationMonths },
  });
  return grant.id;
}

export interface QuoteInput {
  planCode: string;
  termMonths: number;
  promotionId?: string | undefined;
  custom?: { kind: PromotionKind; percentOff?: number | null | undefined; durationMonths: number } | undefined;
}

/** What a prepaid term costs for a plan, with or without a promotion. A preview for staff: billing is not live yet. */
export async function quotePromotionTerm(rt: Runtime, staffUserId: string, input: QuoteInput): Promise<TermQuote & { planName: string; monthlyPricePaise: number }> {
  await assertPlatformStaff(rt, staffUserId);
  const [plan] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, input.planCode.toLowerCase())).limit(1);
  if (!plan) throw new Error("Not Found: plan not found");
  let promotion: PromotionTerms | null = null;
  if (input.promotionId) {
    const [p] = await rt._db.db.select().from(schema.promotions).where(eq(schema.promotions.id, input.promotionId)).limit(1);
    if (!p) throw new Error("Not Found: promotion not found");
    promotion = { kind: p.kind as PromotionKind, percentOff: p.percentOff, durationMonths: p.durationMonths };
  } else if (input.custom) {
    promotion = input.custom;
  }
  const quote = quoteTerm({ monthlyPricePaise: Number(plan.priceMonthlyPaise), termMonths: input.termMonths, promotion });
  return { ...quote, planName: plan.name, monthlyPricePaise: Number(plan.priceMonthlyPaise) };
}

/**
 * Ends promotions whose time is up (run on a timer by the platform service). A free period that ends while the store has not
 * started paying puts it in the lapsed-trial state: the owner is asked to choose a plan, and the trial-lapse sweep pauses the
 * store after the grace period. A discount simply returns to list price. Every change is audited.
 */
export async function endDuePromotions(rt: Runtime, now: Date = new Date(), limit = 100): Promise<{ ended: number; lapsed: number }> {
  const due = await rt._db.db
    .select({ id: schema.tenantPromotions.id })
    .from(schema.tenantPromotions)
    .where(and(eq(schema.tenantPromotions.status, "active"), lte(schema.tenantPromotions.endsAt, now)))
    .orderBy(asc(schema.tenantPromotions.endsAt))
    .limit(limit);

  let ended = 0;
  let lapsed = 0;
  for (const { id } of due) {
    await rt._db.db.transaction(async (tx) => {
      const [grant] = await tx.select().from(schema.tenantPromotions).where(eq(schema.tenantPromotions.id, id)).for("update").limit(1);
      if (!grant || grant.status !== "active") return;

      await tx.update(schema.tenantPromotions).set({ status: "ended", endedAt: now }).where(eq(schema.tenantPromotions.id, id));
      ended += 1;

      let didLapse = false;
      if (grant.kind === "free_months") {
        const sub = await latestSubscription(tx, grant.tenantId);
        const running = sub && ["active", "trialing"].includes(sub.status);
        // A trial that still has time left runs out on its own (the trial sweep).
        const trialLeft = sub?.status === "trialing" && sub.currentPeriodEnd && sub.currentPeriodEnd > now;
        if (sub && running && !sub.providerSubscriptionId && !trialLeft) {
          await tx
            .update(schema.subscriptions)
            .set({ status: "past_due", paymentRequired: true, pastDueSince: now, dunningStage: 0, updatedAt: now })
            .where(eq(schema.subscriptions.id, sub.id));
          await setSizeTier(tx, grant.tenantId, LAPSED_TRIAL_TIER);
          didLapse = true;
          lapsed += 1;
        }
      }
      await tx.insert(schema.platformAuditLogs).values({
        actorType: "system",
        action: "promotion.ended",
        targetType: "tenant",
        targetId: grant.tenantId,
        tenantId: grant.tenantId,
        diff: { grantId: grant.id, kind: grant.kind, lapsed: didLapse },
      });
    });
  }
  return { ended, lapsed };
}

export interface PromoCodePreview {
  valid: boolean;
  /** Plain sentence for the signup form: what the code gives, or why it cannot be used. */
  message: string;
  /** Set for a valid code, so the signup form can say what happens to the free trial. */
  kind?: PromotionKind;
  percentOff?: number | null;
  durationMonths?: number;
}

/**
 * Public, read-only check of a promo code for the signup form (does not redeem or reveal anything beyond what the shopper
 * would be told on redeeming). The caller rate-limits it. Redemption itself still re-checks everything in the transaction.
 */
export async function previewPromoCode(db: Db, input: { code: string; planCode?: string | null | undefined; now?: Date | undefined }): Promise<PromoCodePreview> {
  if (!input.code.trim()) return { valid: false, message: "Enter a promo code." };
  let code: string;
  try {
    code = normalizePromoCode(input.code);
  } catch {
    return { valid: false, message: "This promo code is not valid." }; // wrong shape: same answer as an unknown code
  }
  const [p] = await db.select().from(schema.promotions).where(eq(schema.promotions.code, code)).limit(1);
  if (!p) return { valid: false, message: "This promo code is not valid." };
  try {
    assertPromotionRedeemable(p, input.planCode ?? null, input.now ?? new Date());
  } catch (err) {
    return { valid: false, message: (err instanceof Error ? err.message : "This promo code cannot be used").replace(/^Bad Request: /, "").replace(/^./, (c) => c.toUpperCase()) + "." };
  }
  const months = `${p.durationMonths} month${p.durationMonths === 1 ? "" : "s"}`;
  const plans = p.appliesToPlanCodes.length > 0 ? ` on the ${p.appliesToPlanCodes.join(" or ")} plan` : "";
  const terms = { kind: p.kind as PromotionKind, percentOff: p.percentOff, durationMonths: p.durationMonths };
  if (p.kind === "lifetime_free") return { valid: true, message: `Valid: free for life${plans}.`, ...terms };
  return {
    valid: true,
    ...terms,
    message: p.kind === "free_months" ? `Valid: ${months} free${plans}.` : `Valid: ${p.percentOff}% off for ${months}${plans}.`,
  };
}
