import { and, desc, eq, sql } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES, type Db } from "@bs/db";
import { SaasNotConfiguredError, saasDb, type Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { cancelTenantSubscription, changeTenantPlan, dropGatewaySubscription, reconcileCashfreeSubscription, reconcileRazorpaySubscription, resolveBillingProvider } from "../saas/billing.ts";
import { loadGraceDays, loadPlatformBillingCredentials, resolveBillingGateways, type BillingProviderId } from "../platform/billing-settings.ts";
import { listPublicPlans, listPublicPlanCompare } from "../saas/signup.ts";
import { checkLeadCaptureRateLimit } from "../saas/abuse-protection.ts";
import { redeemStorePromoInTx } from "../platform/promotions.ts";
import { normalizePromoCode } from "../saas/promotion-math.ts";
import { resolveEffectiveQuota, DEFAULT_TIER_TABLE, type PlanQuotaKey } from "../system/quotas.ts";

export interface PlanAndBillingUsageItem {
  key: "products" | "staff_seats" | "storage_mb" | "orders_month" | "emails_month" | "custom_domains";
  description: string;
  used: number;
  limit: number | null;
  unit: string;
  enforcement: "hard" | "soft" | "notify";
  percentUsed: number;
}

export interface PlanAndBillingInvoiceItem {
  id: string;
  number: string;
  issuedAt: string;
  paidAt: string | null;
  amountPaise: number;
  taxPaise: number;
  status: "issued" | "paid" | "void";
  downloadable: boolean;
  /** Refunds of this invoice that are paid or on the way. */
  refunds: Array<{ id: string; amountPaise: number; status: "pending" | "processed"; creditNoteNumber: string | null }>;
}

export interface PlanAndBillingView {
  plan: {
    code: string;
    name: string;
    interval: "monthly" | "yearly";
    status: "trialing" | "active" | "past_due" | "suspended" | "cancelled";
    currentPeriodEnd: string | null;
    features: Record<string, unknown>;
    limits: Record<string, unknown>;
    daysLeftInTrial?: number;
  } | null;
  usage: PlanAndBillingUsageItem[];
  invoices: PlanAndBillingInvoiceItem[];
  /** Paying by card, UPI or PayPal through the platform's payment gateway (billing B3, ADR-037, ADR-040). */
  billing: {
    /** Which gateway a new subscription will use. */
    provider: "razorpay" | "cashfree" | "paypal";
    /** Currency the store is billed in ("INR" for India, "USD" for global via PayPal). */
    currency?: string;
    /** True once the platform owner has enabled billing with keys. */
    available: boolean;
    /** Billing runs in the gateway's test mode: no real money moves. */
    testMode: boolean;
    /** A gateway subscription exists (created, authorised or charging). */
    hasSubscription: boolean;
    /** The merchant finished authorising automatic payment, so the first charge will happen by itself. */
    authorized: boolean;
    /** An introductory offer in progress: the flat price until `endsAt`, then the plan chosen (null when none). */
    intro: { pricePaise: number; endsAt: string; nextPlanName: string; nextPlanPricePaise: number } | null;
    /** A free trial that ended with no plan: when the storefront pauses (`paused` once it has). Null otherwise. */
    lapse: { pauseAt: string; paused: boolean } | null;
    /** The store has no paid plan and no trial left (created by Super Admin, or its trial ended unpaid): it should choose a plan and pay. */
    activationRequired: boolean;
    /** The owner's account already has a phone number, so the payment form need not ask for one. */
    phoneOnFile: boolean;
    /** While on a trial: when the trial (and so the first charge) ends. */
    firstChargeAt: string | null;
    /** When a free-months coupon ends: nothing but a refunded 1 rupee check is charged until then. */
    freePeriodEndsAt: string | null;
    /** The promotion running on this store (from signup, staff, or entered here); `endsAt` is null for lifetime free. */
    promotion: { code: string | null; kind: "percent_off" | "free_months" | "lifetime_free"; percentOff: number | null; durationMonths: number; endsAt: string | null } | null;
    /** A percent-off coupon that discounts the first payment (renewals are at the list price); null when none applies. */
    firstPaymentCoupon: { percentOff: number; planCode: string | null } | null;
    /** When an active subscription will end because it was cancelled. */
    cancelAt: string | null;
  };
  openPlanChangeRequest: {
    id: string;
    requestedBy: string;
    fromPlanId?: string | null;
    toPlanId: string;
    toPlanCode: string;
    toPlanName: string;
    interval: "monthly" | "yearly";
    note?: string | null;
    status: "open" | "approved" | "declined" | "cancelled";
    createdAt: string;
  } | null;
}

export interface AvailablePlanSummary {
  id: string;
  code: string;
  name: string;
  priceMonthlyPaise: number;
  priceYearlyPaise: number;
  priceMonthlyUsdCents?: number | null | undefined;
  priceYearlyUsdCents?: number | null | undefined;
  isCurrent: boolean;
  /** Set on a billing test plan: charged every this many days. */
  cycleDays?: number | null | undefined;
  tagline?: string | null | undefined;
  badge?: string | null | undefined;
  bullets?: string[] | undefined;
}

export interface RequestPlanChangeInput {
  toPlanId: string;
  interval: "monthly" | "yearly";
  note?: string | undefined;
}

/**
 * Retrieves the Plan and Billing view for the store admin.
 * Filters strictly by ctx.tenantId on platform-scoped tables.
 * Returns redacted projection (no provider ids, no secrets).
 * Redacted summary visible to members with settings.read; invoices only visible to store_owner.
 */
export async function getPlanAndBilling(
  rt: Runtime,
  ctx: TenantContext,
): Promise<PlanAndBillingView> {
  assertPermission(ctx, "billing.read");
  const isOwner = ctx.roles.includes("store_owner");

  const db = rt._db.db;

  // 1. Subscription & Plan (strictly filtered by ctx.tenantId)
  const loadSub = async () => {
    const [row] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.tenantId, ctx.tenantId))
      .orderBy(desc(schema.subscriptions.createdAt))
      .limit(1);
    return row;
  };
  let sub = await loadSub();
  // Cashfree is asked directly whether the merchant finished authorising and whether the first payment went through: the webhook
  // is the primary route, but the merchant is back on this page before it arrives (and a webhook can be missed).
  if (sub && (await reconcileCashfreeSubscription(rt, sub))) sub = await loadSub();
  // Razorpay likewise: "payment is set up" must show as soon as the merchant approved it, with or without the webhook.
  if (sub && (await reconcileRazorpaySubscription(rt, sub))) sub = await loadSub();

  let currentPlan: typeof schema.plans.$inferSelect | null = null;
  if (sub?.planId) {
    const [p] = await db
      .select()
      .from(schema.plans)
      .where(eq(schema.plans.id, sub.planId))
      .limit(1);
    currentPlan = p ?? null;
  }

  const [tenantRow] = await db
    .select({ country: schema.tenants.country, currency: schema.tenants.currency })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, ctx.tenantId))
    .limit(1);
  const isGlobalMerchant = Boolean(tenantRow?.country && tenantRow.country !== "IN");

  let daysLeftInTrial = 0;
  if (sub?.status === "trialing" && sub.currentPeriodEnd) {
    const msLeft = sub.currentPeriodEnd.getTime() - Date.now();
    daysLeftInTrial = Math.max(0, Math.ceil(msLeft / (1000 * 60 * 60 * 24)));
  }

  // 2. Quota Usage items
  const [prodRes, staffRes, domRes, orderRes, mediaRes] = await withTenant(
    db,
    ctx.tenantId,
    async (tx) => {
      return Promise.all([
        tx.execute<{ count: string }>(
          sql`SELECT COUNT(*)::text as count FROM products WHERE tenant_id = ${ctx.tenantId} AND status != 'archived';`,
        ),
        tx.execute<{ count: string }>(
          sql`SELECT COUNT(*)::text as count FROM memberships WHERE tenant_id = ${ctx.tenantId};`,
        ),
        tx.execute<{ count: string }>(
          sql`SELECT COUNT(*)::text as count FROM domains WHERE tenant_id = ${ctx.tenantId} AND type = 'custom' AND status != 'removed';`,
        ),
        tx.execute<{ count: string }>(
          sql`SELECT COUNT(*)::text as count FROM orders WHERE tenant_id = ${ctx.tenantId} AND created_at >= date_trunc('month', now());`,
        ),
        tx.execute<{ total: string }>(
          sql`SELECT COALESCE(SUM(bytes), 0)::text as total FROM media WHERE tenant_id = ${ctx.tenantId};`,
        ),
      ]);
    },
  );

  const counts: Record<string, number> = {
    products: parseInt(prodRes.rows[0]?.count ?? "0", 10),
    staff_seats: parseInt(staffRes.rows[0]?.count ?? "0", 10),
    custom_domains: parseInt(domRes.rows[0]?.count ?? "0", 10),
    orders_month: parseInt(orderRes.rows[0]?.count ?? "0", 10),
    storage_mb: Math.round(parseInt(mediaRes.rows[0]?.total ?? "0", 10) / (1024 * 1024)),
    emails_month: 0,
  };

  const usageKeys: Array<"products" | "staff_seats" | "storage_mb" | "orders_month" | "emails_month" | "custom_domains"> = [
    "products",
    "staff_seats",
    "storage_mb",
    "orders_month",
    "emails_month",
    "custom_domains",
  ];

  const usage: PlanAndBillingUsageItem[] = [];
  for (const key of usageKeys) {
    const res = await resolveEffectiveQuota(db, ctx.tenantId, key as PlanQuotaKey);
    const used = counts[key] ?? 0;
    // A limit of 0 (the restricted tier allows no custom domains) would divide by zero and make the whole page fail validation.
    const percentUsed = res.limit > 0 ? Math.min(100, Math.round((used / res.limit) * 100)) : used > 0 ? 100 : 0;
    usage.push({
      key,
      description: DEFAULT_TIER_TABLE[key as PlanQuotaKey]?.desc ?? key,
      used,
      limit: res.limit,
      unit: res.unit,
      enforcement: res.enforcement,
      percentUsed,
    });
  }

  // 3. Invoices (strictly owner-only, filtered by ctx.tenantId)
  let invoices: PlanAndBillingInvoiceItem[] = [];
  if (isOwner) {
    const invRows = await db
      .select()
      .from(schema.platformInvoices)
      .where(eq(schema.platformInvoices.tenantId, ctx.tenantId))
      .orderBy(desc(schema.platformInvoices.issuedAt))
      .limit(20);

    const refundsByInvoice = new Map<string, PlanAndBillingInvoiceItem["refunds"]>();
    try {
      const rows = await saasDb(rt)
        .select()
        .from(schema.platformRefunds)
        .where(and(eq(schema.platformRefunds.tenantId, ctx.tenantId), sql`${schema.platformRefunds.status} <> 'failed'`));
      for (const r of rows) {
        const list = refundsByInvoice.get(r.invoiceId) ?? [];
        list.push({ id: r.id, amountPaise: r.amountPaise, status: r.status as "pending" | "processed", creditNoteNumber: r.creditNoteNumber });
        refundsByInvoice.set(r.invoiceId, list);
      }
    } catch (e) {
      // Where the self-service role is not configured (local dev, tests) there are simply no refunds to show.
      if (!(e instanceof SaasNotConfiguredError)) throw e;
    }
    invoices = invRows.map((inv) => ({
      id: inv.id,
      number: inv.number,
      issuedAt: inv.issuedAt.toISOString(),
      paidAt: inv.paidAt?.toISOString() ?? null,
      amountPaise: inv.amountPaise,
      taxPaise: inv.taxPaise,
      currency: inv.currency,
      status: inv.status as "issued" | "paid" | "void",
      downloadable: true, // rendered on demand (billing B6)
      refunds: refundsByInvoice.get(inv.id) ?? [],
    }));
  }

  // 4. Open Plan Change Request
  let openPlanChangeRequest = null;
  const [openReq] = await withTenant(db, ctx.tenantId, (tx) =>
    tx
      .select()
      .from(schema.planChangeRequests)
      .where(
        and(
          eq(schema.planChangeRequests.tenantId, ctx.tenantId),
          eq(schema.planChangeRequests.status, "open"),
        ),
      )
      .limit(1),
  );

  if (openReq) {
    const [targetPlan] = await db
      .select({ code: schema.plans.code, name: schema.plans.name })
      .from(schema.plans)
      .where(eq(schema.plans.id, openReq.toPlanId))
      .limit(1);

    openPlanChangeRequest = {
      id: openReq.id,
      requestedBy: openReq.requestedBy,
      fromPlanId: openReq.fromPlanId,
      toPlanId: openReq.toPlanId,
      toPlanCode: targetPlan?.code ?? "unknown",
      toPlanName: targetPlan?.name ?? "Unknown Plan",
      interval: openReq.interval as "monthly" | "yearly",
      note: openReq.note,
      status: openReq.status as "open" | "approved" | "declined" | "cancelled",
      createdAt: openReq.createdAt.toISOString(),
    };
  }

  const planView = currentPlan
    ? {
        code: currentPlan.code,
        name: currentPlan.name,
        interval: (sub?.interval as "monthly" | "yearly") ?? "monthly",
        status: (sub?.status as "trialing" | "active" | "past_due" | "suspended" | "cancelled") ?? "trialing",
        currentPeriodEnd: sub?.currentPeriodEnd?.toISOString() ?? null,
        features: (currentPlan.features as Record<string, unknown>) ?? {},
        limits: (currentPlan.limits as Record<string, unknown>) ?? {},
        ...(daysLeftInTrial > 0 ? { daysLeftInTrial } : {}),
      }
    : null;

  // Online payment is simply "not available" where the self-service database role is not configured (local dev, tests).
  let creds: Awaited<ReturnType<typeof loadPlatformBillingCredentials>> = null;
  try {
    // The first gateway that can charge now: the region's primary, or its backup when the primary is off or has no keys.
    const first = (await resolveBillingGateways(saasDb(rt), isGlobalMerchant ? "international" : "national"))[0];
    creds = first ? await loadPlatformBillingCredentials(saasDb(rt), first) : null;
  } catch (e) {
    // Never let the payment side break the page: without credentials the page just says online payment is not available.
    if (!(e instanceof SaasNotConfiguredError)) console.error("[billing] could not load the platform billing credentials", e);
  }
  const authorizedAt = sub?.authorizedAt ?? null;
  // Like the credentials above: where the self-service role is not configured (local dev, tests) there is simply no coupon to show.
  let freePromo: { endsAt: Date } | undefined;
  try {
    [freePromo] = await saasDb(rt)
      .select({ endsAt: schema.tenantPromotions.endsAt })
      .from(schema.tenantPromotions)
      .where(and(eq(schema.tenantPromotions.tenantId, ctx.tenantId), eq(schema.tenantPromotions.status, "active"), eq(schema.tenantPromotions.kind, "free_months"), sql`${schema.tenantPromotions.endsAt} > now()`))
      .limit(1);
  } catch {
    freePromo = undefined;
  }
  let promotion: PlanAndBillingView["billing"]["promotion"] = null;
  try {
    const [g] = await saasDb(rt)
      .select()
      .from(schema.tenantPromotions)
      .where(and(eq(schema.tenantPromotions.tenantId, ctx.tenantId), eq(schema.tenantPromotions.status, "active"), sql`${schema.tenantPromotions.endsAt} > now()`))
      .limit(1);
    if (g) {
      promotion = {
        code: g.promotionCode,
        kind: g.kind as "percent_off" | "free_months" | "lifetime_free",
        percentOff: g.percentOff,
        durationMonths: g.durationMonths,
        endsAt: g.kind === "lifetime_free" ? null : g.endsAt.toISOString(),
      };
    }
  } catch {
    promotion = null;
  }
  // The introductory offer this store took, for the billing page: the flat price until `endsAt`, then the plan it chose.
  let introView: { pricePaise: number; endsAt: string; nextPlanName: string; nextPlanPricePaise: number } | null = null;
  if (sub?.introPricePaise && sub.introEndsAt && sub.introNextPlanCode && sub.status !== "cancelled") {
    const [next] = await db.select({ name: schema.plans.name, price: schema.plans.priceMonthlyPaise }).from(schema.plans).where(eq(schema.plans.code, sub.introNextPlanCode)).limit(1);
    if (next && sub.introEndsAt.getTime() > Date.now()) introView = { pricePaise: sub.introPricePaise, endsAt: sub.introEndsAt.toISOString(), nextPlanName: next.name, nextPlanPricePaise: next.price };
  }
  // After the trial the storefront stays online for the grace period, then pauses until a plan is paid.
  let lapse: { pauseAt: string; paused: boolean } | null = null;
  if (sub?.status === "past_due" && sub.paymentRequired) {
    const since = sub.pastDueSince ?? sub.currentPeriodEnd ?? new Date();
    let graceDays = 7;
    try {
      graceDays = (await loadGraceDays(saasDb(rt))) ?? 7;
    } catch {
      // Where the self-service role is not configured (local dev, tests) the default applies.
    }
    const [tenant] = await db.select({ status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
    lapse = { pauseAt: new Date(since.getTime() + graceDays * 24 * 60 * 60 * 1000).toISOString(), paused: tenant?.status === "suspended" };
  }
  return {
    plan: planView,
    usage,
    invoices,
    billing: {
      provider: creds?.provider ?? (isGlobalMerchant ? "paypal" : "razorpay"),
      currency: isGlobalMerchant ? "USD" : "INR",
      available: Boolean(creds),
      testMode: creds?.mode !== "live",
      hasSubscription: Boolean(sub?.providerSubscriptionId),
      authorized: Boolean(authorizedAt),
      activationRequired: await needsActivation(rt, ctx.tenantId, sub),
      phoneOnFile: await ownerHasPhone(rt, ctx).catch(() => false),
      firstChargeAt: sub?.status === "trialing" ? (sub.currentPeriodEnd?.toISOString() ?? null) : null,
      freePeriodEndsAt: freePromo?.endsAt.toISOString() ?? null,
      promotion,
      firstPaymentCoupon: await firstPaymentCoupon(rt, ctx.tenantId),
      cancelAt: sub?.cancelAt?.toISOString() ?? null,
      intro: introView,
      lapse,
    },
    openPlanChangeRequest,
  };
}

/**
 * Lists available public plans for the merchant plan request dialog.
 */
export async function listAvailablePlans(
  rt: Runtime,
  ctx: TenantContext,
): Promise<AvailablePlanSummary[]> {
  assertPermission(ctx, "billing.read");
  const db = rt._db.db;

  const [sub] = await db
    .select({ planId: schema.subscriptions.planId })
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.tenantId, ctx.tenantId))
    .orderBy(desc(schema.subscriptions.createdAt))
    .limit(1);

  // Customer-facing copy and enforced limits come from the public plan listing, so this screen and signup always agree.
  const pub = new Map((await listPublicPlans(rt._db.db)).map((p) => [p.code, p]));
  const planRows = await db
    .select()
    .from(schema.plans)
    .where(sql`${schema.plans.isPublic} = true OR ${ctx.tenantId}::uuid = ANY(${schema.plans.testTenantIds})`)
    .orderBy(schema.plans.sort);

  return planRows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    priceMonthlyPaise: p.priceMonthlyPaise,
    priceYearlyPaise: p.priceYearlyPaise,
    priceMonthlyUsdCents: p.priceMonthlyUsdCents !== null ? Number(p.priceMonthlyUsdCents) : null,
    priceYearlyUsdCents: p.priceYearlyUsdCents !== null ? Number(p.priceYearlyUsdCents) : null,
    isCurrent: p.id === sub?.planId,
    cycleDays: p.cycleDays,
    tagline: p.tagline,
    badge: p.badge,
    bullets: pub.get(p.code)?.bullets ?? [],
  }));
}

