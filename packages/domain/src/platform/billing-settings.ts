import { desc, eq, inArray } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import { encryptSecret, decryptSecret, CashfreeProvider, PayPalProvider } from "@bs/payments";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta } from "../platform-services.ts";

/**
 * Platform billing credentials (ADR-036): the platform's own Razorpay account for charging merchants. Separate from every
 * store's payment keys (ADR-014 points 2 and 3 still hold). Secrets are encrypted at rest and never returned.
 */

export type BillingMode = "test" | "live";
/** The gateway new subscriptions are created on (ADR-037, ADR-040). Subscriptions already created stay on their own gateway. */
export type BillingProviderId = "razorpay" | "cashfree" | "paypal";
export const BILLING_PROVIDER_IDS: readonly BillingProviderId[] = ["razorpay", "cashfree", "paypal"];

type BillingRow = typeof schema.platformBillingSettings.$inferSelect;

export interface BillingKeySetView {
  keyId: string | null;
  secretConfigured: boolean;
  secretLastFour: string | null;
  webhookSecretConfigured: boolean;
}

export interface InvoiceProfile {
  legalName: string | null;
  address: string | null;
  /** The state the platform is registered in (decides CGST and SGST versus IGST). */
  state: string | null;
  gstin: string | null;
  /** Service accounting code, shown on the invoice when set. */
  sac: string | null;
  /** Tax rate in basis points (1800 = 18%). The plan price is quoted inclusive of it. */
  gstRateBps: number;
}

export interface TrialPolicy {
  enabled: boolean;
  /** The days a new store is on trial when enabled (1 to 90). */
  days: number;
}

export const DEFAULT_TRIAL_DAYS = 14;

export interface PlatformBillingSettingsView {
  /** The national (INR) gateway: razorpay or cashfree. */
  provider: "razorpay" | "cashfree";
  /** PayPal bills stores outside India in USD while this is true. */
  paypalEnabled: boolean;
  /** The international (USD) primary gateway. The other of paypal and razorpay is its backup while `internationalBackupEnabled`. */
  internationalProvider: "paypal" | "razorpay";
  /** India: when the national primary cannot take a payment, the other national gateway is tried. */
  nationalBackupEnabled: boolean;
  /** Outside India: the same for the international pair. */
  internationalBackupEnabled: boolean;
  mode: BillingMode;
  enabled: boolean;
  graceDays: number;
  test: BillingKeySetView;
  live: BillingKeySetView;
  trial: TrialPolicy;
  /** The introductory price after the trial (docs/SIGNUP-FLOW-PLAN.md). Off by default. */
  intro: { enabled: boolean; months: number; pricePaise: number };
  /** Cashfree App ID and secret per mode (its webhooks are signed with the secret, so no webhook secret). */
  cashfree: { test: BillingKeySetView; live: BillingKeySetView };
  /** PayPal client ID, secret, and webhook ID per mode (ADR-040, WP-5). */
  paypal: { test: BillingKeySetView; live: BillingKeySetView };
  invoice: InvoiceProfile;
  /** Where Razorpay must send subscription events (set it in the Razorpay dashboard for the matching mode). */
  webhookUrl: string;
  /** Where Cashfree must send subscription events (Cashfree dashboard, Developers, Webhooks). */
  cashfreeWebhookUrl: string;
  /** Where PayPal must send subscription events (PayPal Developer dashboard, Webhooks). */
  paypalWebhookUrl: string;
  /** True while the keys come from the server environment because none are saved here (ADR-014 fallback). */
  usingEnvFallback: boolean;
  lastTestAt: string | null;
  lastTestStatus: "success" | "failed" | null;
  lastTestError: string | null;
  updatedAt: string | null;
}

export interface BillingKeysInput {
  keyId?: string | undefined;
  keySecret?: string | undefined;
  webhookSecret?: string | undefined;
}

export interface UpdateInvoiceProfileInput {
  legalName?: string | undefined;
  address?: string | undefined;
  state?: string | undefined;
  gstin?: string | undefined;
  sac?: string | undefined;
  gstRateBps?: number | undefined;
}

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface CashfreeKeysInput {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
}

export interface PayPalKeysInput {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  webhookId?: string | undefined;
}

export interface UpdateBillingSettingsInput {
  trial?: { enabled?: boolean | undefined; days?: number | undefined } | undefined;
  intro?: { enabled?: boolean | undefined; months?: number | undefined; pricePaise?: number | undefined } | undefined;
  provider?: "razorpay" | "cashfree" | undefined;
  paypalEnabled?: boolean | undefined;
  internationalProvider?: "paypal" | "razorpay" | undefined;
  nationalBackupEnabled?: boolean | undefined;
  internationalBackupEnabled?: boolean | undefined;
  cashfree?: { test?: CashfreeKeysInput | undefined; live?: CashfreeKeysInput | undefined } | undefined;
  paypal?: { test?: PayPalKeysInput | undefined; live?: PayPalKeysInput | undefined } | undefined;
  invoice?: UpdateInvoiceProfileInput | undefined;
  mode?: BillingMode | undefined;
  enabled?: boolean | undefined;
  graceDays?: number | undefined;
  test?: BillingKeysInput | undefined;
  live?: BillingKeysInput | undefined;
}

