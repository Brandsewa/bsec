/** Super Admin figures, lists and per-store controls on real Postgres, as app_platform (docs/SUPERADMIN-IMPROVEMENT-PLAN.md). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  checkStoreAddress, listBillingWebhooks, listPlatformApps, listPlatformStaffMembers, listThemeTemplates, createThemeTemplate, platformEmailBrand, updatePlatformEmailBranding,
  createRuntime, decidePlatformPlanChangeRequest, dispatchNotification, getPlatformInsights, getPlatformOverviewMetrics, getPlatformTenantDetail, getStoreControls, grantPromotion, isFeatureEnabled,
  listAudit, listDomains, listInvoices, listPlatformPlans, listPlatformTenants, listSignups, listStores, listSubscriptions, listSupportSessionsPage, planRequestNotice, provisionTenant, recheckStoreDomain,
  recordDailyMetrics, resolveEffectiveQuota, setStoreFeature, setStoreLimit, trialEndingNotices, updateStoreNote, addPlatformTenantNote, bulkExtendPlatformTenantTrials, type Runtime,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
/** Other roles' connections, closed before the database is dropped. */
const others: Runtime[] = [];
let owner: string;
let support: string;
const rand = Math.random().toString(36).slice(2, 7);
const page = { page: 1, pageSize: 25 };
const id: Record<string, string> = {};
const DAY = 86_400_000;

async function store(name: string, planCode: string, sub: Partial<typeof schema.subscriptions.$inferInsert>, tenant: Partial<typeof schema.tenants.$inferInsert> = {}) {
  const slug = `${name}-${rand}`;
  const t = await provisionTenant(rt, { storeName: `${name} ${rand}`, slug, owner: { email: `${slug}@owner.test`, name: `${name} owner` }, planCode: "starter", source: "platform_admin" });
  const [plan] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, planCode)).limit(1);
  await rt._db.db.update(schema.subscriptions).set({ planId: plan!.id, ...sub }).where(eq(schema.subscriptions.tenantId, t.tenantId));
  if (Object.keys(tenant).length) await rt._db.db.update(schema.tenants).set(tenant).where(eq(schema.tenants.id, t.tenantId));
  id[name] = t.tenantId;
  return t.tenantId;
}
async function staff(role: string) {
  const [u] = await rt._db.db.insert(schema.users).values({ email: `${role}-${rand}@staff.test`, name: role, twoFactorEnabled: true }).returning();
  await rt._db.db.insert(schema.twoFactors).values({ id: `tf-${role}-${rand}`, userId: u!.id, secret: "test-secret", backupCodes: "[]", verified: true });
  await rt._db.db.insert(schema.platformStaff).values({ userId: u!.id, role, mfaVerifiedAt: new Date() });
  return u!.id;
}
const auditOf = async (tenantId: string, action: string) =>
  rt._db.db.select().from(schema.platformAuditLogs).where(and(eq(schema.platformAuditLogs.tenantId, tenantId), eq(schema.platformAuditLogs.action, action)));

beforeAll(async () => {
  env = await startTestDb({ ownDatabase: true }); // the figures are platform-wide
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 8 });
  owner = await staff("platform_owner");
  support = await staff("platform_support");
  const db = rt._db.db;
  await db.insert(schema.plans).values({ code: "test_razorpay", name: "Live test", priceMonthlyPaise: 1000, priceYearlyPaise: 1000, limits: {}, isPublic: false, testGateway: "razorpay", cycleDays: 1 }).onConflictDoNothing();
  const active = { status: "active", provider: "razorpay", currentPeriodEnd: new Date(Date.now() + 20 * DAY) };
  await store("monthly", "growth", { ...active, interval: "monthly", providerSubscriptionId: `sub_m_${rand}`, authorizedAt: new Date() });
  await store("yearly", "growth", { ...active, interval: "yearly" });
  await store("dollar", "growth", { ...active, interval: "monthly" }, { country: "AE", currency: "AED" });
  await store("half", "growth", { ...active, interval: "monthly" });
  await db.insert(schema.tenantPromotions).values({ tenantId: id.half!, kind: "percent_off", percentOff: 50, durationMonths: 6, source: "staff", endsAt: new Date(Date.now() + 90 * DAY) });
  await store("lifetime", "pro", { status: "trialing" });
  await grantPromotion(rt, owner, { tenantId: id.lifetime!, custom: { kind: "lifetime_free", durationMonths: 12 }, termMonths: 12 });
  await store("testplan", "test_razorpay", active);
  await store("trial", "growth", { status: "trialing", currentPeriodEnd: new Date(Date.now() + 2 * DAY) });
  await store("late", "starter", { status: "past_due", pastDueSince: new Date(Date.now() - 3 * DAY), currentPeriodEnd: new Date(Date.now() - 3 * DAY) });
}, 300_000);

