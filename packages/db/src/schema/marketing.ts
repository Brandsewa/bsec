import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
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
import { orders } from "./orders.ts";
import { customers } from "./customers.ts";

/**
 * Newsletter Subscribers (PLAN §5.5 / M3).
 * Captures email subscriptions from storefront coming soon, footer, or checkout.
 */
export const newsletterSubscribers = tenantTable(
  "newsletter_subscribers",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    email: citext("email").notNull(),
    status: text("status").notNull().default("subscribed"),
    source: text("source").notNull().default("storefront"),
    consentAt: timestamp("consent_at", { withTimezone: true }).notNull().default(sql`now()`),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  },
  (t) => [
    unique("newsletter_subscribers_tenant_email_uniq").on(t.tenantId, t.email),
    index("newsletter_subscribers_tenant_status_idx").on(t.tenantId, t.status),
  ],
);

/**
 * Storefront contact-form submissions (theme "Contact form" block). Kept in the admin inbox; `recipientEmail` is where the form
 * was configured to send them (empty = the store's admin email).
 */
/**
 * Saved forms (docs/FORMS-LIBRARY-PLAN.md): a form is made once in Admin > Forms and picked in the theme builder on any page.
 * `config` is a versioned JSON document (fields, labels, texts, recipient, newsletter and download options) validated by
 * `SavedFormConfigSchema` in @bs/contracts; custom fields will extend it later without a new column.
 */
export const savedForms = tenantTable(
  "forms",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    handle: text("handle").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("contact"), // contact, subscribe, lead
    status: text("status").notNull().default("active"), // active, off
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("forms_tenant_id_uniq").on(t.tenantId, t.id),
    unique("forms_tenant_handle_uniq").on(t.tenantId, t.handle),
  ],
);

export const formSubmissions = tenantTable(
  "form_submissions",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    /** The saved form this came from; null for the older Contact form block and after the form was deleted. */
    formId: uuid("form_id"),
    formName: text("form_name").notNull().default("Contact form"),
    name: text("name").notNull(),
    email: citext("email").notNull(),
    phone: text("phone"),
    choice: text("choice"),
    /** The dropdown's label at the time of sending, so the inbox can name the answer. */
    choiceLabel: text("choice_label"),
    /** The short id the merchant quotes ("#1A2B3C4D"). The database fills it, including for older rows. */
    reference: text("reference").notNull().default(sql`upper(substr(md5((gen_random_uuid())::text), 1, 8))`),
    message: text("message"),
    /** Every answer of a saved form in field order: [{id, kind, label, value}]. Null for the older fixed-field rows. */
    answers: jsonb("answers").$type<Array<{ id: string; kind: string; label: string; value: string }>>(),
    recipientEmail: text("recipient_email"),
    status: text("status").notNull().default("new"), // new, read, archived
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("form_submissions_tenant_id_uniq").on(t.tenantId, t.id),
    index("form_submissions_tenant_status_idx").on(t.tenantId, t.status, t.createdAt),
    index("form_submissions_tenant_form_idx").on(t.tenantId, t.formId, t.createdAt),
    // Migration 0155 writes this as ON DELETE SET NULL ("form_id") so deleting a form keeps its submissions.
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.formId, target: savedForms, name: "form_submissions_form_fk" }),
  ],
);

/**
 * Discounts (PLAN §5.8 / M5).
 * Promotional discounts: percent, fixed amount, free shipping, or buy X get Y.
 * Null code indicates an automatic discount applied unconditionally at checkout.
 */
