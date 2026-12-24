import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { desc, eq, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import { PlanAndBillingView } from "@bs/contracts";
import {
  cancelPlanSubscription,
  createRuntime,
  endDueCashfreeCancellations,
  getAdminMe,
  getPlanAndBilling,
  listBillingWebhooks,
  getPlatformBillingSettings,
  handleCashfreeBillingWebhook,
  handlePlatformBillingWebhook,
  provisionTenant,
  subscribeToPlan,
  testPlatformBillingConnection,
  updatePlatformBillingSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

/** ADR-037: Cashfree as the second platform billing gateway. Real database; Cashfree is faked at fetch. */

let env: TestDb;
let rt: Runtime;
let owner: string;
let seq = 0;

const CF_SECRET = "cfsk_ma_test_platform_secret_12345";
const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;

async function resetBilling() {
  await rt._db.db.execute(sql`DELETE FROM platform_razorpay_plans`);
  await rt._db.db.execute(sql`DELETE FROM platform_billing_settings`);
}

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}
let calls: Call[] = [];

function fakeCashfree() {
  calls = [];
  return vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body });
    if (url.endsWith("/pg/subscriptions")) {
      return new Response(JSON.stringify({ subscription_id: body.subscription_id, subscription_session_id: `sess_${++seq}`, subscription_status: "INITIALIZED" }), { status: 200 });
    }
    if (url.endsWith("/manage")) return new Response(JSON.stringify({ subscription_status: "CANCELLED" }), { status: 200 });
    if (url.includes("/orders/bs_connection_probe")) return new Response(JSON.stringify({ message: "order not found", code: "order_not_found" }), { status: 404 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch);
}

