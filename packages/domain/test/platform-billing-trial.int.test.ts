import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  cancelPlanSubscription,
  createRuntime,
  getPlanAndBilling,
  handlePlatformBillingWebhook,
  provisionTenant,
  RazorpaySubscriptionProvider,
  runTrialExpirySweep,
  runTrialLapseSweep,
  subscribeToPlan,
  syncBillingPlans,
  updatePlatformBillingSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

// Simple billing (docs/SIGNUP-FLOW-PLAN.md): a free trial, then a plan. Ending the trial starts a grace period, after which the store is
// paused until a plan is paid. Also covers stores that took the earlier introductory offer (two subscriptions). Real Postgres; the gateway is faked.
let env: TestDb;
let rt: Runtime;
let owner: string;
let seq = 0;

const WEBHOOK_SECRET = "whsec_intro_test_secret_12345";
const provider = new RazorpaySubscriptionProvider({ webhookSecret: WEBHOOK_SECRET });
const sign = (raw: string) => createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");

interface Call {
  url: string;
  body: Record<string, unknown>;
}
let calls: Call[] = [];

/** Fakes Razorpay. `failSubscriptionNumber` makes that numbered subscription creation (1-based) answer 400. */
function fakeRazorpay(opts: { failSubscriptionNumber?: number } = {}) {
  calls = [];
  let subscriptionsCreated = 0;
  return vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ url, body });
    if (url.endsWith("/v1/plans")) return new Response(JSON.stringify({ id: `plan_i${++seq}` }), { status: 200 });
    if (url.endsWith("/v1/subscriptions")) {
      subscriptionsCreated++;
      if (opts.failSubscriptionNumber === subscriptionsCreated) return new Response("nope", { status: 400 });
      return new Response(JSON.stringify({ id: `sub_i${++seq}`, short_url: "https://rzp.io/i/test", status: "created" }), { status: 200 });
    }
    if (url.endsWith("/cancel")) return new Response(JSON.stringify({ status: "cancelled" }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch);
}

async function makeStore() {
  const slug = `intro-store-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "growth", owner: { email: `owner-${slug}@test.com`, name: "Owner One" }, source: "platform_admin" });
  const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${slug}` };
  return { ...r, ctx };
}

const subRow = async (tenantId: string) => (await rt._db.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)))[0]!;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  owner = (await seedPlatformStaff(rt._db.db, { email: "intro-owner@platform.test", role: "platform_owner" })).userId;
  delete process.env.RAZORPAY_PLATFORM_KEY_ID;
  delete process.env.RAZORPAY_PLATFORM_KEY_SECRET;
  await rt._db.db.execute(sql`DELETE FROM platform_razorpay_plans`);
  await rt._db.db.execute(sql`DELETE FROM platform_intro_plans`);
  await rt._db.db.execute(sql`DELETE FROM platform_billing_settings`);
  await updatePlatformBillingSettings(rt, owner, { enabled: true, test: { keyId: "rzp_test_intro", keySecret: "intro_secret_value" } });
  fakeRazorpay();
  await syncBillingPlans(rt, owner);
  vi.restoreAllMocks();
}, 180_000);

afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await rt._db.db.execute(sql`DELETE FROM platform_razorpay_plans`);
  await rt._db.db.execute(sql`DELETE FROM platform_intro_plans`);
  await rt._db.db.execute(sql`DELETE FROM platform_billing_settings`);
  await rt?.close();
  await env?.stop();
});

describe("payment set up during the trial", () => {
  it("is shown once Razorpay says the mandate is approved, without waiting for a webhook; the first charge waits for the trial to end", async () => {
    const s = await makeStore();
    fakeRazorpay();
    await subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly" });
    const call = calls.find((c) => c.url.endsWith("/v1/subscriptions"))!;
    const sub = await subRow(s.tenantId);
    expect(call.body.start_at).toBe(Math.floor(sub.currentPeriodEnd!.getTime() / 1000));
    vi.restoreAllMocks();

    const statusFetch = (status: string) => vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => (String(input).includes("/v1/subscriptions/") ? new Response(JSON.stringify({ status }), { status: 200 }) : new Response("{}", { status: 404 }))) as typeof fetch);
    statusFetch("created");
    expect((await getPlanAndBilling(rt, s.ctx)).billing.authorized).toBe(false);
    vi.restoreAllMocks();
    statusFetch("authenticated");
    expect((await getPlanAndBilling(rt, s.ctx)).billing.authorized).toBe(true);
  });
});