afterAll(async () => {
  await Promise.all([rt, ...others].map((r) => r?.close()));
  await env?.stop();
});

describe("recurring revenue", () => {
  it("counts paying stores only: yearly as a twelfth, discounts applied, dollars apart, no free or test stores", async () => {
    const [growth] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "growth"));
    const m = await getPlatformOverviewMetrics(rt, owner);
    const monthly = Number(growth!.priceMonthlyPaise);
    expect(m.mrrPaise).toBe(monthly + Math.round(Number(growth!.priceYearlyPaise) / 12) + Math.round(monthly / 2));
    expect(m.mrrUsdCents).toBe(Number(growth!.priceMonthlyUsdCents ?? Math.round(monthly / 80)));
    expect(m.paidStores).toBe(4);
    const i = await getPlatformInsights(rt, support);
    expect(i.billing).toMatchObject({ paid: 4, free: 1, test: 1, trial: 1, pastDue: 1, trialsEnding7d: 1, mrrPaise: m.mrrPaise });
    expect(i.attention.find((a) => a.kind === "past_due")?.stores.map((s) => s.tenantId)).toEqual([id.late]);
    expect(i.attention.find((a) => a.kind === "trials_ending")?.count).toBe(1);
    expect(i.days).toHaveLength(30);
  });

  it("stores one row a day for the trend, also as app_saas, and overwrites the same day", async () => {
    const saas = createRuntime({ service: "worker", databaseUrl: env.as("app_saas"), poolMax: 2 });
    others.push(saas);
    await recordDailyMetrics(saas._db.db);
    await recordDailyMetrics(saas._db.db);
    const { revenueByDay, billing } = await getPlatformInsights(rt, owner);
    expect(revenueByDay).toHaveLength(1);
    expect(revenueByDay[0]).toMatchObject({ mrrPaise: billing.mrrPaise, paidStores: 4, trialStores: 1 });
    expect((await trialEndingNotices(saas._db.db)).map((n) => n.tenantId)).toEqual([id.trial]);
  });

  it("never adds different currencies together", async () => {
    const add = (tenantId: string, v: Record<string, unknown>) =>
      withTenant(rt._db.db, tenantId, (tx) => tx.insert(schema.orders).values({ tenantId, number: `T${Math.random().toString(36).slice(2, 8)}`, email: "b@x.test", phone: "+919999999999", shippingAddress: {}, subtotal: 0, grandTotal: 0, status: "confirmed", ...v } as never));
    await add(id.monthly!, { currency: "INR", grandTotal: 50_000 });
    await add(id.monthly!, { currency: "USD", grandTotal: 900, baseCurrency: "INR", baseGrandTotal: 75_000 });
    await add(id.monthly!, { currency: "INR", grandTotal: 99_999, status: "cancelled" });
    await add(id.dollar!, { currency: "AED", grandTotal: 20_000 });
    const m = await getPlatformOverviewMetrics(rt, owner);
    expect(m.platformGmvPaise).toBe(125_000);
    expect(m.gmvByCurrency).toEqual([{ currency: "INR", total: 125_000 }, { currency: "AED", total: 20_000 }]);
    expect(m.ordersToday).toBe(4);
    const d = await getPlatformTenantDetail(rt, owner, id.dollar!);
    expect(d.usage.salesByCurrency).toEqual([{ currency: "AED", total: 20_000 }]);
  });
});

