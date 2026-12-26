import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { citext } from "./custom-types.ts";
import { media } from "./catalog.ts";

/**
 * Store settings: core configuration per store (PLAN §5.4).
 * Tenant table: RLS enabled. One row per tenant.
 */
export const storeSettings = tenantTable(
  "store_settings",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    storeName: text("store_name").notNull(),
    legalName: text("legal_name"),
    supportEmail: citext("support_email"),
    supportPhone: text("support_phone"),
    address: jsonb("address"),
    currency: text("currency").notNull().default("INR"),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    weightUnit: text("weight_unit").notNull().default("kg"),
    /** "metric" | "imperial" (ADR-040). Weight is always stored in grams; this only changes how it is entered and shown. */
    unitSystem: text("unit_system").notNull().default("metric"),
    orderPrefix: text("order_prefix").notNull().default(""),
    social: jsonb("social"),
    checkout: jsonb("checkout"),
    orderSettings: jsonb("order_settings"),
    notifications: jsonb("notifications"),
    returnSettings: jsonb("return_settings"),
    /** Wishlist switches (ADR-059); null = off. Validated by `wishlistSettingsSchema` in @bs/contracts. */
    wishlistSettings: jsonb("wishlist_settings"),
    /** Digital product defaults (ADR-060): download limit, access days, consent; null = defaults. */
    digitalSettings: jsonb("digital_settings"),
    // Blog switches (ADR-033): { enabled, title, description, postsPerPage }; null = defaults.
    blogSettings: jsonb("blog_settings"),
    /**
     * What the owner said they sell at signup (docs/SIGNUP-FLOW-PLAN.md section 6). Stored now, enforced later: both default to
     * true so every existing store keeps all of its features. The admin can hide shipping or digital features from these.
     */
    sellsPhysical: boolean("sells_physical").notNull().default(true),
    sellsDigital: boolean("sells_digital").notNull().default(true),
    autoPublishReviews: boolean("auto_publish_reviews").notNull().default(false),
    /** "Do you sell food?" (ADR-077); null until the store answers. Decides whether FSSAI is asked for. */
    sellsFood: boolean("sells_food"),
    standingConsentForSupport: boolean("standing_consent_for_support").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("store_settings_tenant_id_uniq").on(t.tenantId),
  ],
);

/**
 * Store status (PLAN §5.4 / M3).
 * Controls store operational mode: live, coming_soon, maintenance, password.
 */
export const storeStatus = tenantTable(
  "store_status",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    mode: text("mode").notNull().default("coming_soon"),
    headline: text("headline"),
    messageJson: jsonb("message_json"),
    launchAt: timestamp("launch_at", { withTimezone: true }),
    showCountdown: boolean("show_countdown").notNull().default(false),
    collectEmails: boolean("collect_emails").notNull().default(true),
    backgroundMediaId: uuid("background_media_id"),
    passwordHash: text("password_hash"),
    retryAfterMinutes: integer("retry_after_minutes").notNull().default(60),
    bypassTokenHash: text("bypass_token_hash"),
    maintenanceStartsAt: timestamp("maintenance_starts_at", { withTimezone: true }),
    maintenanceEndsAt: timestamp("maintenance_ends_at", { withTimezone: true }),
    modeBeforeMaintenance: text("mode_before_maintenance"),
    maintenanceAllowStaffPreview: boolean("maintenance_allow_staff_preview").notNull().default(true),
    changedBy: uuid("changed_by"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("store_status_tenant_id_uniq").on(t.tenantId),
    check(
      "store_status_maintenance_window_chk",
      sql`maintenance_ends_at is null or maintenance_starts_at is null or maintenance_ends_at > maintenance_starts_at`,
    ),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.backgroundMediaId,
      target: media,
      name: "store_status_background_media_fk",
      onDelete: "set null",
    }),
  ],
);

/**
 * Store status transitions (PLAN §5.4 / Settings Phase 8).
 * Append-only log of operational mode changes.
 */
export const storeStatusTransitions = tenantTable(
  "store_status_transitions",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    fromMode: text("from_mode").notNull(),
    toMode: text("to_mode").notNull(),
    reason: text("reason").notNull(),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("store_status_transitions_tenant_id_id_uniq").on(t.tenantId, t.id),
    index("store_status_transitions_tenant_at_idx").on(t.tenantId, t.at),
    check(
      "store_status_transitions_reason_chk",
      sql`reason IN ('manual', 'scheduled_start', 'scheduled_end', 'watchdog_restore', 'platform')`,
    ),
  ],
);

/**
 * SEO settings (PLAN §5.4 / M3).
 * Storefront-wide SEO and structured data configuration.
 */
export const seoSettings = tenantTable(
  "seo_settings",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    indexingEnabled: boolean("indexing_enabled").notNull().default(true),
    titleTemplate: text("title_template").notNull().default("%s | {{store_name}}"),
    defaultMetaDescription: text("default_meta_description"),
    defaultOgImageMediaId: uuid("default_og_image_media_id"),
    twitterHandle: text("twitter_handle"),
    organizationSchema: jsonb("organization_schema"),
    localBusiness: jsonb("local_business"),
    robotsExtra: text("robots_extra"),
    aiCrawlers: jsonb("ai_crawlers"),
    breadcrumbsEnabled: boolean("breadcrumbs_enabled").notNull().default(true),
    faqSchemaEnabled: boolean("faq_schema_enabled").notNull().default(true),
    /** When the IndexNow sweep last notified search engines of changed pages; null = not enrolled yet (migration 0107). */
    indexnowPingedAt: timestamp("indexnow_pinged_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("seo_settings_tenant_id_uniq").on(t.tenantId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.defaultOgImageMediaId,
      target: media,
      name: "seo_settings_default_og_image_media_fk",
      onDelete: "set null",
    }),
  ],
);

/**
 * Customer account settings (PLAN §5.2 / Settings Phase 4).
 * Controls login methods, self-service returns/cancellation, and sign-in links visibility.
 */
export const customerAccountSettings = tenantTable(
  "customer_account_settings",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    showSignInLinks: boolean("show_sign_in_links").notNull().default(true),
    emailPasswordEnabled: boolean("email_password_enabled").notNull().default(true),
    phoneOtpEnabled: boolean("phone_otp_enabled").notNull().default(true),
    allowSelfServeReturns: boolean("allow_self_serve_returns").notNull().default(true),
    allowSelfServeCancellation: boolean("allow_self_serve_cancellation").notNull().default(false),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("customer_account_settings_tenant_id_uniq").on(t.tenantId),
    unique("customer_account_settings_tenant_id_id_uniq").on(t.tenantId, t.id),
  ],
);