/** The long comparison table for the plan screen. Same data as signup. */
export async function getPlanCompare(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "billing.read");
  return listPublicPlanCompare(rt._db.db);
}

/**
 * Creates a plan-change request. Owner-only, rate-limited to 3 per day.
 * Enqueues a notification to platform staff after commit.
 */
export async function requestPlanChange(
  rt: Runtime,
  ctx: TenantContext,
  input: RequestPlanChangeInput,
): Promise<{ id: string; status: "open"; message: string }> {
  // Owner only (Slice 5D & Acceptance Criteria §10)
  if (!ctx.roles.includes("store_owner") || ctx.actor.type !== "staff") {
    throw new Error("Forbidden: Only the store owner can request a plan change.");
  }

  const db = rt._db.db;

  // Verify target plan is public
  const [targetPlan] = await db
    .select()
    .from(schema.plans)
    .where(and(eq(schema.plans.id, input.toPlanId), eq(schema.plans.isPublic, true)))
    .limit(1);

  if (!targetPlan) {
    throw new Error("Bad Request: The selected plan does not exist or is not available for request.");
  }

  // Get current plan
  const [sub] = await db
    .select({ planId: schema.subscriptions.planId })
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.tenantId, ctx.tenantId))
    .orderBy(desc(schema.subscriptions.createdAt))
    .limit(1);

  if (sub?.planId === targetPlan.id) {
    throw new Error("Bad Request: You are already on this plan.");
  }

  // Rate limiting (3 per day per tenant) & single open request enforcement
  const userId = ctx.actor.userId;

  const createdId = await withTenant(db, ctx.tenantId, async (tx) => {
    // Check open requests
    const [existingOpen] = await tx
      .select({ id: schema.planChangeRequests.id })
      .from(schema.planChangeRequests)
      .where(
        and(
          eq(schema.planChangeRequests.tenantId, ctx.tenantId),
          eq(schema.planChangeRequests.status, "open"),
        ),
      )
      .limit(1);

    if (existingOpen) {
      throw new Error(
        "Bad Request: You already have an open plan change request. Please wait for platform staff or cancel your existing request.",
      );
    }

    // Rate limit check: max 3 per day
    const recent = await tx.execute<{ count: string }>(
      sql`SELECT COUNT(*)::text as count FROM plan_change_requests WHERE tenant_id = ${ctx.tenantId} AND created_at >= now() - interval '1 day';`,
    );
    if (parseInt(recent.rows[0]?.count ?? "0", 10) >= 3) {
      throw new Error("Bad Request: Rate limit exceeded: You can only submit up to 3 plan change requests per day.");
    }

    const [inserted] = await tx
      .insert(schema.planChangeRequests)
      .values({
        tenantId: ctx.tenantId,
        requestedBy: userId,
        fromPlanId: sub?.planId ?? null,
        toPlanId: targetPlan.id,
        interval: input.interval,
        note: input.note ? input.note.trim() : null,
        status: "open",
      })
      .returning({ id: schema.planChangeRequests.id });

    if (!inserted) {
      throw new Error("Failed to create plan change request");
    }

    // Write audit log
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: userId,
      action: "plan_change.requested",
      targetType: "plan_change_requests",
      targetId: inserted.id,
      diff: {
        fromPlanId: { before: null, after: sub?.planId ?? null },
        toPlanId: { before: null, after: targetPlan.id },
        interval: { before: null, after: input.interval },
        note: { before: null, after: input.note ?? null },
      },
    });

    return inserted.id;
  });

  // Enqueue notification via pg-boss after commit (ADR-006)
  if (rt._jobs) {
    await rt._jobs.send(QUEUE_NAMES.PLAN_CHANGE_REQUESTED, {
      requestId: createdId,
      tenantId: ctx.tenantId,
      requestedBy: userId,
      toPlanCode: targetPlan.code,
    });
  }

  return {
    id: createdId,
    status: "open",
    message: "Plan change request submitted. Platform staff have been notified.",
  };
}