export interface BillingCredentials {
  provider: BillingProviderId;
  /** Razorpay key id, or the Cashfree App ID. */
  keyId: string;
  keySecret: string;
  webhookSecret: string | null;
  mode: BillingMode;
  source: "database" | "env";
}

const KEY_PREFIX: Record<BillingMode, string> = { test: "rzp_test_", live: "rzp_live_" };

function webhookUrl(suffix = ""): string {
  const root = process.env.PLATFORM_DOMAIN?.trim() || "bcom.si";
  const local = root.includes("localhost") || root.includes("127.0.0.1");
  return `${local ? "http" : "https"}://${root}/api/webhooks/platform-billing${suffix}`;
}

/** Cashfree test secrets carry `_test_`, production ones `_prod_`; a secret of the wrong mode is refused on save. */
function cashfreeSecretMatchesMode(secret: string, mode: BillingMode): boolean {
  return mode === "live" ? !secret.includes("_test_") : !secret.includes("_prod_");
}

function safeDecrypt(ciphertext: string | null, iv: string | null): string | null {
  if (!ciphertext || !iv) return null;
  try {
    return decryptSecret({ ciphertext, iv });
  } catch {
    return null; // wrong or rotated encryption key: treated as not configured
  }
}

function keySet(row: BillingRow | undefined, mode: BillingMode): BillingKeySetView {
  const keyId = (mode === "test" ? row?.testKeyId : row?.liveKeyId) ?? null;
  const secret = mode === "test" ? safeDecrypt(row?.testSecretCiphertext ?? null, row?.testSecretIv ?? null) : safeDecrypt(row?.liveSecretCiphertext ?? null, row?.liveSecretIv ?? null);
  const hasWebhook = mode === "test" ? Boolean(row?.testWebhookCiphertext && row?.testWebhookIv) : Boolean(row?.liveWebhookCiphertext && row?.liveWebhookIv);
  return {
    keyId,
    secretConfigured: Boolean(secret),
    secretLastFour: secret && secret.length >= 4 ? secret.slice(-4) : null,
    webhookSecretConfigured: hasWebhook,
  };
}

function cashfreeKeySet(row: BillingRow | undefined, mode: BillingMode): BillingKeySetView {
  const keyId = (mode === "test" ? row?.cashfreeTestClientId : row?.cashfreeLiveClientId) ?? null;
  const secret = mode === "test" ? safeDecrypt(row?.cashfreeTestSecretCiphertext ?? null, row?.cashfreeTestSecretIv ?? null) : safeDecrypt(row?.cashfreeLiveSecretCiphertext ?? null, row?.cashfreeLiveSecretIv ?? null);
  return { keyId, secretConfigured: Boolean(secret), secretLastFour: secret && secret.length >= 4 ? secret.slice(-4) : null, webhookSecretConfigured: Boolean(secret) };
}

function paypalKeySet(row: BillingRow | undefined, mode: BillingMode): BillingKeySetView {
  const keyId = (mode === "test" ? row?.paypalTestClientId : row?.paypalLiveClientId) ?? null;
  const secret = mode === "test" ? safeDecrypt(row?.paypalTestSecretCiphertext ?? null, row?.paypalTestSecretIv ?? null) : safeDecrypt(row?.paypalLiveSecretCiphertext ?? null, row?.paypalLiveSecretIv ?? null);
  const webhookId = (mode === "test" ? row?.paypalTestWebhookId : row?.paypalLiveWebhookId) ?? null;
  return {
    keyId,
    secretConfigured: Boolean(secret),
    secretLastFour: secret && secret.length >= 4 ? secret.slice(-4) : null,
    webhookSecretConfigured: Boolean(webhookId),
  };
}

/** The national (INR) gateway. PayPal is never it: it is the international gateway, switched on by `paypalEnabled`. */
function activeProviderOf(row: BillingRow | undefined): "razorpay" | "cashfree" {
  return row?.provider === "cashfree" ? "cashfree" : "razorpay";
}

async function loadRow(db: Db): Promise<BillingRow | undefined> {
  const [row] = await db.select().from(schema.platformBillingSettings).where(eq(schema.platformBillingSettings.id, "default")).limit(1);
  return row;
}