async function makeStore() {
  const slug = `cf-store-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "starter", owner: { email: `owner-${slug}@test.com`, name: "Owner One" }, source: "platform_admin" });
  const ctx: TenantContext = {
    tenantId: r.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: r.ownerId },
    roles: ["store_owner"],
    permissions: [...STORE_PERMISSIONS],
    requestId: `req-${slug}`,
  };
  return { ...r, ctx };
}

const enableCashfree = () =>
  updatePlatformBillingSettings(rt, owner, { provider: "cashfree", enabled: true, cashfree: { test: { clientId: "TEST10000001", clientSecret: CF_SECRET } } });

const stamp = "1700000000";
const post = (payload: unknown, opts: { secret?: string } = {}) => {
  const rawBody = JSON.stringify(payload);
  const signature = createHmac("sha256", opts.secret ?? CF_SECRET).update(`${stamp}${rawBody}`).digest("base64");
  return { rawBody, signature, timestamp: stamp };
};

async function latestSub(tenantId: string) {
  const [s] = await rt._db.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)).orderBy(desc(schema.subscriptions.createdAt)).limit(1);
  return s!;
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  owner = (await seedPlatformStaff(rt._db.db, { email: "cf-owner@platform.test", role: "platform_owner" })).userId;
  delete process.env.RAZORPAY_PLATFORM_KEY_ID;
  delete process.env.RAZORPAY_PLATFORM_KEY_SECRET;
  await resetBilling();
}, 180_000);

afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  // CI shares one database across test files: the dunning sweep must not see this file's past-due subscription.
  await rt._db.db.execute(sql`DELETE FROM platform_invoices WHERE subscription_id IN (SELECT id FROM subscriptions WHERE provider = 'cashfree')`);
  await rt._db.db.execute(sql`DELETE FROM subscriptions WHERE provider = 'cashfree'`);
  await resetBilling();
  await rt?.close();
  await env?.stop();
});

describe("C1 Cashfree credentials in Super Admin", () => {
  it("saves keys encrypted and masked, never leaks the secret, and audits field names only", async () => {
    await updatePlatformBillingSettings(rt, owner, { cashfree: { test: { clientId: "TEST10000001", clientSecret: CF_SECRET } } });
    const v = await getPlatformBillingSettings(rt, owner);
    expect(v.provider).toBe("razorpay"); // saving keys does not switch the gateway
    expect(v.cashfree.test).toEqual({ keyId: "TEST10000001", secretConfigured: true, secretLastFour: "2345", webhookSecretConfigured: true });
    expect(v.cashfree.live.secretConfigured).toBe(false);
    expect(v.cashfreeWebhookUrl).toMatch(/\/api\/webhooks\/platform-billing\/cashfree$/);
    expect(JSON.stringify(v)).not.toContain(CF_SECRET);

    const audits = await rt._db.db.select().from(schema.platformAuditLogs).where(eq(schema.platformAuditLogs.action, "platform_billing.updated"));
    expect(JSON.stringify(audits)).not.toContain(CF_SECRET);
    expect(JSON.stringify(audits)).toContain("cashfree.test.clientSecret");
  });

  it("refuses a secret of the wrong mode, and switching to Cashfree without keys", async () => {
    expect(await errorOf(updatePlatformBillingSettings(rt, owner, { cashfree: { live: { clientId: "APP1", clientSecret: "cfsk_ma_test_oops_1234" } } }))).toMatch(/test secret/);
    await resetBilling();
    expect(await errorOf(updatePlatformBillingSettings(rt, owner, { provider: "cashfree" }))).toMatch(/save the Cashfree test App ID and secret/);
  });

  it("switches the active gateway and tests the connection read-only against the sandbox", async () => {
    await enableCashfree();
    fakeCashfree();
    const r = await testPlatformBillingConnection(rt, owner, {});
    expect(r).toEqual({ ok: true, mode: "test", provider: "cashfree" });
    expect(calls[0]!.url).toBe("https://sandbox.cashfree.com/pg/orders/bs_connection_probe");
    expect(calls[0]!.headers["x-client-id"]).toBe("TEST10000001");
    expect((await getPlatformBillingSettings(rt, owner)).provider).toBe("cashfree");

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));
    const bad = await testPlatformBillingConnection(rt, owner, {});
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/rejected/);
  });
});

describe("C2 subscribe, charge and cancel through Cashfree", () => {
  it("creates an inline-plan subscription that waits for the trial to end, needs a phone, and tags the store", async () => {
    await resetBilling();
    await enableCashfree();
    const store = await makeStore();
    fakeCashfree();

    expect(await errorOf(subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly" }))).toMatch(/phone number/);
    expect(calls).toHaveLength(0);

    const res = await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly", phone: "+91 98765-43210", returnUrl: "https://evil.example.com/x" });
    expect(res.checkoutUrl).toBeNull();
    expect(res.checkoutSession).toMatchObject({ gateway: "cashfree", mode: "test" });
    expect(res.firstChargeAt).not.toBeNull(); // the 14-day trial is respected

    const call = calls.find((c) => c.url.endsWith("/pg/subscriptions"))!;
    const [starter] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "starter"));
    expect(call.body).toMatchObject({
      customer_details: { customer_email: expect.stringContaining("@test.com"), customer_phone: "9876543210" },
      plan_details: { plan_type: "PERIODIC", plan_amount: starter!.priceMonthlyPaise / 100, plan_interval_type: "MONTH", plan_intervals: 1 },
      subscription_tags: { tenant_id: store.tenantId, plan_code: "starter" },
    });
    expect(call.body.subscription_first_charge_time).toBeTruthy();
    expect((call.body.subscription_meta as Record<string, unknown>).return_url).toBeUndefined(); // foreign return URLs are dropped
    const sub = await latestSub(store.tenantId);
    expect(sub).toMatchObject({ provider: "cashfree", status: "trialing", providerSubscriptionId: call.body.subscription_id });
  });

  it("sends a UUID idempotency key and shows Cashfree's own message when it rejects the subscription", async () => {
    const store = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const ok = calls.find((c) => c.url.endsWith("/pg/subscriptions"))!;
    expect(ok.headers["x-idempotency-key"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect((ok.body.authorization_details as { payment_methods: string[] }).payment_methods).toEqual(["upi", "card"]);

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ message: "customer_phone is invalid", code: "customer_details.customer_phone_invalid", type: "invalid_request_error" }), { status: 400 }));
    const other = await makeStore();
    const err = await errorOf(subscribeToPlan(rt, other.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" }));
    expect(err).toBe("Bad Request: Cashfree said: customer_phone is invalid (customer_details.customer_phone_invalid)");
  });

  it("verifies the signature, ignores the refunded authorisation payment, then activates and invoices once per payment", async () => {
    const store = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "yearly", phone: "9876543210" });
    const sub = await latestSub(store.tenantId);
    const subId = sub.providerSubscriptionId!;
    const [starter] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "starter"));

    const wrong = post({ type: "SUBSCRIPTION_PAYMENT_SUCCESS", data: {} }, { secret: "other-secret" });
    expect(await errorOf(handleCashfreeBillingWebhook(rt, wrong))).toMatch(/Invalid platform billing webhook signature/);

    const auth = await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_PAYMENT_SUCCESS", data: { subscription_id: subId, payment_type: "AUTH", cf_payment_id: 1, payment_amount: 1 } }));
    expect(auth.actionTaken).toBe("subscription_authorised_noted"); // the 1 rupee mandate check is not a plan charge
    expect((await latestSub(store.tenantId)).status).toBe("trialing");

    const charge = post({ type: "SUBSCRIPTION_PAYMENT_SUCCESS", data: { subscription_id: subId, payment_type: "CHARGE", cf_payment_id: 555001, payment_amount: starter!.priceYearlyPaise / 100 } });
    const first = await handleCashfreeBillingWebhook(rt, charge);
    expect(first.actionTaken).toBe("subscription_activated_and_invoiced");
    const dup = await handleCashfreeBillingWebhook(rt, charge);
    expect(dup.duplicate).toBe(true);

    const after = await latestSub(store.tenantId);
    expect(after.status).toBe("active");
    expect(after.currentPeriodEnd!.getUTCFullYear()).toBe(after.currentPeriodStart!.getUTCFullYear() + 1); // a yearly plan
    const invoices = await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, store.tenantId));
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ amountPaise: starter!.priceYearlyPaise, providerPaymentId: "555001", status: "paid" });

    // The same payment arriving as a different event never makes a second invoice.
    await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_PAYMENT_SUCCESS", data: { subscription_id: subId, payment_type: "CHARGE", cf_payment_id: 555001, payment_amount: starter!.priceYearlyPaise / 100, payment_remarks: "retry" } }));
    expect(await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, store.tenantId))).toHaveLength(1);
  });

  it("marks a failed charge past due, and an authorised mandate does not activate the plan early", async () => {
    const store = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const subId = (await latestSub(store.tenantId)).providerSubscriptionId!;

    const authorised = await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_STATUS_CHANGED", data: { subscription_details: { subscription_id: subId, subscription_status: "ACTIVE" } } }));
    expect(authorised.actionTaken).toBe("subscription_authorised_noted");
    const afterAuth = await latestSub(store.tenantId);
    expect(afterAuth.status).toBe("trialing");
    expect(afterAuth.authorizedAt).not.toBeNull(); // automatic payment is now set up

    await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_PAYMENT_FAILED", data: { subscription_id: subId, payment_type: "CHARGE", cf_payment_id: 9, payment_amount: 100 } }));
    const failed = await latestSub(store.tenantId);
    expect(failed.status).toBe("past_due");
    expect(failed.pastDueSince).not.toBeNull();
  });

  it("shows an unconfirmed subscription as not authorised, notices the authorisation straight from Cashfree, and stopping it keeps the trial", async () => {
    const store = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const subId = (await latestSub(store.tenantId)).providerSubscriptionId!;

    // Created at Cashfree, authorisation not seen yet: the page still offers to set payment up.
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => {
      const url = String(input);
      if (url.endsWith(`/subscriptions/${subId}`)) return new Response(JSON.stringify({ subscription_status: "INITIALIZED" }), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch);
    const before = await getPlanAndBilling(rt, store.ctx);
    expect(before.billing).toMatchObject({ provider: "cashfree", hasSubscription: true, authorized: false });
    expect(before.billing.firstChargeAt).not.toBeNull();

    // The merchant finishes authorising and returns before any webhook: Cashfree says ACTIVE.
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => {
      const url = String(input);
      if (url.endsWith(`/subscriptions/${subId}`)) return new Response(JSON.stringify({ subscription_status: "ACTIVE", authorisation_details: { authorization_status: "ACTIVE" } }), { status: 200 });
      if (url.endsWith("/manage")) return new Response(JSON.stringify({ subscription_status: "CANCELLED" }), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch);
    expect((await getPlanAndBilling(rt, store.ctx)).billing.authorized).toBe(true);
    expect((await latestSub(store.tenantId)).authorizedAt).not.toBeNull();

    // Stopping automatic payment during the trial ends neither the trial nor the store's plan.
    const res = await cancelPlanSubscription(rt, store.ctx);
    expect(res.cancelAt).toBeNull();
    const after = await latestSub(store.tenantId);
    expect(after).toMatchObject({ status: "trialing", providerSubscriptionId: null, authorizedAt: null, cancelAt: null });
    // Cashfree's own "cancelled" event then finds no store to change.
    const ev = await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_STATUS_CHANGED", data: { subscription_details: { subscription_id: subId, subscription_status: "CANCELLED" } } }));
    expect(ev.actionTaken).toBe("subscription_cancelled");
    expect((await latestSub(store.tenantId)).status).toBe("trialing");
  });

  it("with the trial off a self-service store must pay first: the first cycle is taken at authorisation, and that payment opens the store", async () => {
    await updatePlatformBillingSettings(rt, owner, { trial: { enabled: false } });
    const slug = `cf-nopay-${++seq}`;
    const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "starter", owner: { email: `owner-${slug}@test.com`, name: "Owner One", password: "a long password 123" }, source: "self_service" });
    const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}` };
    expect((await getAdminMe(rt, r.ownerId)).stores.find((s) => s.tenantId === r.tenantId)?.paymentRequired).toBe(true);
    expect((await latestSub(r.tenantId)).paymentRequired).toBe(true);

    fakeCashfree();
    await subscribeToPlan(rt, ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const call = calls.find((c) => c.url.endsWith("/pg/subscriptions"))!;
    const [starter] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "starter"));
    // Nothing to wait for: the whole first cycle is the authorisation payment and is not refunded; renewals start a cycle later.
    expect(call.body.authorization_details).toMatchObject({ authorization_amount: starter!.priceMonthlyPaise / 100, authorization_amount_refund: false });
    const firstDebit = new Date(String(call.body.subscription_first_charge_time)).getTime();
    expect(firstDebit - Date.now()).toBeGreaterThan(27 * 24 * 3600 * 1000);

    const subId = (await latestSub(r.tenantId)).providerSubscriptionId!;
    const paid = post({ type: "SUBSCRIPTION_AUTH_STATUS", data: { subscription_id: subId, payment_type: "AUTH", payment_status: "SUCCESS", cf_payment_id: 880001, payment_amount: starter!.priceMonthlyPaise / 100 } });
    expect((await handleCashfreeBillingWebhook(rt, paid)).actionTaken).toBe("subscription_activated_and_invoiced");
    const after = await latestSub(r.tenantId);
    expect(after).toMatchObject({ status: "active", paymentRequired: false });
    expect((await getAdminMe(rt, r.ownerId)).stores.find((s) => s.tenantId === r.tenantId)?.paymentRequired).toBe(false);
    const inv = await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, r.tenantId));
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ amountPaise: starter!.priceMonthlyPaise, providerPaymentId: "880001" });

    await updatePlatformBillingSettings(rt, owner, { trial: { enabled: true } });
  });

  it("with the trial off and a free-months coupon, authorising the mandate opens the store (nothing is charged until the free period ends)", async () => {
    await updatePlatformBillingSettings(rt, owner, { trial: { enabled: false } });
    const slug = `cf-promo-${++seq}`;
    const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "starter", owner: { email: `owner-${slug}@test.com`, name: "Owner One", password: "a long password 123" }, source: "self_service" });
    const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}` };
    await rt._db.db.insert(schema.tenantPromotions).values({ tenantId: r.tenantId, kind: "free_months", durationMonths: 3, source: "staff", status: "active", endsAt: new Date(Date.now() + 90 * 24 * 3600 * 1000) });
    expect((await latestSub(r.tenantId)).paymentRequired).toBe(true);
    expect((await getPlanAndBilling(rt, ctx)).billing.freePeriodEndsAt).not.toBeNull();

    fakeCashfree();
    await subscribeToPlan(rt, ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    expect(calls.find((c) => c.url.endsWith("/pg/subscriptions"))!.body.authorization_details).toMatchObject({ authorization_amount: 1, authorization_amount_refund: true });

    const subId = (await latestSub(r.tenantId)).providerSubscriptionId!;
    // With the trial off the zero-day trial has already lapsed: the sweep made the store past due and restricted.
    await rt._db.db.execute(sql`UPDATE subscriptions SET status = 'past_due', past_due_since = now() WHERE tenant_id = ${r.tenantId}`);
    await rt._db.db.execute(sql`INSERT INTO tenant_size_tiers (tenant_id, tier) VALUES (${r.tenantId}, 'XS') ON CONFLICT (tenant_id) DO UPDATE SET tier = 'XS'`);
    // The 1 rupee mandate check is not a plan payment: no invoice, but the authorised mandate opens a store the free period covers.
    const auth = post({ type: "SUBSCRIPTION_AUTH_STATUS", data: { subscription_id: subId, payment_type: "AUTH", payment_status: "SUCCESS", cf_payment_id: 880101, payment_amount: 1 } });
    expect((await handleCashfreeBillingWebhook(rt, auth)).actionTaken).toBe("subscription_authorised_noted");
    const covered = await latestSub(r.tenantId);
    // Covered until the free period ends (not past due, not restricted); the first charge then makes it active.
    expect(covered).toMatchObject({ paymentRequired: false, status: "trialing", pastDueSince: null });
    expect(Math.abs(covered.currentPeriodEnd!.getTime() - (Date.now() + 90 * 24 * 3600 * 1000))).toBeLessThan(60_000);
    const tierRows = await rt._db.db.execute<{ tier: string }>(sql`SELECT tier FROM tenant_size_tiers WHERE tenant_id = ${r.tenantId}`);
    expect(tierRows.rows[0]?.tier).toBe("S");
    expect((await getAdminMe(rt, r.ownerId)).stores.find((s) => s.tenantId === r.tenantId)?.paymentRequired).toBe(false);
    expect(await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, r.tenantId))).toHaveLength(0);

    await updatePlatformBillingSettings(rt, owner, { trial: { enabled: true } });
  });

  it("a percent-off coupon discounts only the first payment (one use); a 100% coupon is a free period", async () => {
    await updatePlatformBillingSettings(rt, owner, { trial: { enabled: false } });
    const mk = async (kind: string, percentOff: number | null) => {
      const slug = `cf-pct-${++seq}`;
      const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "growth", owner: { email: `owner-${slug}@test.com`, name: "Owner One", password: "a long password 123" }, source: "self_service" });
      const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}` };
      await rt._db.db.insert(schema.tenantPromotions).values({ tenantId: r.tenantId, kind, percentOff, durationMonths: 12, source: "staff", status: "active", endsAt: new Date(Date.now() + 365 * 24 * 3600 * 1000) });
      return { r, ctx };
    };
    const [growth] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "growth"));

    const a = await mk("percent_off", 20);
    expect((await getPlanAndBilling(rt, a.ctx)).billing.firstPaymentCoupon).toEqual({ percentOff: 20, planCode: null });
    fakeCashfree();
    await subscribeToPlan(rt, a.ctx, { planCode: "growth", interval: "yearly", phone: "9876543210" });
    const body = calls.find((c) => c.url.endsWith("/pg/subscriptions"))!.body as { authorization_details: { authorization_amount: number }; plan_details: { plan_amount: number } };
    // The first payment is discounted; the recurring plan amount stays at the list price.
    expect(body.authorization_details.authorization_amount).toBe(Math.round(growth!.priceYearlyPaise * 0.8) / 100);
    expect(body.plan_details.plan_amount).toBe(growth!.priceYearlyPaise / 100);

    // Once a store has paid, the coupon no longer discounts anything.
    await rt._db.db.insert(schema.platformInvoices).values({ tenantId: a.r.tenantId, subscriptionId: (await latestSub(a.r.tenantId)).id, number: `T-${seq}`, amountPaise: 100, taxPaise: 0, status: "paid", issuedAt: new Date(), paidAt: new Date(), providerPaymentId: `pct-${seq}` });
    expect((await getPlanAndBilling(rt, a.ctx)).billing.firstPaymentCoupon).toBeNull();

    const b = await mk("percent_off", 100);
    fakeCashfree();
    await subscribeToPlan(rt, b.ctx, { planCode: "growth", interval: "monthly", phone: "9876543210" });
    expect(calls.find((c) => c.url.endsWith("/pg/subscriptions"))!.body.authorization_details).toMatchObject({ authorization_amount: 1, authorization_amount_refund: true });
    const subId = (await latestSub(b.r.tenantId)).providerSubscriptionId!;
    await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_AUTH_STATUS", data: { subscription_id: subId, payment_type: "AUTH", payment_status: "SUCCESS", cf_payment_id: 880201, payment_amount: 1 } }));
    expect(await latestSub(b.r.tenantId)).toMatchObject({ paymentRequired: false });

    await updatePlatformBillingSettings(rt, owner, { trial: { enabled: true } });
  });

  it("tells a store with no paid plan and no trial left to activate one, and lets a half-finished payment be stopped and redone", async () => {
    // A store created from Super Admin whose trial is still running is not asked to activate yet.
    const fresh = await makeStore();
    expect((await getPlanAndBilling(rt, fresh.ctx)).billing.activationRequired).toBe(false);

    // The stuck case: trial over (swept to past due), mandate authorised, nothing paid, nothing invoiced.
    const stuck = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, stuck.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const subId = (await latestSub(stuck.tenantId)).providerSubscriptionId!;
    await rt._db.db.update(schema.subscriptions).set({ status: "past_due", currentPeriodEnd: new Date(Date.now() - 1000), authorizedAt: new Date() }).where(eq(schema.subscriptions.tenantId, stuck.tenantId));
    const before = (await getPlanAndBilling(rt, stuck.ctx)).billing;
    expect(before).toMatchObject({ activationRequired: true, authorized: true, hasSubscription: true, firstChargeAt: null });

    // Stopping automatic payment drops the link (the store stays as it is) and the page offers the plan form again.
    const res = await cancelPlanSubscription(rt, stuck.ctx);
    expect(res.cancelAt).toBeNull();
    expect(calls.some((c) => c.url.endsWith(`/subscriptions/${subId}/manage`))).toBe(true);
    const after = (await getPlanAndBilling(rt, stuck.ctx)).billing;
    expect(after).toMatchObject({ activationRequired: true, authorized: false, hasSubscription: false });

    // A store that already paid once and is late is a dunning case, not an activation one.
    const paid = await makeStore();
    await rt._db.db.update(schema.subscriptions).set({ status: "past_due", pastDueSince: new Date() }).where(eq(schema.subscriptions.tenantId, paid.tenantId));
    const sub = await latestSub(paid.tenantId);
    await rt._db.db.insert(schema.platformInvoices).values({ tenantId: paid.tenantId, subscriptionId: sub.id, number: `T/${seq}/1`, amountPaise: 100, taxPaise: 15, status: "paid", issuedAt: new Date(), paidAt: new Date(), providerPaymentId: `p-${seq}` });
    expect((await getPlanAndBilling(rt, paid.ctx)).billing.activationRequired).toBe(false);
  });

  it("loads Plan and billing for a store on the restricted tier (a limit of 0 must not break the page)", async () => {
    const store = await makeStore();
    await rt._db.db.insert(schema.tenantSizeTiers).values({ tenantId: store.tenantId, tier: "XS" }).onConflictDoUpdate({ target: schema.tenantSizeTiers.tenantId, set: { tier: "XS" } });
    const view = await getPlanAndBilling(rt, store.ctx);
    const domains = view.usage.find((u) => u.key === "custom_domains")!;
    expect(domains.limit).toBe(0);
    expect(Number.isFinite(domains.percentUsed)).toBe(true);
    expect(view.usage.every((u) => Number.isFinite(u.percentUsed))).toBe(true);
    // What the server sends must pass the API contract, or the owner sees "Something went wrong".
    expect(PlanAndBillingView.safeParse(JSON.parse(JSON.stringify(view))).success).toBe(true);
  });

  it("notices the first payment straight from Cashfree when no webhook arrives, ignoring the 1 rupee mandate check", async () => {
    const store = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const subId = (await latestSub(store.tenantId)).providerSubscriptionId!;
    const [starter] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "starter"));
    await rt._db.db.update(schema.subscriptions).set({ status: "past_due", currentPeriodEnd: new Date(Date.now() - 1000) }).where(eq(schema.subscriptions.tenantId, store.tenantId));

    const cashfreeSays = (payment: Record<string, unknown>) => {
      vi.restoreAllMocks();
      vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => {
        const url = String(input);
        if (url.endsWith(`/subscriptions/${subId}/payments/auth-pay-1`)) return new Response(JSON.stringify(payment), { status: 200 });
        if (url.endsWith(`/subscriptions/${subId}`)) return new Response(JSON.stringify({ subscription_status: "ACTIVE", authorisation_details: { authorization_status: "ACTIVE", payment_id: "auth-pay-1" } }), { status: 200 });
        return new Response("{}", { status: 404 });
      }) as typeof fetch);
    };

    // Only the refunded 1 rupee check so far: authorised, but not paid.
    cashfreeSays({ cf_payment_id: 1, payment_status: "SUCCESS", payment_type: "AUTH", payment_amount: 1 });
    const before = await getPlanAndBilling(rt, store.ctx);
    expect(before.billing).toMatchObject({ authorized: true, activationRequired: true });
    expect(before.plan?.status).toBe("past_due");

    // The plan price was taken at authorisation: the page activates the store and invoices it once.
    cashfreeSays({ cf_payment_id: 990001, payment_status: "SUCCESS", payment_type: "AUTH", payment_amount: starter!.priceMonthlyPaise / 100 });
    const after = await getPlanAndBilling(rt, store.ctx);
    expect(after.plan?.status).toBe("active");
    expect(after.billing.activationRequired).toBe(false);
    expect(after.invoices).toHaveLength(1);
    expect(after.invoices[0]).toMatchObject({ amountPaise: starter!.priceMonthlyPaise, status: "paid" });
    await getPlanAndBilling(rt, store.ctx);
    expect((await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, store.tenantId)))).toHaveLength(1);
  });

  it("shows refused and processed webhook deliveries to platform staff, one bounded row for refused ones", async () => {
    const before = (await listBillingWebhooks(rt, owner, { gateway: "cashfree", page: 1, pageSize: 100 })).rows.length;
    const bad = post({ type: "SUBSCRIPTION_PAYMENT_SUCCESS", data: {} }, { secret: "wrong-secret" });
    await errorOf(handleCashfreeBillingWebhook(rt, bad));
    await errorOf(handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_PAYMENT_FAILED", data: {} }, { secret: "wrong-secret" })));
    await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_STATUS_CHANGED", data: { subscription_details: { subscription_id: "nobody", subscription_status: "ACTIVE" } } }));
    const rows = (await listBillingWebhooks(rt, owner, { gateway: "cashfree", page: 1, pageSize: 100 })).rows;
    const refused = rows.filter((d) => !d.signatureValid);
    expect(refused).toHaveLength(1); // however many are refused, one row is kept and updated
    expect(refused[0]).toMatchObject({ eventType: "SUBSCRIPTION_PAYMENT_FAILED", status: "rejected" });
    expect(refused[0]!.attempts).toBeGreaterThanOrEqual(2);
    expect(rows.length).toBeGreaterThan(before);
    expect(rows.some((d) => d.signatureValid && d.status === "processed" && d.eventType === "SUBSCRIPTION_STATUS_CHANGED")).toBe(true);
  });

  it("cancels at Cashfree at once but keeps the paid plan until the period ends, then a sweep ends it", async () => {
    const store = await makeStore();
    fakeCashfree();
    await subscribeToPlan(rt, store.ctx, { planCode: "starter", interval: "monthly", phone: "9876543210" });
    const subId = (await latestSub(store.tenantId)).providerSubscriptionId!;
    await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_PAYMENT_SUCCESS", data: { subscription_id: subId, payment_type: "CHARGE", cf_payment_id: 700001, payment_amount: 999 } }));
    const active = await latestSub(store.tenantId);
    expect(active.status).toBe("active");

    const res = await cancelPlanSubscription(rt, store.ctx);
    const manage = calls.find((c) => c.url.endsWith(`/subscriptions/${subId}/manage`))!;
    expect(manage.body).toMatchObject({ subscription_id: subId, action: "CANCEL" });
    expect(res.cancelAt).toBe(active.currentPeriodEnd!.toISOString());

    // Cashfree's own "cancelled" event arrives straight away; the merchant paid for the month, so the plan stays.
    const ev = await handleCashfreeBillingWebhook(rt, post({ type: "SUBSCRIPTION_STATUS_CHANGED", data: { subscription_details: { subscription_id: subId, subscription_status: "CANCELLED" } } }));
    expect(ev.actionTaken).toBe("subscription_cancel_scheduled");
    expect((await latestSub(store.tenantId)).status).toBe("active");

    expect((await endDueCashfreeCancellations(rt)).ended).toBe(0);
    const later = new Date(active.currentPeriodEnd!.getTime() + 60_000);
    expect((await endDueCashfreeCancellations(rt, later)).ended).toBeGreaterThanOrEqual(1);
    expect((await latestSub(store.tenantId)).status).toBe("cancelled");
    const [tier] = await rt._db.db.select().from(schema.tenantSizeTiers).where(eq(schema.tenantSizeTiers.tenantId, store.tenantId));
    expect(tier!.tier).toBe("XS");
  });
});

describe("C3 both gateways side by side", () => {
  it("still verifies Razorpay webhooks for existing subscriptions while Cashfree is the active gateway", async () => {
    await resetBilling();
    await updatePlatformBillingSettings(rt, owner, { test: { keyId: "rzp_test_both", keySecret: "rzp_secret_both", webhookSecret: "rzp_whsec_both" } });
    await updatePlatformBillingSettings(rt, owner, { provider: "cashfree", enabled: true, cashfree: { test: { clientId: "TEST10000001", clientSecret: CF_SECRET } } });
    expect((await getPlatformBillingSettings(rt, owner)).provider).toBe("cashfree");

    const raw = JSON.stringify({ event: "payment.failed", payload: {} });
    const sig = createHmac("sha256", "rzp_whsec_both").update(raw).digest("hex");
    const res = await handlePlatformBillingWebhook(rt, { rawBody: raw, signature: sig });
    expect(res.actionTaken).toBe("payment_failed_noted");
    expect(await errorOf(handlePlatformBillingWebhook(rt, { rawBody: raw, signature: "0".repeat(64) }))).toMatch(/Invalid platform billing webhook signature/);
  });
});