/**
 * Cancels an open plan-change request.
 */
export async function cancelPlanChangeRequest(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string } | string,
): Promise<{ ok: boolean }> {
  const requestId = typeof input === "string" ? input : input.id;
  if (!ctx.roles.includes("store_owner") || ctx.actor.type !== "staff") {
    throw new Error("Forbidden: Only the store owner can cancel a plan change request.");
  }
  const staffUserId = ctx.actor.userId;

  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.planChangeRequests)
      .where(
        and(
          eq(schema.planChangeRequests.tenantId, ctx.tenantId),
          eq(schema.planChangeRequests.id, requestId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new Error("Not Found: Plan change request not found");
    }
    if (row.status !== "open") {
      throw new Error(`Conflict: Cannot cancel request with status '${row.status}'`);
    }

    await tx
      .update(schema.planChangeRequests)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(schema.planChangeRequests.tenantId, ctx.tenantId),
          eq(schema.planChangeRequests.id, requestId),
        ),
      );

    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: staffUserId,
      action: "plan_change.cancelled",
      targetType: "plan_change_requests",
      targetId: requestId,
      diff: { status: { before: "open", after: "cancelled" } },
    });
  });

  return { ok: true };
}

function storeOwnerId(ctx: TenantContext, what: string): string {
  if (!ctx.roles.includes("store_owner") || ctx.actor.type !== "staff") {
    throw new Error(`Forbidden: Only the store owner can ${what}.`);
  }
  return ctx.actor.userId;
}

