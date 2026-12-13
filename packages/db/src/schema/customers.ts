import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { citext } from "./custom-types.ts";

/**
 * Customers (PLAN §5.6 / M4).
 * Store-scoped customer identity.
 */
export const customers = tenantTable(
  "customers",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    email: citext("email").notNull(),
    phone: text("phone"),
    name: text("name").notNull().default(""),
    emailVerified: boolean("email_verified").notNull().default(false),
    phoneVerified: boolean("phone_verified").notNull().default(false),
    passwordHash: text("password_hash"),
    isGuest: boolean("is_guest").notNull().default(false),
    acceptsMarketing: boolean("accepts_marketing").notNull().default(false),
    marketingConsentAt: timestamp("marketing_consent_at", { withTimezone: true }),
    marketingState: text("marketing_state").notNull().default("not_subscribed"), // subscribed, unsubscribed, not_subscribed, invalid
    marketingSource: text("marketing_source"),
    marketingUpdatedAt: timestamp("marketing_updated_at", { withTimezone: true }),
    /** Texting and WhatsApp opt-ins, separate from the email choice above (migration 0117). */
    consentSms: boolean("consent_sms").notNull().default(false),
    consentWhatsapp: boolean("consent_whatsapp").notNull().default(false),
    channelConsentUpdatedAt: timestamp("channel_consent_updated_at", { withTimezone: true }),
    tags: text("tags").array().notNull().default(sql`ARRAY[]::text[]`),
    note: text("note"),
    totalSpent: bigint("total_spent", { mode: "number" }).notNull().default(0),
    ordersCount: integer("orders_count").notNull().default(0),
    lastOrderAt: timestamp("last_order_at", { withTimezone: true }),
    status: text("status").notNull().default("active"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("customers_tenant_email_uniq").on(t.tenantId, t.email),
    unique("customers_tenant_phone_uniq").on(t.tenantId, t.phone),
    unique("customers_tenant_id_uniq").on(t.tenantId, t.id),
    index("customers_tenant_status_idx").on(t.tenantId, t.status),
    index("customers_tenant_guest_idx").on(t.tenantId, t.isGuest),
    index("customers_tenant_marketing_state_idx").on(t.tenantId, t.marketingState),
  ],
);

/**
 * Customer Consent Events (PLAN §0c / DPDP Compliance).
 * Immutable append-only audit trail of customer marketing consent transitions.
 */