describe("lists", () => {
  it("shows the real plan and payment state of every store", async () => {
    const { rows, total, counts } = await listStores(rt, support, page);
    expect(total).toBe(8);
    expect(Object.fromEntries(rows.map((r) => [r.name.split(" ")[0], r.billing]))).toEqual({ monthly: "paid", yearly: "paid", dollar: "paid", half: "paid", lifetime: "free", testplan: "test", trial: "trial", late: "past_due" });
    expect(rows.find((r) => r.id === id.trial)).toMatchObject({ planName: "Growth", attention: ["trial_ending"] });
    expect(rows.find((r) => r.id === id.monthly)?.orders30d).toBe(2);
    expect(counts).toMatchObject({ all: 8, trial: 1, attention: 2 });
    expect((await getPlatformTenantDetail(rt, owner, id.trial!)).overview).toMatchObject({ planCode: "growth", planName: "Growth", billing: "trial" });
  });

  it("filters, searches a domain, sorts and pages with a stable total", async () => {
    await rt._db.db.insert(schema.domains).values({ tenantId: id.late!, hostname: `shop.late-${rand}.example`, type: "custom", status: "awaiting_dns", verification: { cname: "proxy.example" } });
    expect((await listStores(rt, support, { ...page, search: `shop.late-${rand}` })).rows.map((r) => r.id)).toEqual([id.late]);
    expect((await listPlatformTenants(rt, { search: `SHOP.late-${rand}` })).map((r) => r.id)).toEqual([id.late]);
    expect((await listStores(rt, support, { ...page, search: "100%" })).total).toBe(0);
    expect((await listStores(rt, support, { ...page, plan: "growth", billing: "paid" })).total).toBe(4);
    expect((await listStores(rt, support, { ...page, country: "other" })).rows.map((r) => r.id)).toEqual([id.dollar]);
    const seen: string[] = [];
    for (let p = 1; p <= 3; p++) {
      const r = await listStores(rt, support, { page: p, pageSize: 3, sort: "name", dir: "asc" });
      expect(r.total).toBe(8);
      seen.push(...r.rows.map((x) => x.name.split(" ")[0]!));
    }
    expect(seen).toEqual(["dollar", "half", "late", "lifetime", "monthly", "testplan", "trial", "yearly"]);
    // An unknown sort is ignored rather than reaching the query.
    await expect(listStores(rt, support, { ...page, sort: "1; drop table x", dir: "asc" })).resolves.toMatchObject({ total: 8 });
  });

  it("reaches past 100 rows", async () => {
    await rt._db.db.insert(schema.signupLeads).values(Array.from({ length: 130 }, (_, i) => ({ email: `lead${i}-${rand}@x.test`, step: i % 2 ? "started" : "PLAN_CHOSEN", businessName: `Lead ${i}` })));
    const last = await listSignups(rt, support, { page: 2, pageSize: 100 });
    expect(last.total).toBe(130);
    expect(last.rows).toHaveLength(30);
    expect(last.counts).toMatchObject({ started: 65, plan_chosen: 65 });
    expect((await listSignups(rt, support, { ...page, step: "plan_chosen" })).total).toBe(65);
  });

  it("lists subscriptions with the amount and currency the store is billed in", async () => {
    const { rows, counts } = await listSubscriptions(rt, support, page);
    const of = (n: string) => rows.find((r) => r.tenantId === id[n])!;
    expect(of("dollar").currency).toBe("USD");
    expect(of("half").monthlyAmount).toBe(Math.round(of("monthly").monthlyAmount / 2));
    expect(of("lifetime")).toMatchObject({ amount: 0, promotion: "Free for life", gateway: null });
    expect(of("monthly").gateway).toBe("razorpay");
    expect(counts).toMatchObject({ paid: 4, free: 1, trial: 1, past_due: 1 });
    expect((await listSubscriptions(rt, support, { ...page, gateway: "razorpay" })).total).toBe(1);
  });

  it("keeps an invoice's own currency and totals its refunds", async () => {
    const [inv] = await rt._db.db.insert(schema.platformInvoices).values({ tenantId: id.dollar!, number: `D-${rand}`, amountPaise: 3124, taxPaise: 0, currency: "USD", status: "paid", gateway: "paypal", gatewayMode: "live" }).returning();
    await rt._db.db.insert(schema.platformRefunds).values({ invoiceId: inv!.id, tenantId: id.dollar!, amountPaise: 124, taxPaise: 0, currency: "USD", reason: "goodwill", method: "manual", status: "processed", requestedBy: owner, processedAt: new Date() });
    const { rows } = await listInvoices(rt, support, { ...page, currency: "USD" });
    expect(rows).toMatchObject([{ number: `D-${rand}`, amountPaise: 3124, refundedPaise: 124, currency: "USD" }]);
    expect((await listInvoices(rt, support, { ...page, status: "refunded" })).total).toBe(1);
    expect((await getPlatformTenantDetail(rt, owner, id.dollar!)).billing.invoices[0]?.currency).toBe("USD");
    expect((await getPlatformInsights(rt, owner)).billing.collectedThisMonthUsdCents).toBe(3000);
  });

  it("names the store on domains, support sessions and the audit log", async () => {
    const d = await listDomains(rt, support, { ...page, tab: "attention" });
    expect(d.rows).toMatchObject([{ tenantId: id.late, status: "awaiting_dns", records: [{ type: "CNAME", value: "proxy.example" }] }]);
    await rt._db.db.insert(schema.supportSessions).values([
      { tenantId: id.late!, platformUserId: support, reason: "help", ticketRef: `T-${rand}`, consent: "standing_consent", expiresAt: new Date(Date.now() + DAY) },
      { tenantId: id.late!, platformUserId: support, reason: "old", ticketRef: `O-${rand}`, consent: "standing_consent", expiresAt: new Date(Date.now() - DAY) },
    ]);
    const s = await listSupportSessionsPage(rt, support, { ...page, tab: "active" });
    expect(s.rows).toMatchObject([{ storeName: `late ${rand}`, status: "active", ticketRef: `T-${rand}` }]);
    expect(s.counts).toMatchObject({ all: 2, active: 1, ended: 1 });
    const a = await listAudit(rt, support, { ...page, tenantId: id.late! });
    expect(a.total).toBeGreaterThan(0);
    expect(a.rows[0]?.storeName).toBe(`late ${rand}`);
  });

  it("counts paying and trial stores per plan", async () => {
    const growth = (await listPlatformPlans(rt)).find((p) => p.code === "growth");
    expect(growth).toMatchObject({ activeSubscribersCount: 4, trialStoresCount: 1, isTest: false });
  });

  it("refuses anyone who is not platform staff", async () => {
    const nobody = "00000000-0000-7000-8000-000000000000";
    for (const fn of [listStores, listDomains, listSubscriptions, listInvoices, listSignups, listSupportSessionsPage, listAudit]) await expect(fn(rt, nobody, page)).rejects.toThrow(/Forbidden/);
    await expect(getPlatformInsights(rt, nobody)).rejects.toThrow(/Forbidden/);
  });
});