/**
 * A store with no paid plan and no trial left: it was created by Super Admin (or its trial ended) and has never paid. A store that
 * paid once and is late now is a dunning case, not this one.
 */
async function needsActivation(rt: Runtime, tenantId: string, sub: typeof schema.subscriptions.$inferSelect | undefined): Promise<boolean> {
  if (!sub || (sub.status !== "trialing" && sub.status !== "past_due")) return false;
  const trialOver = sub.status === "past_due" || (sub.currentPeriodEnd !== null && sub.currentPeriodEnd.getTime() <= Date.now());
  if (!trialOver) return false;
  try {
    const [paid] = await rt._db.db
      .select({ id: schema.platformInvoices.id })
      .from(schema.platformInvoices)
      .where(eq(schema.platformInvoices.tenantId, tenantId))
      .limit(1);
    return !paid;
  } catch {
    return false;
  }
}

async function ownerHasPhone(rt: Runtime, ctx: TenantContext): Promise<boolean> {
  if (ctx.actor.type !== "staff") return false;
  const [u] = await rt._db.db.select({ phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, ctx.actor.userId)).limit(1);
  return Boolean(u?.phone && u.phone.replace(/\D/g, "").length >= 10);
}

/** Where Cashfree sends the merchant back after authorising. Only the platform's own domains and localhost are accepted. */
function safeReturnUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    const root = (process.env.PLATFORM_DOMAIN?.trim() || "bcom.si").split(":")[0] ?? "bcom.si";
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    const own = u.hostname === root || u.hostname.endsWith(`.${root}`);
    if (!(own && u.protocol === "https:") && !(local && u.protocol === "http:")) return undefined;
    return `${u.origin}${u.pathname}`;
  } catch {
    return undefined;
  }
}