/**
 * The credentials the billing code should use right now: the saved keys of the active mode when billing is enabled,
 * else the legacy env vars (ADR-014), else null (billing disabled, reported honestly by callers).
 */
export async function loadPlatformBillingCredentials(db: Db, provider?: BillingProviderId): Promise<BillingCredentials | null> {
  const row = await loadRow(db);
  const which = provider ?? activeProviderOf(row);
  if (row?.enabled) {
    const mode = row.mode === "live" ? "live" : "test";
    if (which === "paypal") {
      if (!row.paypalEnabled) return null;
      const clientId = mode === "test" ? row.paypalTestClientId : row.paypalLiveClientId;
      const secret = mode === "test" ? safeDecrypt(row.paypalTestSecretCiphertext, row.paypalTestSecretIv) : safeDecrypt(row.paypalLiveSecretCiphertext, row.paypalLiveSecretIv);
      const webhookId = mode === "test" ? row.paypalTestWebhookId : row.paypalLiveWebhookId;
      if (clientId && secret) return { provider: "paypal", keyId: clientId, keySecret: secret, webhookSecret: webhookId ?? null, mode, source: "database" };
      return null;
    }
    if (which === "cashfree") {
      const clientId = mode === "test" ? row.cashfreeTestClientId : row.cashfreeLiveClientId;
      const secret = mode === "test" ? safeDecrypt(row.cashfreeTestSecretCiphertext, row.cashfreeTestSecretIv) : safeDecrypt(row.cashfreeLiveSecretCiphertext, row.cashfreeLiveSecretIv);
      // Cashfree signs its webhooks with the client secret, so the secret doubles as the webhook secret.
      if (clientId && secret) return { provider: "cashfree", keyId: clientId, keySecret: secret, webhookSecret: secret, mode, source: "database" };
      return null;
    }
    const keyId = mode === "test" ? row.testKeyId : row.liveKeyId;
    const secret = mode === "test" ? safeDecrypt(row.testSecretCiphertext, row.testSecretIv) : safeDecrypt(row.liveSecretCiphertext, row.liveSecretIv);
    const webhook = mode === "test" ? safeDecrypt(row.testWebhookCiphertext, row.testWebhookIv) : safeDecrypt(row.liveWebhookCiphertext, row.liveWebhookIv);
    if (keyId && secret) return { provider: "razorpay", keyId, keySecret: secret, webhookSecret: webhook, mode, source: "database" };
  }
  if (which === "cashfree" || which === "paypal") return null;
  const envKeyId = process.env.RAZORPAY_PLATFORM_KEY_ID?.trim();
  const envSecret = process.env.RAZORPAY_PLATFORM_KEY_SECRET?.trim();
  if (envKeyId && envSecret) {
    return {
      provider: "razorpay",
      keyId: envKeyId,
      keySecret: envSecret,
      webhookSecret: process.env.RAZORPAY_PLATFORM_WEBHOOK_SECRET?.trim() || null,
      mode: envKeyId.startsWith("rzp_live_") ? "live" : "test",
      source: "env",
    };
  }
  return null;
}

/**
 * The gateways to try, in order, for a store in this region (docs/EMBEDDED-CHECKOUT-PLAN.md section 5.2): the primary first, then
 * the backup when it is switched on. Only gateways that can charge right now are returned (switched on, keys saved for the
 * active mode). The caller falls through to the next one when the primary cannot create the payment; a subscription that
 * already exists is never moved, and a store is never charged by two gateways for one plan.
 *   national (India, INR):          primary razorpay | cashfree, backup the other
 *   international (outside, USD):   primary razorpay (default) | paypal, backup the other
 */
export async function resolveBillingGateways(db: Db, region: "national" | "international"): Promise<BillingProviderId[]> {
  const row = await loadRow(db);
  let order: BillingProviderId[];
  let backup: boolean;
  if (region === "national") {
    const primary = activeProviderOf(row);
    order = primary === "cashfree" ? ["cashfree", "razorpay"] : ["razorpay", "cashfree"];
    backup = row?.nationalBackupEnabled ?? true;
  } else {
    // Razorpay is the default for stores outside India too (owner decision 2026-12-06: the account takes international cards).
    // PayPal is primary only when Super Admin chose it.
    const primary = row?.internationalProvider === "paypal" ? "paypal" : "razorpay";
    order = primary === "razorpay" ? ["razorpay", "paypal"] : ["paypal", "razorpay"];
    backup = row?.internationalBackupEnabled ?? true;
  }
  const wanted = backup ? order : order.slice(0, 1);
  const usable: BillingProviderId[] = [];
  for (const g of wanted) {
    if (await loadPlatformBillingCredentials(db, g)) usable.push(g);
  }
  return usable;
}

