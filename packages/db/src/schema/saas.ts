import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantTable } from "../tenant-table.ts";
import { citext } from "./custom-types.ts";
import { tenants } from "./tenants.ts";
import { users } from "./identity.ts";

/**
 * Plans: Pricing tiers (Starter, Growth, Pro) per PLAN §5.1.
 * Platform-wide; no RLS.
 */
export const plans = pgTable("plans", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  code: text("code").notNull().unique(), // 'starter', 'growth', 'pro'
  name: text("name").notNull(),
  priceMonthlyPaise: bigint("price_monthly_paise", { mode: "number" }).notNull(),
  priceYearlyPaise: bigint("price_yearly_paise", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull().default("INR"),
  /** Global (PayPal) price in USD cents, decision 13. null = not offered outside India. */
  priceMonthlyUsdCents: bigint("price_monthly_usd_cents", { mode: "number" }),
  priceYearlyUsdCents: bigint("price_yearly_usd_cents", { mode: "number" }),
  limits: jsonb("limits").notNull().default({}), // { products, staff, storage_mb, orders_month, custom_domain }
  features: jsonb("features").notNull().default({}),
  /** Customer-facing copy, edited in Super Admin (Plans). Bullets can link to an enforced limit so the number cannot drift. */
  tagline: text("tagline"),
  audience: text("audience"),
  badge: text("badge"),
  cardBullets: jsonb("card_bullets").notNull().default([]),
  razorpayPlanIdMonthly: text("razorpay_plan_id_monthly"),
  razorpayPlanIdYearly: text("razorpay_plan_id_yearly"),
  isPublic: boolean("is_public").notNull().default(true),
  /** Set only on a live-billing test plan (never public): the one gateway it is charged through, its cycle, and the stores offered it. */
  testGateway: text("test_gateway"),
  cycleDays: integer("cycle_days"),
  testTenantIds: uuid("test_tenant_ids").array().notNull().default(sql`ARRAY[]::uuid[]`),
  sort: integer("sort").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * The long plan comparison table shown to merchants (Super Admin edits it; signup and Plan and billing render it).
 * Platform-wide; no RLS. `cells` maps a plan code to a cell; a row with `limit_key` shows the enforced limit instead.
 */
export const planCompareRows = pgTable("plan_compare_rows", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  groupName: text("group_name").notNull(),
  label: text("label").notNull(),
  tooltip: text("tooltip"),
  limitKey: text("limit_key"),
  cells: jsonb("cells").notNull().default({}),
  sort: integer("sort").notNull().default(0),
  isVisible: boolean("is_visible").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Subscriptions: Platform-to-merchant recurring billing per PLAN §5.1.
 * Uses separate platform Razorpay credentials (ADR-014).
 * Platform-wide; no RLS.
 */
export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "set null" }),
  status: text("status").notNull().default("trialing"), // trialing, active, past_due, suspended, cancelled
  interval: text("interval").notNull().default("monthly"), // monthly, yearly
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  provider: text("provider").notNull().default("razorpay"),
  providerSubscriptionId: text("provider_subscription_id"),
  // Introductory offer: the gateway subscription for the real plan, authorised at signup, that starts when the intro months end.
  // The webhook promotes it to `providerSubscriptionId` when the intro subscription completes.
  queuedProviderSubscriptionId: text("queued_provider_subscription_id"),
  // Introductory offer details for the billing page: the flat price, when it ends, and the plan that starts after it.
  introPricePaise: integer("intro_price_paise"),
  introEndsAt: timestamp("intro_ends_at", { withTimezone: true }),
  introNextPlanCode: text("intro_next_plan_code"),
  cancelAt: timestamp("cancel_at", { withTimezone: true }),
  /** The plan a checkout was started for; the first charge applies it. */
  pendingPlanId: uuid("pending_plan_id"),
  // When the merchant finished authorising automatic payment on the gateway (null until then).
  authorizedAt: timestamp("authorized_at", { withTimezone: true }),
  // True while a self-service store created with the free trial off has not paid yet; the admin shows "Activate your store".
  paymentRequired: boolean("payment_required").notNull().default(false),
  // Dunning (billing B5): when a paid subscription first failed to charge, and which reminder was sent last.
  pastDueSince: timestamp("past_due_since", { withTimezone: true }),
  dunningStage: integer("dunning_stage").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Platform Invoices: GST tax invoices issued by platform to merchants (PLAN §5.1).
 * Platform-wide; no RLS.
 */
export const platformInvoices = pgTable("platform_invoices", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").references(() => subscriptions.id, { onDelete: "set null" }),
  number: text("number").notNull().unique(),
  amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
  taxPaise: bigint("tax_paise", { mode: "number" }).notNull(),
  // The currency of `amountPaise` (minor units): INR for Indian stores, USD (cents) for stores outside India. No GST on non-INR.
  currency: char("currency", { length: 3 }).notNull().default("INR"),
  status: text("status").notNull().default("issued"), // issued, paid, void
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().default(sql`now()`),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  pdfKey: text("pdf_key"),
  // The provider payment this invoice is for (unique when set), so one payment is never invoiced twice.
  providerPaymentId: text("provider_payment_id"),
  // Which gateway took the money, in which mode, and the ids a refund needs.
  gateway: text("gateway"),
  gatewayMode: text("gateway_mode"),
  gatewaySubscriptionId: text("gateway_subscription_id"),
  gatewayPaymentId: text("gateway_payment_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** One row per IST day: recurring revenue and store counts, for the Super Admin trend (migration 0167). */
export const platformDailyMetrics = pgTable("platform_daily_metrics", {
  day: date("day").primaryKey(),
  mrrPaise: bigint("mrr_paise", { mode: "number" }).notNull().default(0),
  mrrUsdCents: bigint("mrr_usd_cents", { mode: "number" }).notNull().default(0),
  paidStores: integer("paid_stores").notNull().default(0),
  trialStores: integer("trial_stores").notNull().default(0),
  pastDueStores: integer("past_due_stores").notNull().default(0),
  freeStores: integer("free_stores").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Refunds of platform invoices (migration 0165, ADR-068). The invoice never changes; a processed refund carries a credit note. */
export const platformRefunds = pgTable("platform_refunds", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  invoiceId: uuid("invoice_id").notNull().references(() => platformInvoices.id, { onDelete: "restrict" }),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
  taxPaise: bigint("tax_paise", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  reason: text("reason").notNull(),
  note: text("note"),
  /** gateway: sent back through the payment provider. manual: returned outside it, recorded here. */
  method: text("method").notNull(),
  reference: text("reference"),
  gateway: text("gateway"),
  gatewayRefundId: text("gateway_refund_id"),
  /** pending | processed | failed */
  status: text("status").notNull().default("pending"),
  failureReason: text("failure_reason"),
  creditNoteNumber: text("credit_note_number").unique(),
  requestedBy: uuid("requested_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  processedAt: timestamp("processed_at", { withTimezone: true }),
});

/**
 * Promotions (ADR-035): discounts and free periods the platform owner can create. A promotion lasts at most 12 months.
 * Platform-wide; no RLS (migration 0067).
 */
export const promotions = pgTable("promotions", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  /** percent_off | free_months | lifetime_free (duration_months is a placeholder of 12 for lifetime_free) */
  kind: text("kind").notNull(),
  percentOff: integer("percent_off"),
  durationMonths: integer("duration_months").notNull(),
  /** Empty = every plan. */
  appliesToPlanCodes: text("applies_to_plan_codes").array().notNull().default(sql`ARRAY[]::text[]`),
  maxRedemptions: integer("max_redemptions"),
  redeemedCount: integer("redeemed_count").notNull().default(0),
  validFrom: timestamp("valid_from", { withTimezone: true }),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true),
  /** Set while the promotion is in the Archive tab (always switched off then); only an archived promotion can be deleted. */
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  /** The Razorpay Dashboard offer that takes a percent_off promotion off subscription charges, one per mode. */
  razorpayOfferIdTest: text("razorpay_offer_id_test"),
  razorpayOfferIdLive: text("razorpay_offer_id_live"),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * A promotion given to one store (by promo code at signup, or granted by the platform owner). One active grant per store.
 * Platform-wide; no RLS (migration 0067).
 */
export const tenantPromotions = pgTable("tenant_promotions", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "restrict" }),
  promotionId: uuid("promotion_id").references(() => promotions.id, { onDelete: "set null" }),
  /** The code when it was granted, so history still names it after the promotion is deleted. */
  promotionCode: text("promotion_code"),
  kind: text("kind").notNull(),
  percentOff: integer("percent_off"),
  durationMonths: integer("duration_months").notNull(),
  planCode: text("plan_code"),
  /** Prepaid term: 6, 12 or 36 months. */
  termMonths: integer("term_months").notNull().default(12),
  /** code | staff */
  source: text("source").notNull(),
  note: text("note"),
  /** active | ended | cancelled */
  status: text("status").notNull().default("active"),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull().default(sql`now()`),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  grantedBy: uuid("granted_by"),
  /** True when this grant moved the store's subscription to "comped" (lifetime free); ending it moves it back. */
  compedSubscription: boolean("comped_subscription").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Platform Audit Logs: Append-only log of all Super Admin mutations (PLAN §4, §5.1, §6).
 * Platform-wide; no RLS.
 */
export const platformAuditLogs = pgTable("platform_audit_logs", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  actorUserId: uuid("actor_user_id"),
  actorType: text("actor_type").notNull().default("platform_staff"), // platform_staff, system, api
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
  ip: text("ip"),
  userAgent: text("user_agent"),
  diff: jsonb("diff"),
  requestId: text("request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Audit log archives: marks audit rows hidden from the default view. Insert/delete only; platform_audit_logs itself is
 * never updated or deleted (migration 0064).
 */
export const platformAuditLogArchives = pgTable("platform_audit_log_archives", {
  auditLogId: uuid("audit_log_id").primaryKey(),
  archivedBy: uuid("archived_by"),
  archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Theme Templates: Starter themes offered at signup (PLAN §5.1, §7, ADR-009).
 * Platform-wide; no RLS.
 */
export const themeTemplates = pgTable("theme_templates", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  industry: text("industry").notNull(),
  /** Platform-wide running number shown as BCTID-<nnnn>; default from a sequence (migration 0168). */
  themeNumber: integer("theme_number").notNull().unique("theme_templates_theme_number_uniq").default(sql`nextval('theme_templates_theme_number_seq')`),
  previewImageKey: text("preview_image_key"),
  defaultTokens: jsonb("default_tokens").notNull().default({}),
  defaultPages: jsonb("default_pages").notNull().default({}),
  // Theme library fields (M10). `defaultPages`/`defaultTokens` are the PUBLISHED snapshot that
  // stores copy on activation; the draft_* columns are the work-in-progress edited in the
  // platform visual editor and only replace the snapshot on publish (which bumps `version`).
  description: text("description"),
  features: jsonb("features").$type<string[]>().notNull().default([]),
  draftPages: jsonb("draft_pages"),
  draftTokens: jsonb("draft_tokens"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  // Set when staff archive a theme (hidden from stores, kept for later or for deletion). Null = published or still a draft.
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  version: integer("version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  // The template new self-service stores start with (at most one; see migration 0068 and resolveSignupTemplateCode).
  isSignupDefault: boolean("is_signup_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Theme previews: a short-lived, immutable snapshot of a theme's draft pages and tokens that Super Admin
 * shares as a link (/preview/<code> on the marketing host) so a theme can be viewed in any browser before
 * it is published. Platform-wide, no RLS. The code is an unguessable random token; rows expire and are
 * pruned. The storefront only reads this table (insert/update/delete from app_rw are revoked in 0021).
 */
export const themePreviews = pgTable(
  "theme_previews",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    code: text("code").notNull().unique(),
    templateCode: text("template_code").notNull(),
    name: text("name").notNull(),
    pages: jsonb("pages").notNull(),
    tokens: jsonb("tokens").notNull(),
    createdBy: uuid("created_by"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index("theme_previews_expires_idx").on(t.expiresAt)],
);

/**
 * Signup Leads: Captures partial signups for analytics and follow-up (PLAN §5.2, §7).
 * Platform-wide; no RLS.
 */
export const signupLeads = pgTable("signup_leads", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  email: citext("email"),
  phone: text("phone"),
  name: text("name"),
  businessName: text("business_name"),
  desiredSlug: citext("desired_slug"),
  industry: text("industry"),
  source: text("source"),
  utm: jsonb("utm"),
  referralCode: text("referral_code"),
  step: text("step").notNull().default("started"), // started, verified, store_created, abandoned
  ipHash: text("ip_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Slug Reservations: Holds a platform subdomain during signup with 30-min TTL (PLAN §5.2, §7).
 * Platform-wide; no RLS.
 */
export const slugReservations = pgTable("slug_reservations", {
  slug: citext("slug").primaryKey(),
  leadId: uuid("lead_id").references(() => signupLeads.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Reserved Slugs: Platform-reserved subdomain names (PLAN §5.2).
 * Platform-wide; no RLS.
 */
export const reservedSlugs = pgTable("reserved_slugs", {
  slug: citext("slug").primaryKey(),
  reason: text("reason").notNull().default("system_reserved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Onboarding Progress: Drives the Store Admin Home setup checklist (PLAN §5.2, §8).
 * Tenant table with RLS.
 */
export const onboardingProgress = tenantTable("onboarding_progress", {
  steps: jsonb("steps").notNull().default({}),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  dismissed: boolean("dismissed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Tenant Owner Invites: Cryptographically random single-use hash-stored invite tokens (PLAN §6).
 * Used when a platform operator creates a store on behalf of a client.
 * Platform-wide; no RLS.
 */
export const tenantOwnerInvites = pgTable("tenant_owner_invites", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  email: citext("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Exports: Per-store export requests (PLAN §5.10, §6.4 / M9).
 * Tenant table: RLS enabled.
 */
export const exports = tenantTable(
  "exports",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    type: text("type").notNull().default("full_store"), // 'full_store' | 'products' | 'orders' | 'customers'
    status: text("status").notNull().default("pending"), // 'pending' | 'processing' | 'completed' | 'failed'
    fileKey: text("file_key"),
    fileSizeBytes: bigint("file_size_bytes", { mode: "number" }),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    error: text("error"),
    metadata: jsonb("metadata").default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("exports_tenant_id_uniq").on(t.tenantId, t.id),
  ],
);

/**
 * Plan Change Requests (Settings Phase 5 / SETTINGS-SCHEMA §4, Slice 5D).
 * Tenant table: isolated to merchant side, read by platform staff through app_platform / BYPASSRLS.
 */
export const planChangeRequests = tenantTable(
  "plan_change_requests",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromPlanId: uuid("from_plan_id"),
    toPlanId: uuid("to_plan_id").notNull(),
    interval: text("interval").notNull(), // 'monthly' | 'yearly'
    note: text("note"),
    status: text("status").notNull().default("open"), // 'open' | 'approved' | 'declined' | 'cancelled'
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("plan_change_requests_tenant_id_id_uniq").on(t.tenantId, t.id),
    index("plan_change_requests_tenant_status_idx").on(t.tenantId, t.status),
  ],
);