/**
 * A percent-off coupon takes that percentage off the FIRST payment only: Cashfree charges one fixed amount per cycle, so renewals
 * are at the list price. It applies to a store that has never paid (one use), and only while the coupon has not expired.
 * (A coupon of 100% is treated as a free period by the callers.)
 */
async function firstPaymentCoupon(rt: Runtime, tenantId: string): Promise<{ percentOff: number; planCode: string | null } | null> {
  try {
    const sdb = saasDb(rt);
    const [paid] = await sdb.select({ id: schema.platformInvoices.id }).from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, tenantId)).limit(1);
    if (paid) return null;
    const [p] = await sdb
      .select({ percentOff: schema.tenantPromotions.percentOff, planCode: schema.tenantPromotions.planCode })
      .from(schema.tenantPromotions)
      .where(and(eq(schema.tenantPromotions.tenantId, tenantId), eq(schema.tenantPromotions.status, "active"), eq(schema.tenantPromotions.kind, "percent_off"), sql`${schema.tenantPromotions.endsAt} > now()`))
      .limit(1);
    return p?.percentOff && p.percentOff > 0 && p.percentOff < 100 ? { percentOff: p.percentOff, planCode: p.planCode } : null;
  } catch {
    return null;
  }
}

/** The first charge must be later than this many seconds from now (Razorpay rejects a start_at that is too close). */
const MIN_START_AHEAD_MS = 15 * 60 * 1000;