describe("plan requests", () => {
  const ask = async (tenantId: string) => {
    const [pro] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "pro"));
    const [t] = await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
    const [r] = await withTenant(rt._db.db, tenantId, (tx) => tx.insert(schema.planChangeRequests).values({ tenantId, requestedBy: t!.ownerUserId!, toPlanId: pro!.id, interval: "monthly", note: "Need more" } as never).returning());
    return r!.id;
  };

  it("reaches staff's inbox once, as the worker role", async () => {
    const requestId = await ask(id.trial!);
    const worker = createRuntime({ service: "worker", databaseUrl: env.as("app_rw"), poolMax: 2 });
    others.push(worker);
    const notice = await planRequestNotice(worker._db.db, { requestId, tenantId: id.trial! });
    expect(notice).toMatchObject({ eventKey: "platform_plan_request", title: `Plan request: trial ${rand}` });
    expect((await dispatchNotification(worker._db.db, notice!)).inApp).toBeGreaterThan(0);
    expect((await dispatchNotification(worker._db.db, notice!)).inApp).toBe(0);
    const inbox = await rt._db.db.select().from(schema.platformNotifications).where(eq(schema.platformNotifications.userId, owner));
    expect(inbox.map((n) => n.eventKey)).toContain("platform_plan_request");

    await expect(decidePlatformPlanChangeRequest(rt, support, { id: requestId, decision: "approved", applyPlan: true })).rejects.toThrow(/Forbidden/);
    await decidePlatformPlanChangeRequest(rt, owner, { id: requestId, decision: "approved", applyPlan: true });
    expect((await getPlatformTenantDetail(rt, owner, id.trial!)).overview.planCode).toBe("pro");
    expect(await planRequestNotice(worker._db.db, { requestId, tenantId: id.trial! })).toBeNull();
  });

  it("does not move the plan of a store that pays automatically, and leaves the request open", async () => {
    const requestId = await ask(id.monthly!);
    await expect(decidePlatformPlanChangeRequest(rt, owner, { id: requestId, decision: "approved", applyPlan: true })).rejects.toThrow(/pays automatically/);
    expect((await getPlatformTenantDetail(rt, owner, id.monthly!)).overview.planCode).toBe("growth");
    await expect(decidePlatformPlanChangeRequest(rt, owner, { id: requestId, decision: "declined" })).resolves.toMatchObject({ status: "declined" });
  });
});

