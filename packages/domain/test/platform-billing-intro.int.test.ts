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
  getIntroOffer,
  getPlanAndBilling,
  getPlatformBillingSettings,
  handlePlatformBillingWebhook,
  provisionTenant,
  RazorpaySubscriptionProvider,
  subscribeToPlan,
  syncBillingPlans,
  updatePlatformBillingSettings,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

// Introductory offer (docs/SIGNUP-FLOW-PLAN.md): 7 free days, then 99 rupees a month for 2 months, then the plan. Two Razorpay subscriptions,
// both authorised at signup. Real Postgres; the gateway is faked.
let env: TestDb;
let rt: Runtime;
let owner: string;
let seq = 0;

const WEBHOOK_SECRET = "whsec_intro_test_secret_12345";
const provider = new RazorpaySubscriptionProvider({ webhookSecret: WEBHOOK_SECRET });
const sign = (raw: string) => createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");
const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;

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

/** Switching the offer on is followed by the plan sync in Super Admin, which creates the flat-price Razorpay plan. */
async function setIntro(on: boolean) {
  await rt._db.db.execute(sql`UPDATE platform_billing_settings SET intro_enabled = ${on}, intro_months = 2, intro_price_paise = 9900`);
  if (on) {
    fakeRazorpay();
    await syncBillingPlans(rt, owner);
    vi.restoreAllMocks();
  }
}