/**
 * Starts a paid subscription for the store owner (billing B3). Razorpay returns a subscription the admin app opens in Razorpay's checkout window (card, UPI AutoPay or e-mandate), with the hosted page as a fallback; Cashfree returns a checkout session the admin app opens with Cashfree's script (ADR-037). The first charge waits until the trial or a free-months promotion ends, so nobody pays early.
 * The plan only changes after the payment webhook confirms the first charge.
 */
export async function subscribeToPlan(
  rt: Runtime,
  ctx: TenantContext,
  input: { planCode: string; interval: "monthly" | "yearly"; phone?: string | undefined; returnUrl?: string | undefined},
): Promise<{
  checkoutUrl: string | null;
  razorpayCheckout: { keyId: string; subscriptionId: string } | null;
  checkoutSession: { gateway: "cashfree"; sessionId: string; mode: "test" | "live" } | null;
  firstChargeAt: string | null;
  testMode: boolean;
}> {
  assertPermission(ctx, "billing.read");
  const userId = storeOwnerId(ctx, "subscribe to a plan");
  const db = rt._db.db;
  const [tenantRow] = await db
    .select({ country: schema.tenants.country })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, ctx.tenantId))
    .limit(1);
  const isGlobalMerchant = Boolean(tenantRow?.country && tenantRow.country !== "IN");

  // The region's gateways in order: primary first, then the backup when it is on (docs/EMBEDDED-CHECKOUT-PLAN.md section 5.2).
  const gateways = await resolveBillingGateways(saasDb(rt), isGlobalMerchant ? "international" : "national");
  if (gateways.length === 0) throw new Error("Bad Request: online plan payment is not available yet. Request a plan change instead.");

  const [owner] = await db.select({ email: schema.users.email, name: schema.users.name, phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!owner) throw new Error("Not Found: owner account");
  // Cashfree needs a phone number for the mandate. A number given here is used for this payment only, not saved to the account.
  const phone = (input.phone ?? owner.phone ?? "").replace(/[\s()-]/g, "");
  const phoneOk = /^\+?[0-9]{10,13}$/.test(phone);

  const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, ctx.tenantId)).orderBy(desc(schema.subscriptions.createdAt)).limit(1);
  if (sub?.status === "active" && sub.providerSubscriptionId) {
    throw new Error("Bad Request: this store already has an active subscription. Cancel it before choosing another plan.");
  }

  const [chosen] = await db.select().from(schema.plans).where(eq(schema.plans.code, input.planCode)).limit(1);
  // A test plan is only for the stores it was offered to: the code alone must not be enough.
  if (chosen?.testGateway && !chosen.testTenantIds.includes(ctx.tenantId)) throw new Error("Bad Request: choose a plan from the list");

  // Lifetime free: nothing to pay, ever, until staff end it (then the store gets the lapsed-trial grace period).
  const [lifetime] = await saasDb(rt)
    .select({ id: schema.tenantPromotions.id })
    .from(schema.tenantPromotions)
    .where(and(eq(schema.tenantPromotions.tenantId, ctx.tenantId), eq(schema.tenantPromotions.status, "active"), eq(schema.tenantPromotions.kind, "lifetime_free")))
    .limit(1);
  if (lifetime) throw new Error("Bad Request: this store has lifetime free access, so there is nothing to pay.");

  // Never charge before the trial or a free-months promotion ends.
  const candidates: number[] = [];
  if (sub?.status === "trialing" && sub.currentPeriodEnd) candidates.push(sub.currentPeriodEnd.getTime());
  const [promo] = await saasDb(rt)
    .select({ endsAt: schema.tenantPromotions.endsAt })
    .from(schema.tenantPromotions)
    .where(and(eq(schema.tenantPromotions.tenantId, ctx.tenantId), eq(schema.tenantPromotions.status, "active"), eq(schema.tenantPromotions.kind, "free_months")))
    .limit(1);
  if (promo) candidates.push(promo.endsAt.getTime());
  // A 100% coupon is a free period for the coupon's duration.
  const [freeAll] = await saasDb(rt)
    .select({ endsAt: schema.tenantPromotions.endsAt })
    .from(schema.tenantPromotions)
    .where(and(eq(schema.tenantPromotions.tenantId, ctx.tenantId), eq(schema.tenantPromotions.status, "active"), eq(schema.tenantPromotions.kind, "percent_off"), sql`${schema.tenantPromotions.percentOff} >= 100`))
    .limit(1);
  if (freeAll) candidates.push(freeAll.endsAt.getTime());
  // A test plan charges from the start: waiting out a trial would defeat the test.
  const target = chosen?.testGateway ? 0 : candidates.length > 0 ? Math.max(...candidates) : 0;
  const startAtMs = target > Date.now() + MIN_START_AHEAD_MS ? target : 0;

  // Nothing deferred: a percent-off coupon discounts the first payment (one use, the chosen plan must match the coupon's plan).
  let firstPaymentPaise = 0;
  if (!startAtMs) {
    const coupon = await firstPaymentCoupon(rt, ctx.tenantId);
    if (coupon && (!coupon.planCode || coupon.planCode === input.planCode)) {
      const [planRow] = await db.select({ m: schema.plans.priceMonthlyPaise, y: schema.plans.priceYearlyPaise }).from(schema.plans).where(eq(schema.plans.code, input.planCode)).limit(1);
      const list = input.interval === "yearly" ? planRow?.y : planRow?.m;
      if (list) firstPaymentPaise = Math.round((list * (100 - coupon.percentOff)) / 100);
    }
  }

  // Try the primary gateway; if it cannot create the payment (off, no keys, its API refuses, no plan synced for it), try the
  // backup. Only one gateway ever ends up holding the subscription: a failed attempt creates nothing on our side.
  let res: Awaited<ReturnType<typeof changeTenantPlan>> | undefined;
  let creds: NonNullable<Awaited<ReturnType<typeof loadPlatformBillingCredentials>>> | undefined;
  let lastError: unknown;
  for (const gateway of chosen?.testGateway ? [chosen.testGateway as BillingProviderId] : gateways) {
    const candidate = await loadPlatformBillingCredentials(saasDb(rt), gateway);
    if (!candidate) continue;
    // While testing with live keys, only the stores on a test plan may move real money.
    if (candidate.mode === "live" && (await liveTestLocked(saasDb(rt), ctx.tenantId))) {
      lastError = new Error("Bad Request: online payment is not open for your store yet. Please try again later");
      break;
    }
    if (candidate.provider === "cashfree" && !phoneOk) {
      lastError = new Error("Bad Request: a phone number is required to set up automatic payment (10 digits).");
      continue;
    }
    try {
      res = await changeTenantPlan(rt, {
        tenantId: ctx.tenantId,
        planCode: input.planCode,
        interval: input.interval,
        customerEmail: owner.email,
        ...(owner.name ? { customerName: owner.name } : {}),
        ...(candidate.provider === "cashfree" ? { customerPhone: phone.replace(/^\+?91(?=[0-9]{10}$)/, "").replace(/^\+/, "") } : {}),
        ...(safeReturnUrl(input.returnUrl) ? { returnUrl: safeReturnUrl(input.returnUrl) as string } : {}),
        ...(startAtMs ? { startAt: Math.floor(startAtMs / 1000) } : {}),
        // Nothing to wait for (no trial or free period left): the first cycle is paid now, when the mandate is authorised.
        ...(startAtMs ? {} : { chargeFirstCycleNow: true }),
        ...(firstPaymentPaise > 0 ? { firstPaymentPaise } : {}),
        provider: await resolveBillingProvider(saasDb(rt), candidate.provider as BillingProviderId),
        currency: isGlobalMerchant ? "USD" : "INR",
      });
      creds = candidate;
      break;
    } catch (e) {
      lastError = e;
      console.error(`[billing] ${candidate.provider} could not start the subscription${gateways.length > 1 ? "; trying the backup gateway" : ""}`, e instanceof Error ? e.message : e);
    }
  }
  if (!res || !creds) throw lastError instanceof Error ? lastError : new Error("Bad Request: online plan payment is not available yet. Request a plan change instead.");

  await withTenant(db, ctx.tenantId, async (tx) => {
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: userId,
      action: "subscription.started",
      targetType: "subscription",
      targetId: res.providerSubscriptionId,
      diff: { planCode: { before: null, after: input.planCode }, interval: { before: null, after: input.interval }, firstChargeAt: { before: null, after: startAtMs ? new Date(startAtMs).toISOString() : null } },
    });
  });

  return {
    checkoutUrl: res.shortUrl ?? null,
    // Razorpay's checkout window opens on the page with the subscription id; the key id is public. The secret never leaves the server.
    razorpayCheckout: creds.provider === "razorpay" && res.providerSubscriptionId ? { keyId: creds.keyId, subscriptionId: res.providerSubscriptionId } : null,
    checkoutSession: res.checkoutSession ? { gateway: "cashfree", ...res.checkoutSession } : null,
    firstChargeAt: startAtMs ? new Date(startAtMs).toISOString() : null, testMode: creds.mode !== "live",
  };
}