describe("the end of the trial", () => {
  const day = 24 * 60 * 60 * 1000;
  const endTrial = (tenantId: string) => rt._db.db.execute(sql`UPDATE subscriptions SET current_period_end = now() - interval '1 minute' WHERE tenant_id = ${tenantId}`);
  const tenant = async (tenantId: string) => (await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId)))[0]!;

  it("asks for a plan, keeps the storefront for the grace period, then pauses the store; a payment opens it again", async () => {
    await rt._db.db.execute(sql`UPDATE platform_billing_settings SET grace_days = 7`);
    const s = await makeStore();
    await endTrial(s.tenantId);
    await runTrialExpirySweep(rt._db.db);
    const sub = await subRow(s.tenantId);
    expect(sub).toMatchObject({ status: "past_due", paymentRequired: true });
    expect(sub.pastDueSince).toBeTruthy();

    // Day 1 to 6: the store stays online and the billing view says when it will pause.
    const view = await getPlanAndBilling(rt, s.ctx);
    expect(view.billing.lapse?.paused).toBe(false);
    expect(new Date(view.billing.lapse!.pauseAt).getTime()).toBeGreaterThan(Date.now() + 6 * day);
    await runTrialLapseSweep(rt, new Date(Date.now() + 3 * day));
    expect((await tenant(s.tenantId)).status).toBe("active");

    // After 7 days it is paused, once.
    const paused = await runTrialLapseSweep(rt, new Date(Date.now() + 8 * day));
    expect(paused.paused).toBeGreaterThanOrEqual(1);
    const row = await tenant(s.tenantId);
    expect(row.status).toBe("suspended");
    expect(row.suspendedReason).toMatch(/Choose a plan to continue\.$/);
    expect((await getPlanAndBilling(rt, s.ctx)).billing.lapse?.paused).toBe(true);
    const audit = await rt._db.db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM platform_audit_logs WHERE action = 'billing.store_paused_trial_ended' AND tenant_id = ${s.tenantId}`);
    expect(audit.rows[0]?.n).toBe("1");

    // The first successful charge reopens it.
    const id = `sub_reopen_${++seq}`;
    await rt._db.db.update(schema.subscriptions).set({ providerSubscriptionId: id }).where(eq(schema.subscriptions.tenantId, s.tenantId));
    const raw = JSON.stringify({ event: "subscription.charged", payload: { subscription: { entity: { id, notes: { tenant_id: s.tenantId, plan_code: "growth" } } }, payment: { entity: { id: `pay_${id}`, amount: 249900 } } } });
    await handlePlatformBillingWebhook(rt, { rawBody: raw, signature: sign(raw), provider, eventId: `ev_${id}` });
    expect((await tenant(s.tenantId)).status).toBe("active");
    expect((await tenant(s.tenantId)).suspendedReason).toBeNull();
    expect(await subRow(s.tenantId)).toMatchObject({ status: "active", paymentRequired: false });
  });

  it("does not ask an owner who already approved payment, and never reopens a store staff suspended", async () => {
    const approved = await makeStore();
    await rt._db.db.update(schema.subscriptions).set({ authorizedAt: new Date(), providerSubscriptionId: `sub_ok_${++seq}` }).where(eq(schema.subscriptions.tenantId, approved.tenantId));
    await endTrial(approved.tenantId);
    await runTrialExpirySweep(rt._db.db);
    // No grace clock either: the first charge is on its way, so dunning must not treat it as a failed payment.
    expect(await subRow(approved.tenantId)).toMatchObject({ status: "past_due", paymentRequired: false, pastDueSince: null });
    await runTrialLapseSweep(rt, new Date(Date.now() + 30 * day));
    expect((await tenant(approved.tenantId)).status).toBe("active");

    const banned = await makeStore();
    await rt._db.db.update(schema.tenants).set({ status: "suspended", suspendedReason: "Abuse report" }).where(eq(schema.tenants.id, banned.tenantId));
    const id = `sub_banned_${++seq}`;
    await rt._db.db.update(schema.subscriptions).set({ providerSubscriptionId: id }).where(eq(schema.subscriptions.tenantId, banned.tenantId));
    const raw = JSON.stringify({ event: "subscription.charged", payload: { subscription: { entity: { id, notes: { tenant_id: banned.tenantId, plan_code: "starter" } } }, payment: { entity: { id: `pay_${id}`, amount: 99900 } } } });
    await handlePlatformBillingWebhook(rt, { rawBody: raw, signature: sign(raw), provider, eventId: `ev_${id}` });
    expect((await tenant(banned.tenantId)).status).toBe("suspended");
  });
});

describe("stores that took the earlier introductory offer: the gateway's events", () => {
  async function queuedStore() {
    const s = await makeStore();
    const introId = `sub_a_${++seq}`;
    const realId = `sub_b_${++seq}`;
    await rt._db.db.update(schema.subscriptions).set({ providerSubscriptionId: introId, queuedProviderSubscriptionId: realId }).where(eq(schema.subscriptions.tenantId, s.tenantId));
    return { ...s, introId, realId };
  }
  const send = (event: Record<string, unknown>, id: string) => {
    const raw = JSON.stringify(event);
    return handlePlatformBillingWebhook(rt, { rawBody: raw, signature: sign(raw), provider, eventId: id });
  };
  const charged = (subId: string, tenantId: string, paymentId: string, amount: number) => ({
    event: "subscription.charged",
    payload: { subscription: { entity: { id: subId, current_start: 1_790_000_000, current_end: 1_792_600_000, notes: { tenant_id: tenantId, plan_code: "growth" } } }, payment: { entity: { id: paymentId, amount } } },
  });
  const simple = (event: string, subId: string, tenantId: string) => ({ event, payload: { subscription: { entity: { id: subId, notes: { tenant_id: tenantId, plan_code: "growth" } } } } });

  it("authorising the second subscription does not replace the live one; the store goes active on the 99 rupee charge", async () => {
    const s = await queuedStore();
    await send(simple("subscription.authenticated", s.realId, s.tenantId), `ev_auth_b_${s.realId}`);
    expect((await subRow(s.tenantId)).providerSubscriptionId).toBe(s.introId);
    expect((await subRow(s.tenantId)).authorizedAt).toBeNull(); // the queued one's approval alone does not mark payment as set up
    await send(simple("subscription.authenticated", s.introId, s.tenantId), `ev_auth_a_${s.introId}`);
    expect((await subRow(s.tenantId)).authorizedAt).toBeTruthy();

    await send(charged(s.introId, s.tenantId, `pay_${s.introId}_1`, 9900), `ev_ch_a1_${s.introId}`);
    const after = await subRow(s.tenantId);
    expect(after).toMatchObject({ status: "active", providerSubscriptionId: s.introId, queuedProviderSubscriptionId: s.realId });
    expect(after.authorizedAt).toBeTruthy();
    const invoices = await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, s.tenantId));
    expect(invoices.map((i) => i.amountPaise)).toEqual([9900]);
  });

  it("when the intro subscription completes, the queued one takes over and the store is not cancelled; then it is charged the plan price", async () => {
    const s = await queuedStore();
    await send(charged(s.introId, s.tenantId, `pay_${s.introId}_1`, 9900), `ev_c1_${s.introId}`);
    await send(charged(s.introId, s.tenantId, `pay_${s.introId}_2`, 9900), `ev_c2_${s.introId}`);
    await send(simple("subscription.completed", s.introId, s.tenantId), `ev_done_${s.introId}`);
    const mid = await subRow(s.tenantId);
    expect(mid).toMatchObject({ status: "active", providerSubscriptionId: s.realId, queuedProviderSubscriptionId: null });

    await send(charged(s.realId, s.tenantId, `pay_${s.realId}_1`, 249900), `ev_cr_${s.realId}`);
    const invoices = await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, s.tenantId));
    expect(invoices.map((i) => i.amountPaise).sort((a, b) => a - b)).toEqual([9900, 9900, 249900]);
    expect((await subRow(s.tenantId)).status).toBe("active");
  });

  it("a completed subscription with nothing queued still ends the plan as before", async () => {
    const s = await makeStore();
    const id = `sub_plain_${++seq}`;
    await rt._db.db.update(schema.subscriptions).set({ providerSubscriptionId: id, status: "active" }).where(eq(schema.subscriptions.tenantId, s.tenantId));
    await send(simple("subscription.completed", id, s.tenantId), `ev_plain_${id}`);
    expect((await subRow(s.tenantId)).status).toBe("cancelled");
  });

  it("cancelling takes both subscriptions with it", async () => {
    const s = await queuedStore();
    await rt._db.db.update(schema.subscriptions).set({ status: "active", currentPeriodEnd: new Date(Date.now() + 20 * 24 * 3600 * 1000) }).where(eq(schema.subscriptions.tenantId, s.tenantId));
    fakeRazorpay();
    await cancelPlanSubscription(rt, s.ctx);
    const cancelled = calls.filter((c) => c.url.endsWith("/cancel")).map((c) => c.url);
    expect(cancelled.some((u) => u.includes(s.introId))).toBe(true);
    expect(cancelled.some((u) => u.includes(s.realId))).toBe(true);
  });
});
