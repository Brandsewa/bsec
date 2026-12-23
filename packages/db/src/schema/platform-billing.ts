import { sql } from "drizzle-orm";
import { bigint, boolean, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

/**
 * Platform billing credentials (ADR-036). The platform's own Razorpay account for charging merchants; separate from
 * every store's payment keys (ADR-014). One row. Platform-level: no tenant column, no RLS, written only by
 * app_platform, read by app_saas. Secrets are encrypted; key ids are stored as given.
 */
export const platformBillingSettings = pgTable("platform_billing_settings", {
  id: text("id").primaryKey().default("default"),
  provider: text("provider").notNull().default("razorpay"),
  // Which key set is in use. Switching to 'live' is a deliberate owner action.
  mode: text("mode").notNull().default("test"),
  enabled: boolean("enabled").notNull().default(false),
  /** While testing with live keys, only stores listed on a test plan may start a payment. */
  liveTestLock: boolean("live_test_lock").notNull().default(false),
  // PayPal bills stores outside India in USD; `provider` above is the national (INR) gateway only.
  paypalEnabled: boolean("paypal_enabled").notNull().default(false),
  // The international (USD) gateway: 'paypal' or 'razorpay'. The other one is the backup while the flag below is on; the national
  // backup is the other of razorpay and cashfree (docs/EMBEDDED-CHECKOUT-PLAN.md section 5.2).
  internationalProvider: text("international_provider").notNull().default("paypal"),
  nationalBackupEnabled: boolean("national_backup_enabled").notNull().default(true),
  internationalBackupEnabled: boolean("international_backup_enabled").notNull().default(true),
  // Days a store keeps its plan after a failed payment before it is limited.
  graceDays: integer("grace_days").notNull().default(7),
  testKeyId: text("test_key_id"),
  testSecretCiphertext: text("test_secret_ciphertext"),
  testSecretIv: text("test_secret_iv"),
  testWebhookCiphertext: text("test_webhook_ciphertext"),
  testWebhookIv: text("test_webhook_iv"),
  liveKeyId: text("live_key_id"),
  liveSecretCiphertext: text("live_secret_ciphertext"),
  liveSecretIv: text("live_secret_iv"),
  liveWebhookCiphertext: text("live_webhook_ciphertext"),
  liveWebhookIv: text("live_webhook_iv"),
  // The platform's Cashfree credentials (ADR-037). Cashfree signs webhooks with the client secret, so no webhook secret.
  cashfreeTestClientId: text("cashfree_test_client_id"),
  cashfreeTestSecretCiphertext: text("cashfree_test_secret_ciphertext"),
  cashfreeTestSecretIv: text("cashfree_test_secret_iv"),
  cashfreeLiveClientId: text("cashfree_live_client_id"),
  cashfreeLiveSecretCiphertext: text("cashfree_live_secret_ciphertext"),
  cashfreeLiveSecretIv: text("cashfree_live_secret_iv"),
  // The platform's PayPal credentials (ADR-040, WP-5). Used for non-India store subscriptions in USD.
  paypalTestClientId: text("paypal_test_client_id"),
  paypalTestSecretCiphertext: text("paypal_test_secret_ciphertext"),
  paypalTestSecretIv: text("paypal_test_secret_iv"),
  paypalTestWebhookId: text("paypal_test_webhook_id"),
  paypalLiveClientId: text("paypal_live_client_id"),
  paypalLiveSecretCiphertext: text("paypal_live_secret_ciphertext"),
  paypalLiveSecretIv: text("paypal_live_secret_iv"),
  paypalLiveWebhookId: text("paypal_live_webhook_id"),
  // Who issues the GST invoices (billing B6). The plan price is quoted inclusive of this tax.
  invoiceLegalName: text("invoice_legal_name"),
  invoiceAddress: text("invoice_address"),
  invoiceState: text("invoice_state"),
  invoiceGstin: text("invoice_gstin"),
  invoiceSac: text("invoice_sac"),
  gstRateBps: integer("gst_rate_bps").notNull().default(1800),
  // The free trial new stores get: on or off, and how many days (1 to 90). Off means a store starts restricted until it pays.
  trialEnabled: boolean("trial_enabled").notNull().default(true),
  trialDays: integer("trial_days").notNull().default(14),
  // The introductory offer after the free trial (docs/SIGNUP-FLOW-PLAN.md): a flat price for the first `introMonths` months on any
  // plan, then the plan's own price. Off by default; international stores stay on the plain trial until it is proven for them.
  introEnabled: boolean("intro_enabled").notNull().default(false),
  introMonths: integer("intro_months").notNull().default(2),
  introPricePaise: integer("intro_price_paise").notNull().default(9900),
  lastTestAt: timestamp("last_test_at", { withTimezone: true }),
  lastTestStatus: text("last_test_status"),
  lastTestError: text("last_test_error"),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Razorpay plans the platform created for its own plans (billing B2). Razorpay plans cannot be edited and differ between
 * test and live mode, so each (plan, interval, mode, amount) is its own row; the newest row for the active mode is used.
 */
export const platformRazorpayPlans = pgTable(
  "platform_razorpay_plans",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    planId: uuid("plan_id").notNull(),
    interval: text("interval").notNull(), // monthly | yearly
    /** Set for a test plan billed every N days. */
    cycleDays: integer("cycle_days"),
    mode: text("mode").notNull(), // test | live
    razorpayPlanId: text("razorpay_plan_id").notNull(),
    // INR for Indian stores, USD for stores outside India. `amountPaise` is the minor unit of this currency (paise or cents).
    currency: text("currency").notNull().default("INR"),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [unique("platform_razorpay_plans_uniq").on(t.planId, t.interval, t.mode, t.currency, t.amountPaise, t.cycleDays).nullsNotDistinct()],
);

/**
 * The Razorpay plan behind the introductory price: one per mode, currency and amount, created on first use by the web app. It is
 * not a sellable plan, so it lives apart from `platform_razorpay_plans` (which is keyed by a plan).
 */
export const platformIntroPlans = pgTable(
  "platform_intro_plans",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    mode: text("mode").notNull(), // test | live
    currency: text("currency").notNull().default("INR"),
    amountMinor: integer("amount_minor").notNull(),
    razorpayPlanId: text("razorpay_plan_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [unique("platform_intro_plans_uniq").on(t.mode, t.currency, t.amountMinor)],
);

/** Gapless platform invoice numbering per financial-year series (billing B4). Locked by the issuing transaction. */
export const platformInvoiceCounters = pgTable("platform_invoice_counters", {
  series: text("series").primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});