/** A store owner applies a promo code after signup (Plan and billing). A free code replaces the trial; a discount applies to the first payment. */
export async function redeemPlanPromo(rt: Runtime, ctx: TenantContext, input: { code: string; planCode?: string | undefined }): Promise<{ ok: true }> {
  assertPermission(ctx, "billing.read");
  const userId = storeOwnerId(ctx, "apply a promo code");
  const sdb = saasDb(rt);
  // Codes are short, so guessing is limited per store.
  const rate = await checkLeadCaptureRateLimit(sdb, `promo:${ctx.tenantId}`);
  if (!rate.allowed) throw new Error("Bad Request: too many attempts. Please try again later");

  // A checkout that was started and never approved would be replaced anyway; an approved one is checked in the transaction.
  const [p] = await sdb.select({ kind: schema.promotions.kind, percentOff: schema.promotions.percentOff }).from(schema.promotions).where(eq(schema.promotions.code, normalizePromoCode(input.code))).limit(1);
  const [sub] = await sdb.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, ctx.tenantId)).orderBy(desc(schema.subscriptions.createdAt)).limit(1);
  if (p && (p.kind !== "percent_off" || p.percentOff === 100) && sub?.providerSubscriptionId && !sub.authorizedAt && sub.status !== "active") {
    await dropGatewaySubscription(rt, ctx.tenantId);
  }
  await sdb.transaction(async (tx) => {
    await redeemStorePromoInTx(tx, { tenantId: ctx.tenantId, code: input.code, planCode: input.planCode });
  });
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: userId,
      action: "subscription.promo_applied",
      targetType: "subscription",
      targetId: ctx.tenantId,
      diff: { code: { before: null, after: normalizePromoCode(input.code) } },
    });
  });
  return { ok: true as const };
}