function trialPolicyOf(row: BillingRow | undefined): TrialPolicy {
  return { enabled: row?.trialEnabled ?? true, days: row?.trialDays ?? DEFAULT_TRIAL_DAYS };
}

/**
 * The free trial a new store gets. `days` is what applies right now: the configured days when the trial is on, 0 when it is off.
 * Read by signup and by the platform when it creates a store.
 */
export async function loadTrialPolicy(db: Db): Promise<TrialPolicy & { effectiveDays: number }> {
  const policy = trialPolicyOf(await loadRow(db));
  return { ...policy, effectiveDays: policy.enabled ? policy.days : 0 };
}

export interface IntroOffer {
  enabled: boolean;
  /** How many months the intro price runs after the trial. */
  months: number;
  /** The intro price per month in paise (India). */
  pricePaise: number;
}

/** The introductory offer after the free trial (Super Admin, Platform billing). Off unless the owner turned it on. */
export async function loadIntroOffer(db: Db): Promise<IntroOffer> {
  const row = await loadRow(db);
  return { enabled: row?.introEnabled ?? false, months: row?.introMonths ?? 2, pricePaise: row?.introPricePaise ?? 9900 };
}

function invoiceProfileOf(row: BillingRow | undefined): InvoiceProfile {
  return {
    legalName: row?.invoiceLegalName ?? null,
    address: row?.invoiceAddress ?? null,
    state: row?.invoiceState ?? null,
    gstin: row?.invoiceGstin ?? null,
    sac: row?.invoiceSac ?? null,
    gstRateBps: row?.gstRateBps ?? 1800,
  };
}

/** The platform's invoice issuer details and tax rate (read by the billing webhook and the invoice PDF). */
export async function loadInvoiceProfile(db: Db): Promise<InvoiceProfile> {
  return invoiceProfileOf(await loadRow(db));
}