export const discounts = tenantTable(
  "discounts",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    code: citext("code"),
    title: text("title").notNull(),
    type: text("type").notNull(), // percent, fixed, free_shipping, buy_x_get_y
    value: integer("value").notNull(), // percent points (e.g. 20 for 20%) or paise (e.g. 5000 for ₹50)
    appliesTo: jsonb("applies_to").notNull().default(sql`'{"type":"all"}'::jsonb`),
    /** Versioned extras (ADR-045): maxDiscount, excludeOnSale, oncePerOrder, later tiers and buy-x-get-y. Validated by `discountRulesSchema` in @bs/contracts. */
    rules: jsonb("rules").notNull().default(sql`'{}'::jsonb`),
    minSubtotal: bigint("min_subtotal", { mode: "number" }).default(0),
    minQty: integer("min_qty").default(0),
    customerEligibility: jsonb("customer_eligibility").notNull().default(sql`'{"type":"all"}'::jsonb`),
    /** Redeemed through a generated list of single-use codes (`discount_codes`) instead of one shared code or by itself. */
    usesCodeList: boolean("uses_code_list").notNull().default(false),
    usageLimit: integer("usage_limit"),
    perCustomerLimit: integer("per_customer_limit"),
    usedCount: integer("used_count").notNull().default(0),
    combinable: boolean("combinable").notNull().default(false),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    status: text("status").notNull().default("active"), // active, scheduled, expired, disabled, archived
    /** Listed in the storefront coupon cards. Off by default so private codes (influencers, support) stay private. */
    showOnStorefront: boolean("show_on_storefront").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("discounts_tenant_code_uniq").on(t.tenantId, t.code),
    unique("discounts_tenant_id_uniq").on(t.tenantId, t.id),
    index("discounts_tenant_status_idx").on(t.tenantId, t.status),
  ],
);

/**
 * Discount Redemptions (PLAN §5.8 / M5).
 * Immutable record of discount applications to orders.
 */
export const discountRedemptions = tenantTable(
  "discount_redemptions",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    discountId: uuid("discount_id").notNull(),
    orderId: uuid("order_id").notNull(),
    customerId: uuid("customer_id"),
    amount: bigint("amount", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("discount_redemptions_tenant_id_uniq").on(t.tenantId, t.id),
    index("discount_redemptions_tenant_discount_idx").on(t.tenantId, t.discountId),
    // The per-customer limit counts a customer's redemptions at every checkout (audit A10-02, migration 0114).
    index("discount_redemptions_tenant_customer_idx").on(t.tenantId, t.customerId),
    index("discount_redemptions_tenant_order_idx").on(t.tenantId, t.orderId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.discountId,
      target: discounts,
      name: "discount_redemptions_discount_fk",
      onDelete: "restrict",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderId,
      target: orders,
      name: "discount_redemptions_order_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "discount_redemptions_customer_fk",
      onDelete: "set null",
    }),
  ],
);

/**
 * Order Discount Applications (ADR-045, docs/DISCOUNTS-PLAN.md phase 0).
 * What each discount did to one order, copied at checkout: the code and title are snapshots, so invoices, refunds and
 * reports read it from the order even after the discount is edited or archived. `amount` is the goods discount and
 * `shipping_amount` the shipping charge a free-shipping discount waived, both in the order's minor units.
 */
export const orderDiscountApplications = tenantTable(
  "order_discount_applications",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    orderId: uuid("order_id").notNull(),
    discountId: uuid("discount_id").notNull(),
    code: text("code"),
    title: text("title").notNull(),
    discountClass: text("discount_class").notNull().default("order"), // product, order, shipping
    type: text("type").notNull(),
    amount: bigint("amount", { mode: "number" }).notNull().default(0),
    shippingAmount: bigint("shipping_amount", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("order_discount_applications_tenant_id_uniq").on(t.tenantId, t.id),
    index("order_discount_applications_tenant_order_idx").on(t.tenantId, t.orderId),
    index("order_discount_applications_tenant_discount_idx").on(t.tenantId, t.discountId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderId,
      target: orders,
      name: "order_discount_applications_order_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.discountId,
      target: discounts,
      name: "order_discount_applications_discount_fk",
      onDelete: "restrict",
    }),
  ],
);

/**
 * Discount Codes (ADR-045, docs/DISCOUNTS-PLAN.md phase 4).
 * A generated list of single-use codes that all redeem one discount (influencer, CRM or retention campaigns). A code is
 * used once: `used_at` is set in the order transaction with a guarded update. `used_order_id` is informational.
 */
export const discountCodes = tenantTable(
  "discount_codes",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    discountId: uuid("discount_id").notNull(),
    code: citext("code").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedOrderId: uuid("used_order_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("discount_codes_tenant_code_uniq").on(t.tenantId, t.code),
    unique("discount_codes_tenant_id_uniq").on(t.tenantId, t.id),
    index("discount_codes_tenant_discount_idx").on(t.tenantId, t.discountId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.discountId,
      target: discounts,
      name: "discount_codes_discount_fk",
      onDelete: "cascade",
    }),
  ],
);