export const customerConsentEvents = tenantTable(
  "customer_consent_events",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    channel: text("channel").notNull().default("email"), // email, sms
    state: text("state").notNull(), // subscribed, unsubscribed, not_subscribed, invalid
    source: text("source").notNull(), // checkout, storefront_form, account_page, admin, import, unsubscribe_link, legacy
    actorType: text("actor_type").notNull().default("customer"), // customer, staff, system
    actorId: text("actor_id"),
    ip: text("ip"),
    textVersion: text("text_version"),
    ipHash: text("ip_hash"),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("customer_consent_events_tenant_id_uniq").on(t.tenantId, t.id),
    index("customer_consent_events_tenant_cust_at_idx").on(t.tenantId, t.customerId, t.at),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "customer_consent_events_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Customer Notes (Customers Phase 1, step 1B).
 * Staff-visible timeline of internal notes about a customer; replaces the single
 * `customers.note` column (which is migrated into the first note by migration 0029).
 */
export const customerNotes = tenantTable(
  "customer_notes",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    /** Staff author; null for the migrated legacy note or system-written notes. */
    authorId: uuid("author_id"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("customer_notes_tenant_id_uniq").on(t.tenantId, t.id),
    index("customer_notes_tenant_cust_created_idx").on(t.tenantId, t.customerId, t.createdAt),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "customer_notes_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Customer Addresses (PLAN §5.6 / M4).
 * Shipping and billing address book per customer.
 */
/** Sign-in trail a shopper sees on their Security page (sign in, password change, device signed out). */
export const customerSecurityEvents = tenantTable(
  "customer_security_events",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    type: text("type").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("customer_security_events_cust_created_idx").on(t.tenantId, t.customerId, t.createdAt),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "customer_security_events_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

export const customerAddresses = tenantTable(
  "customer_addresses",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    line1: text("line1").notNull(),
    line2: text("line2"),
    landmark: text("landmark"),
    city: text("city").notNull(),
    stateCode: text("state_code").notNull(),
    pincode: text("pincode").notNull(),
    country: text("country").notNull().default("IN"),
    type: text("type").notNull().default("home"), // 'home', 'work', 'other'
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("customer_addresses_tenant_cust_idx").on(t.tenantId, t.customerId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "customer_addresses_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Wishlist Items (ADR-059). One row per customer and product; the variant is the last one chosen, or null for "any".
 * The composite foreign keys for product (cascade) and variant (SET NULL of that column only) are in the migration:
 * drizzle cannot express a column-list SET NULL, and a plain composite SET NULL would null tenant_id.
 */
export const wishlistItems = tenantTable(
  "wishlist_items",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    productId: uuid("product_id").notNull(),
    variantId: uuid("variant_id"),
    /** Price in minor units when saved, with its currency and market: the baseline for price-drop alerts. */
    priceAtSave: bigint("price_at_save", { mode: "number" }),
    currency: text("currency"),
    marketId: uuid("market_id"),
    /** Set while the product is sold out; the alert sweep emails once when it returns. */
    awaitingRestock: boolean("awaiting_restock").notNull().default(false),
    /** Lowest price an alert was already sent for, and when the shopper was last alerted about this item. */
    alertedPrice: bigint("alerted_price", { mode: "number" }),
    alertedAt: timestamp("alerted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("wishlist_items_tenant_cust_product_uniq").on(t.tenantId, t.customerId, t.productId),
    index("wishlist_items_tenant_cust_idx").on(t.tenantId, t.customerId),
    index("wishlist_items_tenant_product_idx").on(t.tenantId, t.productId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "wishlist_items_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/** What shoppers did with their wishlist (ADR-059). Append-only; kept 24 months and deleted with the customer. */
export const wishlistEvents = tenantTable(
  "wishlist_events",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    productId: uuid("product_id").notNull(),
    variantId: uuid("variant_id"),
    action: text("action").notNull(), // saved, removed, moved_to_cart
    price: bigint("price", { mode: "number" }),
    currency: text("currency"),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("wishlist_events_tenant_cust_at_idx").on(t.tenantId, t.customerId, t.at),
    index("wishlist_events_tenant_product_at_idx").on(t.tenantId, t.productId, t.at),
    check("wishlist_events_action_chk", sql`${t.action} IN ('saved', 'removed', 'moved_to_cart')`),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "wishlist_events_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/** A read-only share link for one customer's list (ADR-059). Deleting the row revokes the link. */
export const wishlistShares = tenantTable(
  "wishlist_shares",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    customerId: uuid("customer_id").notNull(),
    token: text("token").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("wishlist_shares_tenant_cust_uniq").on(t.tenantId, t.customerId),
    unique("wishlist_shares_tenant_token_uniq").on(t.tenantId, t.token),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "wishlist_shares_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Customer Segments (Customers Phase 2, PLAN §2).
 * Manual segments hold explicit membership rows (`customer_segment_members`);
 * automatic segments hold a validated JSON rule set on `rules` and are evaluated
 * live (no membership rows, enforced in the domain service). At most 20 per store.
 */
export const customerSegments = tenantTable(
  "customer_segments",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    kind: text("kind").notNull().default("manual"), // 'manual' | 'automatic'
    rules: jsonb("rules"), // rule set for automatic segments; null for manual
    isPreset: boolean("is_preset").notNull().default(false),
    memberCount: integer("member_count").notNull().default(0),
    countedAt: timestamp("counted_at", { withTimezone: true }),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("customer_segments_tenant_id_uniq").on(t.tenantId, t.id),
    // Name is unique per store case-insensitively (PLAN §2).
    uniqueIndex("customer_segments_tenant_name_ci_uniq").on(t.tenantId, sql`lower(${t.name})`),
    index("customer_segments_tenant_kind_idx").on(t.tenantId, t.kind),
    check("customer_segments_kind_chk", sql`${t.kind} IN ('manual', 'automatic')`),
    check("customer_segments_rules_chk", sql`(${t.kind} = 'manual' AND ${t.rules} IS NULL) OR (${t.kind} = 'automatic' AND ${t.rules} IS NOT NULL)`),
  ],
);

/**
 * Customer Segment Members (Customers Phase 2, PLAN §2). Manual segments only;
 * membership rows cascade away with the segment or the customer.
 */
export const customerSegmentMembers = tenantTable(
  "customer_segment_members",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    segmentId: uuid("segment_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    addedBy: uuid("added_by"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("customer_segment_members_uniq").on(t.tenantId, t.segmentId, t.customerId),
    index("customer_segment_members_tenant_cust_idx").on(t.tenantId, t.customerId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.segmentId,
      target: customerSegments,
      name: "customer_segment_members_segment_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "customer_segment_members_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Customer OTPs (PLAN §9 / M4).
 * Store-scoped phone OTP tokens for customer authentication.
 */
export const customerOtps = tenantTable(
  "customer_otps",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    phone: text("phone").notNull(),
    otpHash: text("otp_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("customer_otps_tenant_phone_idx").on(t.tenantId, t.phone),
  ],
);