/** True when the live-test lock is on and this store is not on any test plan. */
async function liveTestLocked(db: Db, tenantId: string): Promise<boolean> {
  const [settings] = await db.select({ lock: schema.platformBillingSettings.liveTestLock }).from(schema.platformBillingSettings).where(eq(schema.platformBillingSettings.id, "default")).limit(1);
  if (!settings?.lock) return false;
  const [mine] = await db.select({ id: schema.plans.id }).from(schema.plans).where(and(sql`${schema.plans.testGateway} IS NOT NULL`, sql`${tenantId}::uuid = ANY(${schema.plans.testTenantIds})`)).limit(1);
  return !mine;
}

/** Cancels the store's paid subscription at the end of the paid period (billing B3). Owner only. */
export async function cancelPlanSubscription(rt: Runtime, ctx: TenantContext): Promise<{ cancelAt: string | null }> {
  assertPermission(ctx, "billing.read");
  const userId = storeOwnerId(ctx, "cancel the subscription");
  const res = await cancelTenantSubscription(rt, ctx.tenantId);
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: "staff",
      actorId: userId,
      action: "subscription.cancel_requested",
      targetType: "subscription",
      targetId: ctx.tenantId,
      diff: { cancelAt: { before: null, after: res.cancelAt?.toISOString() ?? null } },
    });
  });
  return { cancelAt: res.cancelAt?.toISOString() ?? null };
}