export async function getPlatformBillingSettings(rt: Runtime, staffUserId: string): Promise<PlatformBillingSettingsView> {
  await assertPlatformStaff(rt, staffUserId);
  const row = await loadRow(rt._db.db);
  const creds = await loadPlatformBillingCredentials(rt._db.db, "razorpay");
  return {
    provider: activeProviderOf(row),
    paypalEnabled: row?.paypalEnabled ?? false,
    internationalProvider: row?.internationalProvider === "paypal" ? "paypal" : "razorpay",
    nationalBackupEnabled: row?.nationalBackupEnabled ?? true,
    internationalBackupEnabled: row?.internationalBackupEnabled ?? true,
    mode: row?.mode === "live" ? "live" : "test",
    enabled: row?.enabled ?? false,
    graceDays: row?.graceDays ?? 7,
    test: keySet(row, "test"),
    live: keySet(row, "live"),
    cashfree: { test: cashfreeKeySet(row, "test"), live: cashfreeKeySet(row, "live") },
    paypal: { test: paypalKeySet(row, "test"), live: paypalKeySet(row, "live") },
    trial: trialPolicyOf(row),
    intro: { enabled: row?.introEnabled ?? false, months: row?.introMonths ?? 2, pricePaise: row?.introPricePaise ?? 9900 },
    invoice: invoiceProfileOf(row),
    webhookUrl: webhookUrl(),
    cashfreeWebhookUrl: webhookUrl("/cashfree"),
    paypalWebhookUrl: webhookUrl("/paypal"),
    usingEnvFallback: creds?.source === "env",
    lastTestAt: row?.lastTestAt ? row.lastTestAt.toISOString() : null,
    lastTestStatus: row?.lastTestStatus === "success" || row?.lastTestStatus === "failed" ? row.lastTestStatus : null,
    lastTestError: row?.lastTestError ?? null,
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

type KeyColumns = {
  keyId: "testKeyId" | "liveKeyId";
  secretCt: "testSecretCiphertext" | "liveSecretCiphertext";
  secretIv: "testSecretIv" | "liveSecretIv";
  webhookCt: "testWebhookCiphertext" | "liveWebhookCiphertext";
  webhookIv: "testWebhookIv" | "liveWebhookIv";
};
type CashfreeColumns = {
  clientId: "cashfreeTestClientId" | "cashfreeLiveClientId";
  secretCt: "cashfreeTestSecretCiphertext" | "cashfreeLiveSecretCiphertext";
  secretIv: "cashfreeTestSecretIv" | "cashfreeLiveSecretIv";
};
type PayPalColumns = {
  clientId: "paypalTestClientId" | "paypalLiveClientId";
  secretCt: "paypalTestSecretCiphertext" | "paypalLiveSecretCiphertext";
  secretIv: "paypalTestSecretIv" | "paypalLiveSecretIv";
  webhookId: "paypalTestWebhookId" | "paypalLiveWebhookId";
};
const CASHFREE_COLUMNS: Record<BillingMode, CashfreeColumns> = {
  test: { clientId: "cashfreeTestClientId", secretCt: "cashfreeTestSecretCiphertext", secretIv: "cashfreeTestSecretIv" },
  live: { clientId: "cashfreeLiveClientId", secretCt: "cashfreeLiveSecretCiphertext", secretIv: "cashfreeLiveSecretIv" },
};
const PAYPAL_COLUMNS: Record<BillingMode, PayPalColumns> = {
  test: { clientId: "paypalTestClientId", secretCt: "paypalTestSecretCiphertext", secretIv: "paypalTestSecretIv", webhookId: "paypalTestWebhookId" },
  live: { clientId: "paypalLiveClientId", secretCt: "paypalLiveSecretCiphertext", secretIv: "paypalLiveSecretIv", webhookId: "paypalLiveWebhookId" },
};
const COLUMNS: Record<BillingMode, KeyColumns> = {
  test: { keyId: "testKeyId", secretCt: "testSecretCiphertext", secretIv: "testSecretIv", webhookCt: "testWebhookCiphertext", webhookIv: "testWebhookIv" },
  live: { keyId: "liveKeyId", secretCt: "liveSecretCiphertext", secretIv: "liveSecretIv", webhookCt: "liveWebhookCiphertext", webhookIv: "liveWebhookIv" },
};

/**
 * Saves billing settings. Platform owner only (it moves money). Only field names are written to the audit log, never
 * values. Enabling billing or switching to live needs that mode's key id and secret to be saved first.
 */
export async function updatePlatformBillingSettings(
  rt: Runtime,
  staffUserId: string,
  input: UpdateBillingSettingsInput,
  meta?: AuditMeta,
): Promise<{ ok: true }> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role, "platform_owner", "change platform billing settings");

  if (input.graceDays !== undefined && (!Number.isInteger(input.graceDays) || input.graceDays < 0 || input.graceDays > 30)) {
    throw new Error("Bad Request: the grace period is 0 to 30 days");
  }

  return rt._db.db.transaction(async (tx) => {
    const [existing] = await tx.select().from(schema.platformBillingSettings).where(eq(schema.platformBillingSettings.id, "default")).for("update").limit(1);

    const values: Partial<typeof schema.platformBillingSettings.$inferInsert> = {};
    const changed: string[] = [];

    for (const mode of ["test", "live"] as const) {
      const keys = input[mode];
      if (!keys) continue;
      const col = COLUMNS[mode];
      if (keys.keyId !== undefined && keys.keyId.trim()) {
        const keyId = keys.keyId.trim();
        if (!keyId.startsWith(KEY_PREFIX[mode])) throw new Error(`Bad Request: a ${mode} key id starts with ${KEY_PREFIX[mode]}`);
        values[col.keyId] = keyId;
        changed.push(`${mode}.keyId`);
      }
      if (keys.keySecret !== undefined && keys.keySecret.trim()) {
        const enc = encryptSecret(keys.keySecret.trim());
        values[col.secretCt] = enc.ciphertext;
        values[col.secretIv] = enc.iv;
        changed.push(`${mode}.keySecret`);
      }
      if (keys.webhookSecret !== undefined && keys.webhookSecret.trim()) {
        const enc = encryptSecret(keys.webhookSecret.trim());
        values[col.webhookCt] = enc.ciphertext;
        values[col.webhookIv] = enc.iv;
        changed.push(`${mode}.webhookSecret`);
      }
    }
    for (const mode of ["test", "live"] as const) {
      const keys = input.cashfree?.[mode];
      if (!keys) continue;
      const cols = CASHFREE_COLUMNS[mode];
      if (keys.clientId !== undefined && keys.clientId.trim()) {
        values[cols.clientId] = keys.clientId.trim();
        changed.push(`cashfree.${mode}.clientId`);
      }
      if (keys.clientSecret !== undefined && keys.clientSecret.trim()) {
        const secret = keys.clientSecret.trim();
        if (!cashfreeSecretMatchesMode(secret, mode)) {
          throw new Error(`Bad Request: that looks like a ${mode === "live" ? "test" : "production"} secret. Put ${mode} secrets in the ${mode} box`);
        }
        const enc = encryptSecret(secret);
        values[cols.secretCt] = enc.ciphertext;
        values[cols.secretIv] = enc.iv;
        changed.push(`cashfree.${mode}.clientSecret`);
      }
    }
    for (const mode of ["test", "live"] as const) {
      const keys = input.paypal?.[mode];
      if (!keys) continue;
      const cols = PAYPAL_COLUMNS[mode];
      if (keys.clientId !== undefined && keys.clientId.trim()) {
        values[cols.clientId] = keys.clientId.trim();
        changed.push(`paypal.${mode}.clientId`);
      }
      if (keys.clientSecret !== undefined && keys.clientSecret.trim()) {
        const secret = keys.clientSecret.trim();
        const enc = encryptSecret(secret);
        values[cols.secretCt] = enc.ciphertext;
        values[cols.secretIv] = enc.iv;
        changed.push(`paypal.${mode}.clientSecret`);
      }
      if (keys.webhookId !== undefined && keys.webhookId.trim()) {
        values[cols.webhookId] = keys.webhookId.trim();
        changed.push(`paypal.${mode}.webhookId`);
      }
    }
    if (input.trial) {
      const t = input.trial;
      if (t.days !== undefined) {
        if (!Number.isInteger(t.days) || t.days < 1 || t.days > 90) throw new Error("Bad Request: the trial is 1 to 90 days");
        values.trialDays = t.days;
        changed.push("trial.days");
      }
      if (t.enabled !== undefined) {
        values.trialEnabled = t.enabled;
        changed.push("trial.enabled");
      }
    }
    if (input.intro) {
      const i = input.intro;
      if (i.months !== undefined) {
        if (!Number.isInteger(i.months) || i.months < 1 || i.months > 12) throw new Error("Bad Request: the introductory price runs for 1 to 12 months");
        values.introMonths = i.months;
        changed.push("intro.months");
      }
      if (i.pricePaise !== undefined) {
        if (!Number.isInteger(i.pricePaise) || i.pricePaise < 100 || i.pricePaise > 10_000_000) throw new Error("Bad Request: the introductory price must be between 1 and 100000 rupees");
        values.introPricePaise = i.pricePaise;
        changed.push("intro.pricePaise");
      }
      if (i.enabled !== undefined) {
        values.introEnabled = i.enabled;
        changed.push("intro.enabled");
      }
    }
    if (input.graceDays !== undefined) {
      values.graceDays = input.graceDays;
      changed.push("graceDays");
    }
    if (input.invoice) {
      const inv = input.invoice;
      const text = (v: string | undefined, max: number) => (v === undefined ? undefined : v.trim().slice(0, max) || null);
      const legalName = text(inv.legalName, 200);
      const address = text(inv.address, 500);
      const state = text(inv.state, 80);
      const gstin = inv.gstin === undefined ? undefined : inv.gstin.trim().toUpperCase() || null;
      const sac = text(inv.sac, 12);
      if (gstin && !GSTIN_PATTERN.test(gstin)) throw new Error("Bad Request: that is not a valid GSTIN (15 characters, for example 27AAAAA0000A1Z5)");
      if (sac && !/^[0-9]{4,8}$/.test(sac)) throw new Error("Bad Request: the SAC is 4 to 8 digits");
      if (inv.gstRateBps !== undefined && (!Number.isInteger(inv.gstRateBps) || inv.gstRateBps < 0 || inv.gstRateBps > 2800)) {
        throw new Error("Bad Request: the tax rate is 0% to 28%");
      }
      if (legalName !== undefined) { values.invoiceLegalName = legalName; changed.push("invoice.legalName"); }
      if (address !== undefined) { values.invoiceAddress = address; changed.push("invoice.address"); }
      if (state !== undefined) { values.invoiceState = state; changed.push("invoice.state"); }
      if (gstin !== undefined) { values.invoiceGstin = gstin; changed.push("invoice.gstin"); }
      if (sac !== undefined) { values.invoiceSac = sac; changed.push("invoice.sac"); }
      if (inv.gstRateBps !== undefined) { values.gstRateBps = inv.gstRateBps; changed.push("invoice.gstRateBps"); }
    }

    if ((input.provider as string | undefined) === "paypal") {
      throw new Error("Bad Request: PayPal is the international gateway and is switched on separately; the national gateway is Razorpay or Cashfree");
    }
    const merged = { ...(existing ?? {}), ...values } as BillingRow;
    const mode = input.mode ?? (existing?.mode === "live" ? "live" : "test");
    const enabled = input.enabled ?? existing?.enabled ?? false;
    const provider = input.provider ?? activeProviderOf(existing);
    const paypalEnabled = input.paypalEnabled ?? existing?.paypalEnabled ?? false;
    const col = COLUMNS[mode];
    const cf = CASHFREE_COLUMNS[mode];
    const pp = PAYPAL_COLUMNS[mode];
    const hasNationalKeys =
      provider === "cashfree"
        ? Boolean(merged[cf.clientId] && merged[cf.secretCt] && merged[cf.secretIv])
        : Boolean(merged[col.keyId] && merged[col.secretCt] && merged[col.secretIv]);
    const hasPayPalKeys = Boolean(merged[pp.clientId] && merged[pp.secretCt] && merged[pp.secretIv]);
    const gateway = provider === "cashfree" ? "Cashfree" : "Razorpay";
    const nationalKeysText = `${provider === "cashfree" ? "Cashfree " : ""}${mode} ${provider === "cashfree" ? "App ID and secret" : "key id and secret"}`;
    if (input.provider !== undefined && input.provider !== activeProviderOf(existing) && !hasNationalKeys) {
      throw new Error(`Bad Request: save the ${nationalKeysText} before switching to ${gateway}`);
    }
    const internationalProvider = input.internationalProvider ?? (existing?.internationalProvider === "paypal" ? "paypal" : "razorpay");
    const nationalBackupEnabled = input.nationalBackupEnabled ?? existing?.nationalBackupEnabled ?? true;
    const internationalBackupEnabled = input.internationalBackupEnabled ?? existing?.internationalBackupEnabled ?? true;
    // Razorpay can bill stores outside India (USD cards) from the same account, so it needs the same key set as the national Razorpay.
    const hasRazorpayKeys = Boolean(merged[col.keyId] && merged[col.secretCt] && merged[col.secretIv]);
    if (input.internationalProvider === "razorpay" && !hasRazorpayKeys) {
      throw new Error(`Bad Request: save the Razorpay ${mode} key id and secret before making Razorpay the international gateway`);
    }
    if (input.paypalEnabled === true && !hasPayPalKeys) {
      throw new Error(`Bad Request: save the PayPal ${mode} Client ID and Secret before switching PayPal on`);
    }
    // Billing (or live mode) needs at least one gateway that can actually charge: the national one, or PayPal when it is on.
    if ((enabled || input.mode === "live") && !hasNationalKeys && !(paypalEnabled && hasPayPalKeys)) {
      throw new Error(`Bad Request: save the ${nationalKeysText} before ${input.mode === "live" ? "switching to live mode" : "enabling billing"}`);
    }
    if (input.provider !== undefined && input.provider !== activeProviderOf(existing)) changed.push("provider");
    if (input.paypalEnabled !== undefined && input.paypalEnabled !== (existing?.paypalEnabled ?? false)) changed.push("paypalEnabled");
    if (input.internationalProvider !== undefined && input.internationalProvider !== (existing?.internationalProvider ?? "razorpay")) changed.push("internationalProvider");
    if (input.nationalBackupEnabled !== undefined && input.nationalBackupEnabled !== (existing?.nationalBackupEnabled ?? true)) changed.push("nationalBackupEnabled");
    if (input.internationalBackupEnabled !== undefined && input.internationalBackupEnabled !== (existing?.internationalBackupEnabled ?? true)) changed.push("internationalBackupEnabled");
    if (input.mode !== undefined && input.mode !== (existing?.mode ?? "test")) changed.push("mode");
    if (input.enabled !== undefined && input.enabled !== (existing?.enabled ?? false)) changed.push("enabled");

    await tx
      .insert(schema.platformBillingSettings)
      .values({ id: "default", ...values, provider, paypalEnabled, internationalProvider, nationalBackupEnabled, internationalBackupEnabled, mode, enabled, updatedBy: staffUserId, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.platformBillingSettings.id,
        set: { ...values, provider, paypalEnabled, internationalProvider, nationalBackupEnabled, internationalBackupEnabled, mode, enabled, updatedBy: staffUserId, updatedAt: new Date() },
      });

    await writePlatformAudit(tx, staffUserId, "platform_billing.updated", "platform_billing", "default", null, { changedFields: changed, provider, paypalEnabled, internationalProvider, nationalBackupEnabled, internationalBackupEnabled, mode, enabled, ...(input.trial ? { trial: { enabled: values.trialEnabled ?? existing?.trialEnabled ?? true, days: values.trialDays ?? existing?.trialDays ?? DEFAULT_TRIAL_DAYS } } : {}), ...(input.intro ? { intro: { enabled: values.introEnabled ?? existing?.introEnabled ?? false, months: values.introMonths ?? existing?.introMonths ?? 2, pricePaise: values.introPricePaise ?? existing?.introPricePaise ?? 9900 } } : {}) }, meta);
    return { ok: true as const };
  });
}