describe("one store's own limits, features, domains and notes", () => {
  it("sets and clears a limit the store really gets, with an audit row", async () => {
    const before = (await resolveEffectiveQuota(rt._db.db, id.late!, "products")).limit;
    await expect(setStoreLimit(rt, support, { tenantId: id.late!, key: "products", value: 7, reason: "deal" })).rejects.toThrow(/Forbidden/);
    await expect(setStoreLimit(rt, owner, { tenantId: id.late!, key: "products", value: 7 })).rejects.toThrow(/say why/);
    await setStoreLimit(rt, owner, { tenantId: id.late!, key: "products", value: 7, reason: "deal" });
    expect((await resolveEffectiveQuota(rt._db.db, id.late!, "products")).limit).toBe(7);
    expect((await resolveEffectiveQuota(rt._db.db, id.trial!, "products")).limit).not.toBe(7);
    expect((await getStoreControls(rt, support, id.late!)).limits.find((l) => l.key === "products")).toMatchObject({ limit: 7, override: { value: 7, reason: "deal", expired: false } });
    await setStoreLimit(rt, owner, { tenantId: id.late!, key: "products", value: null });
    expect((await resolveEffectiveQuota(rt._db.db, id.late!, "products")).limit).toBe(before);
    expect(await auditOf(id.late!, "tenant.limit_set")).toHaveLength(1);
    expect(await auditOf(id.late!, "tenant.limit_cleared")).toHaveLength(1);
  });

  it("switches a feature for one store only, and the emergency stop still wins", async () => {
    const key = `demo_${rand}`;
    await rt._db.db.insert(schema.featureFlags).values({ key, defaultOn: false });
    await setStoreFeature(rt, owner, { tenantId: id.late!, key, enabled: true, reason: "pilot" });
    expect(await isFeatureEnabled(rt._db.db, id.late!, key)).toBe(true);
    expect(await isFeatureEnabled(rt._db.db, id.trial!, key)).toBe(false);
    await rt._db.db.update(schema.featureFlags).set({ killSwitch: true }).where(eq(schema.featureFlags.key, key));
    expect((await getStoreControls(rt, support, id.late!)).features.find((f) => f.key === key)).toMatchObject({ on: false, stopped: true, override: { enabled: true } });
    await setStoreFeature(rt, owner, { tenantId: id.late!, key, enabled: null });
    expect(await auditOf(id.late!, "tenant.feature_set")).toHaveLength(1);
    expect(await auditOf(id.late!, "tenant.feature_cleared")).toHaveLength(1);
  });

  it("rechecks a domain, refuses another store's domain, and audits it", async () => {
    const [d] = await rt._db.db.select().from(schema.domains).where(eq(schema.domains.hostname, `shop.late-${rand}.example`));
    await rt._db.db.update(schema.domains).set({ cfCustomHostnameId: "cf1" }).where(eq(schema.domains.id, d!.id));
    const provider = { isConfigured: () => true, getCustomHostnameStatus: async () => ({ status: "ssl_pending", sslStatus: "pending" }) } as never;
    const routing = { resolveCname: async () => [], resolve4: async () => [], fetch: async () => { throw new Error("offline"); } } as never;
    await expect(recheckStoreDomain(rt, owner, { tenantId: id.trial!, domainId: d!.id }, undefined, { provider, routing })).rejects.toThrow(/Not Found/);
    await expect(recheckStoreDomain(rt, support, { tenantId: id.late!, domainId: d!.id }, undefined, { provider, routing })).rejects.toThrow(/Forbidden/);
    expect(await recheckStoreDomain(rt, owner, { tenantId: id.late!, domainId: d!.id }, undefined, { provider, routing })).toMatchObject({ status: "ssl_pending", changed: true });
    expect(await auditOf(id.late!, "domain.recheck")).toHaveLength(1);
  });

  it("edits and pins a note without copying its text into the audit log", async () => {
    const a = await addPlatformTenantNote(rt, support, id.late!, "first note");
    await addPlatformTenantNote(rt, support, id.late!, "second note");
    await updateStoreNote(rt, support, { tenantId: id.late!, noteId: a.id, body: "first, edited", pinned: true });
    const notes = (await getPlatformTenantDetail(rt, owner, id.late!)).notes;
    expect(notes[0]).toMatchObject({ body: "first, edited", pinned: true });
    await expect(updateStoreNote(rt, support, { tenantId: id.trial!, noteId: a.id, pinned: false })).rejects.toThrow(/Not Found/);
    expect(JSON.stringify(await auditOf(id.late!, "tenant.update_note"))).not.toContain("first, edited");
  });

  it("extends several trials and reports the ones it cannot", async () => {
    const res = await bulkExtendPlatformTenantTrials(rt, owner, [id.trial!, id.yearly!], 7);
    expect(res.extended).toBe(1);
    expect(res.failed).toMatchObject([{ tenantId: id.yearly }]);
    expect(await auditOf(id.trial!, "tenant.extend_trial")).toHaveLength(1);
    expect((await rt._db.db.execute(sql`SELECT 1 FROM platform_apps WHERE key = 'delhivery' AND description LIKE '%Test mode only%'`)).rows).toHaveLength(0);
  });

  it("says whether a store address is free, to staff only", async () => {
    const [store] = await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.id, id.late!));
    expect(await checkStoreAddress(rt, support, `free-${rand}`)).toEqual({ available: true, reason: null });
    expect(await checkStoreAddress(rt, support, store!.slug)).toMatchObject({ available: false, reason: expect.stringContaining("taken") });
    expect((await checkStoreAddress(rt, support, "admin")).available).toBe(false);
    await expect(checkStoreAddress(rt, "00000000-0000-7000-8000-000000000000", "free-name")).rejects.toThrow();
  });

  it("shows each staff member's newest sign-in", async () => {
    const at = new Date("2026-12-01T10:00:00Z");
    await rt._db.db.insert(schema.sessions).values([
      { id: `s1-${rand}`, token: `t1-${rand}`, userId: support, createdAt: new Date("2026-11-01T10:00:00Z"), expiresAt: new Date("2027-01-01") },
      { id: `s2-${rand}`, token: `t2-${rand}`, userId: support, createdAt: at, expiresAt: new Date("2027-01-01") },
    ]);
    expect((await listPlatformStaffMembers(rt, owner)).find((m) => m.userId === support)?.lastSignInAt).toBe(at.toISOString());
  });

  it("pages one gateway's deliveries and tells refused from processed", async () => {
    const row = (n: number, over: Partial<typeof schema.webhookInbox.$inferInsert> = {}): typeof schema.webhookInbox.$inferInsert => ({ provider: "razorpay_platform", eventId: `evt-${rand}-${n}`, payloadSanitized: { event: n % 2 ? "payment.captured" : "invoice.paid" }, signatureValid: true, status: "processed", ...over });
    await rt._db.db.insert(schema.webhookInbox).values([
      ...Array.from({ length: 30 }, (_, n) => row(n)),
      row(100, { signatureValid: false, status: "rejected" }),
      row(101, { provider: "cashfree_platform", payloadSanitized: { type: "SUBSCRIPTION_STATUS_CHANGED", data: { subscription_details: { subscription_status: "CANCELLED" } } } }),
    ]);
    const last = await listBillingWebhooks(rt, support, { gateway: "razorpay", page: 2, pageSize: 25 });
    expect(last.total).toBe(31);
    expect(last.rows).toHaveLength(6);
    expect((await listBillingWebhooks(rt, support, { ...page, gateway: "razorpay", result: "refused" })).rows).toMatchObject([{ signatureValid: false, status: "rejected" }]);
    expect((await listBillingWebhooks(rt, support, { ...page, gateway: "razorpay", search: "captured" })).total).toBe(15);
    expect((await listBillingWebhooks(rt, support, { ...page, gateway: "cashfree" })).rows).toMatchObject([{ eventType: "SUBSCRIPTION_STATUS_CHANGED", detail: "CANCELLED" }]);
    await expect(listBillingWebhooks(rt, "00000000-0000-7000-8000-000000000000", { ...page, gateway: "razorpay" })).rejects.toThrow(/Forbidden/);
  });

  it("numbers every app and theme once, and gives a new theme the next number", async () => {
    const apps = (await listPlatformApps(rt, support)).map((a) => a.appNumber);
    expect(apps.length).toBeGreaterThan(1);
    expect(new Set(apps).size).toBe(apps.length);
    const before = (await listThemeTemplates(rt, support)).map((t) => t.themeNumber);
    expect(new Set(before).size).toBe(before.length);
    expect((await createThemeTemplate(rt, owner, { name: `Numbered ${rand}` })).themeNumber).toBeGreaterThan(Math.max(...before));
  });

  it("puts the brand name on our own emails and never on a store's", async () => {
    expect((await platformEmailBrand(rt._db.db, "https://x.test", "Fallback")).storeName).toBe("Fallback");
    await updatePlatformEmailBranding(rt, owner, { brandName: "BCOM <b>" });
    // The worker and the store API read it as app_rw.
    const web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 2 });
    others.push(web);
    expect((await platformEmailBrand(web._db.db, "https://x.test", "Fallback")).storeName).toBe("BCOM");
  });

  it("keeps a store queued for deletion out of the past-due tab and its warnings", async () => {
    await rt._db.db.update(schema.tenants).set({ status: "deletion_requested" }).where(eq(schema.tenants.id, id.late!));
    const subs = await listSubscriptions(rt, support, { ...page, tab: "past_due" });
    expect(subs.total).toBe(0);
    expect(subs.counts.past_due).toBe((await getPlatformInsights(rt, support)).billing.pastDue);
    expect((await listStores(rt, support, { ...page, search: `late-${rand}` })).rows[0]).toMatchObject({ billing: "past_due", attention: [] });
  });
});