describe("introductory offer: Super Admin settings", () => {
  it("is off by default, validates the numbers, saves them, and writes an audit row", async () => {
    await rt._db.db.execute(sql`UPDATE platform_billing_settings SET intro_enabled = false, intro_months = 2, intro_price_paise = 9900`);
    expect((await getPlatformBillingSettings(rt, owner)).intro).toEqual({ enabled: false, months: 2, pricePaise: 9900 });
    expect(await errorOf(updatePlatformBillingSettings(rt, owner, { intro: { months: 0 } }))).toMatch(/1 to 12 months/);
    expect(await errorOf(updatePlatformBillingSettings(rt, owner, { intro: { pricePaise: 50 } }))).toMatch(/between 1 and/);
    await updatePlatformBillingSettings(rt, owner, { intro: { enabled: true, months: 3, pricePaise: 14900 } });
    expect((await getPlatformBillingSettings(rt, owner)).intro).toEqual({ enabled: true, months: 3, pricePaise: 14900 });
    expect(await getIntroOffer(rt, (await makeStore()).ctx)).toMatchObject({ available: true, months: 3, pricePaise: 14900 });
    const audit = await rt._db.db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM platform_audit_logs WHERE action = 'platform_billing.updated' AND diff::text LIKE '%intro.months%'`);
    expect(Number(audit.rows[0]?.n)).toBeGreaterThan(0);
  });
});

describe("introductory offer: starting it", () => {
  it("is off until Super Admin turns it on", async () => {
    await setIntro(false);
    const s = await makeStore();
    expect(await getIntroOffer(rt, s.ctx)).toMatchObject({ available: false });
    expect(await errorOf(subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true }))).toMatch(/not available|not on/i);
  });

  it("creates the 99 rupee plan once, then two subscriptions: the real plan starting after the intro months, and the intro one for 2 charges", async () => {
    await setIntro(true);
    const s = await makeStore();
    const offer = await getIntroOffer(rt, s.ctx);
    expect(offer).toMatchObject({ available: true, months: 2, pricePaise: 9900 });
    expect(offer.firstChargeAt).toBeTruthy();

    fakeRazorpay();
    const res = await subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true });
    expect(res.razorpayCheckout?.subscriptionId).toMatch(/^sub_i/);
    expect(res.followUpCheckout?.subscriptionId).toMatch(/^sub_i/);
    expect(res.followUpCheckout!.subscriptionId).not.toBe(res.razorpayCheckout!.subscriptionId);
    expect(JSON.stringify(res)).not.toMatch(/secret/i);

    // The web app never creates Razorpay plans: the flat-price plan already exists from the sync.
    expect(calls.filter((c) => c.url.endsWith("/v1/plans"))).toHaveLength(0);
    const introPlans = await rt._db.db.select().from(schema.platformIntroPlans);
    expect(introPlans).toHaveLength(1);
    expect(introPlans[0]).toMatchObject({ mode: "test", currency: "INR", amountMinor: 9900 });

    const subCalls = calls.filter((c) => c.url.endsWith("/v1/subscriptions"));
    expect(subCalls).toHaveLength(2);
    const [real, intro] = subCalls;
    const sub = await subRow(s.tenantId);
    const trialEnd = Math.floor(sub.currentPeriodEnd!.getTime() / 1000);
    const [growth] = await rt._db.db.select().from(schema.platformRazorpayPlans).where(eq(schema.platformRazorpayPlans.amountPaise, 249900));
    // The real plan: its own Razorpay plan, first charge two calendar months after the trial ends.
    expect(real!.body.plan_id).toBe(growth!.razorpayPlanId);
    const twoMonths = new Date(trialEnd * 1000);
    twoMonths.setUTCMonth(twoMonths.getUTCMonth() + 2);
    expect(real!.body.start_at).toBe(Math.floor(twoMonths.getTime() / 1000));
    // The intro subscription: the intro plan, first charge when the trial ends, exactly 2 charges.
    expect(intro!.body.plan_id).toBe(introPlans[0]!.razorpayPlanId);
    expect(intro!.body.start_at).toBe(trialEnd);
    expect(intro!.body.total_count).toBe(2);
    expect(intro!.body.notes).toMatchObject({ tenant_id: s.tenantId, plan_code: "growth" });

    // The live subscription is the intro one; the real plan is queued behind it. The store is still on its trial.
    expect(sub.providerSubscriptionId).toBe(res.razorpayCheckout!.subscriptionId);
    expect(sub.queuedProviderSubscriptionId).toBe(res.followUpCheckout!.subscriptionId);
    expect(sub.status).toBe("trialing");

    // Syncing again does not create a second flat-price plan.
    fakeRazorpay();
    await syncBillingPlans(rt, owner);
    expect(calls.filter((c) => c.url.endsWith("/v1/plans"))).toHaveLength(0);
    expect(await rt._db.db.select().from(schema.platformIntroPlans)).toHaveLength(1);
  });

  it("asks for a plan sync when the flat-price plan has not been created", async () => {
    await setIntro(true);
    await rt._db.db.execute(sql`DELETE FROM platform_intro_plans`);
    const s = await makeStore();
    fakeRazorpay();
    expect(await errorOf(subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true }))).toMatch(/Sync the plans/);
    expect(calls.filter((c) => c.url.endsWith("/v1/subscriptions"))).toHaveLength(0);
    vi.restoreAllMocks();
    fakeRazorpay();
    await syncBillingPlans(rt, owner);
  });

  it("takes the real plan's subscription back when the intro subscription cannot be created", async () => {
    await setIntro(true);
    const s = await makeStore();
    fakeRazorpay({ failSubscriptionNumber: 2 });
    expect(await errorOf(subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true }))).toBeTruthy();
    expect(calls.filter((c) => c.url.endsWith("/cancel"))).toHaveLength(1);
    const sub = await subRow(s.tenantId);
    expect(sub.queuedProviderSubscriptionId).toBeNull();
  });

  it("is refused after a first payment, for monthly billing only, and for the owner only", async () => {
    await setIntro(true);
    const s = await makeStore();
    expect(await errorOf(subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "yearly", intro: true }))).toMatch(/monthly/);
    expect(await errorOf(subscribeToPlan(rt, { ...s.ctx, roles: ["store_admin"] }, { planCode: "growth", interval: "monthly", intro: true }))).toMatch(/store owner/);
    await rt._db.db.insert(schema.platformInvoices).values({ tenantId: s.tenantId, number: `BS/T/${++seq}`, amountPaise: 9900, taxPaise: 1510, status: "paid", paidAt: new Date() });
    expect(await getIntroOffer(rt, s.ctx)).toMatchObject({ available: false });
    expect(await errorOf(subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true }))).toMatch(/first payment/);
  });
});

describe("introductory offer: what the store and the billing page see", () => {
  it("remembers the offer, and shows payment as set up once Razorpay says the mandate is approved (no webhook needed)", async () => {
    await setIntro(true);
    const s = await makeStore();
    fakeRazorpay();
    await subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true });
    vi.restoreAllMocks();

    // Razorpay answers the status lookup as "created": not approved yet.
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => (String(input).includes("/v1/subscriptions/") ? new Response(JSON.stringify({ status: "created" }), { status: 200 }) : new Response("{}", { status: 404 }))) as typeof fetch);
    let view = await getPlanAndBilling(rt, s.ctx);
    expect(view.billing.authorized).toBe(false);
    expect(view.billing.intro).toMatchObject({ pricePaise: 9900, nextPlanName: "Growth", nextPlanPricePaise: 249900 });
    expect(new Date(view.billing.intro!.endsAt).getTime()).toBeGreaterThan(Date.now());
    vi.restoreAllMocks();

    // Approved: the next look at the page marks it set up, and the offer is no longer offered again.
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown) => (String(input).includes("/v1/subscriptions/") ? new Response(JSON.stringify({ status: "authenticated" }), { status: 200 }) : new Response("{}", { status: 404 }))) as typeof fetch);
    view = await getPlanAndBilling(rt, s.ctx);
    expect(view.billing.authorized).toBe(true);
    expect(await getIntroOffer(rt, s.ctx)).toMatchObject({ available: false, reason: expect.stringMatching(/already set up/) });
    expect(await errorOf(subscribeToPlan(rt, s.ctx, { planCode: "growth", interval: "monthly", intro: true }))).toMatch(/already set up/);
  });

  it("a store without an offer has none to show", async () => {
    const s = await makeStore();
    expect((await getPlanAndBilling(rt, s.ctx)).billing.intro).toBeNull();
  });
});

describe("introductory offer: the gateway's events", () => {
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