export interface BillingConnectionTestResult {
  ok: boolean;
  mode: BillingMode;
  provider: BillingProviderId;
  error?: string | undefined;
}

/**
 * Checks the saved keys of a gateway and mode (read-only; no money moves). Records the result. The fetch is
 * injectable so tests never call the network.
 */
export async function testPlatformBillingConnection(
  rt: Runtime,
  staffUserId: string,
  input: { mode?: BillingMode | undefined; provider?: BillingProviderId | undefined } = {},
  meta?: AuditMeta,
  fetchImpl: typeof fetch = fetch,
): Promise<BillingConnectionTestResult> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role, "platform_owner", "test platform billing keys");
  const row = await loadRow(rt._db.db);
  const mode: BillingMode = input.mode ?? (row?.mode === "live" ? "live" : "test");
  const provider = input.provider ?? activeProviderOf(row);

  let result: BillingConnectionTestResult;
  if (provider === "paypal") {
    const cols = PAYPAL_COLUMNS[mode];
    const clientId = row?.[cols.clientId] ?? null;
    const secret = safeDecrypt(row?.[cols.secretCt] ?? null, row?.[cols.secretIv] ?? null);
    if (!clientId || !secret) {
      result = { ok: false, mode, provider, error: `Save the PayPal ${mode} Client ID and Secret first.` };
    } else {
      const r = await new PayPalProvider({ clientId, clientSecret: secret, mode: mode === "live" ? "live" : "sandbox", fetchFn: fetchImpl }).testConnection();
      result = { ok: r.ok, mode, provider, ...(r.error ? { error: r.error } : {}) };
    }
  } else if (provider === "cashfree") {
    const cols = CASHFREE_COLUMNS[mode];
    const clientId = row?.[cols.clientId] ?? null;
    const secret = safeDecrypt(row?.[cols.secretCt] ?? null, row?.[cols.secretIv] ?? null);
    if (!clientId || !secret) {
      result = { ok: false, mode, provider, error: `Save the Cashfree ${mode} App ID and secret first.` };
    } else {
      const r = await new CashfreeProvider({ clientId, clientSecret: secret, mode, fetchFn: fetchImpl }).testConnection();
      result = { ok: r.ok, mode, provider, ...(r.error ? { error: r.error } : {}) };
    }
  } else {
    const col = COLUMNS[mode];
    const keyId = row?.[col.keyId] ?? null;
    const secret = safeDecrypt(row?.[col.secretCt] ?? null, row?.[col.secretIv] ?? null);
    if (!keyId || !secret) {
      result = { ok: false, mode, provider, error: `Save the ${mode} key id and secret first.` };
    } else {
      try {
        const res = await fetchImpl("https://api.razorpay.com/v1/plans?count=1", {
          headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString("base64")}` },
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) result = { ok: true, mode, provider };
        else if (res.status === 401) result = { ok: false, mode, provider, error: "Razorpay rejected these keys (401). Check the key id and secret belong to the same mode and account." };
        else result = { ok: false, mode, provider, error: `Razorpay answered ${res.status}. Subscriptions may not be enabled on this account.` };
      } catch {
        result = { ok: false, mode, provider, error: "Could not reach Razorpay. Try again." };
      }
    }
  }

  await rt._db.db.transaction(async (tx) => {
    if (row) {
      await tx
        .update(schema.platformBillingSettings)
        .set({ lastTestAt: new Date(), lastTestStatus: result.ok ? "success" : "failed", lastTestError: result.error ?? null })
        .where(eq(schema.platformBillingSettings.id, "default"));
    }
    await writePlatformAudit(tx, staffUserId, "platform_billing.tested", "platform_billing", "default", null, { provider, mode, ok: result.ok }, meta);
  });
  return result;
}

export interface BillingWebhookDelivery {
  id: string;
  gateway: "razorpay" | "cashfree" | "paypal";
  eventType: string;
  /** False when the signature did not match the saved secret (the delivery was refused). */
  signatureValid: boolean;
  status: string;
  error: string | null;
  attempts: number;
  receivedAt: string;
  updatedAt: string;
}

/**
 * The latest gateway webhooks for platform billing (accepted, failed, and the last refused one per gateway), so the owner can see
 * whether the gateway is reaching us and whether the saved secret matches. Platform staff only; bodies are never shown.
 */
export async function listBillingWebhookDeliveries(rt: Runtime, staffUserId: string): Promise<BillingWebhookDelivery[]> {
  await assertPlatformStaff(rt, staffUserId);
  const rows = await rt._db.db
    .select()
    .from(schema.webhookInbox)
    .where(inArray(schema.webhookInbox.provider, ["razorpay_platform", "cashfree_platform", "paypal_platform"]))
    .orderBy(desc(schema.webhookInbox.updatedAt))
    .limit(25);
  return rows.map((r) => {
    const payload = (r.payloadSanitized ?? {}) as { type?: unknown; event?: unknown; event_type?: unknown };
    return {
      id: r.id,
      gateway: r.provider === "paypal_platform" ? "paypal" : r.provider === "cashfree_platform" ? "cashfree" : "razorpay",
      eventType: String(payload.type ?? payload.event ?? payload.event_type ?? "unknown").slice(0, 80),
      signatureValid: r.signatureValid,
      status: r.status,
      error: r.error,
      attempts: r.attempts,
      receivedAt: r.receivedAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  });
}
