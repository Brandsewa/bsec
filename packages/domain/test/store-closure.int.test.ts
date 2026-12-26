import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { hashPassword, STORE_PERMISSIONS } from "@bs/auth";
import {
  approveTenantPurge,
  assertCanTransitionTenant,
  buildTenantContext,
  cancelTenantDeletion,
  closeStore,
  createRuntime,
  evaluateStorefrontAccess,
  getStoreClosure,
  isCheckoutAllowed,
  isMarketingAllowed,
  provisionTenant,
  reactivateStore,
  restorePlatformTenant,
  runDueTenantDeletions,
  runStoreClosureNoticeSweep,
  scheduleTenantDeletion,
  suspendPlatformTenant,
  type Runtime,
  type SubscriptionBillingProvider,
  type TenantContext,
} from "../src/index.ts";

const DAY = 24 * 3600_000;
const PASSWORD = "Correct-horse-battery-1";

let env: TestDb;
let rt: Runtime; // platform (app_platform)
let web: Runtime; // the web service as deployed: app_rw plus app_saas
let staffId: string;
let seq = 0;

const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? "";

async function makeStore(opts: { password?: boolean } = {}) {
  const slug = `close-${Date.now()}-${++seq}`;
  const r = await provisionTenant(rt, { storeName: `Shop ${seq}`, slug, planCode: "starter", owner: { email: `owner-${slug}@test.com`, name: "Owner" }, source: "platform_admin" });
  if (opts.password !== false) {
    await rt._db.db.insert(schema.accounts).values({ id: crypto.randomUUID(), userId: r.ownerId, accountId: r.ownerId, providerId: "credential", password: await hashPassword(PASSWORD) });
  }
  const [tenant] = await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.id, r.tenantId));
  const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
  return { ...r, slug, name: tenant!.name, status: tenant!.status, ctx };
}
type Store = Awaited<ReturnType<typeof makeStore>>;

const close = (s: Store, over: Partial<{ confirmName: string; password: string }> = {}, opts: Parameters<typeof closeStore>[3] = {}) =>
  closeStore(web, s.ctx, { confirmName: over.confirmName ?? s.name, password: over.password ?? PASSWORD, reasonCode: "temporary_break" }, opts);

const statusOf = async (id: string) => (await rt._db.db.select({ s: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, id)))[0]!.s;
const setSub = (tenantId: string, set: Partial<typeof schema.subscriptions.$inferInsert>) => rt._db.db.update(schema.subscriptions).set(set).where(eq(schema.subscriptions.tenantId, tenantId));
const subOf = async (tenantId: string) => (await rt._db.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)))[0]!;
const gateway = (fail?: string): SubscriptionBillingProvider =>
  ({
    name: "razorpay",
    isConfigured: () => true,
    cancelSubscription: vi.fn(async () => {
      if (fail) throw new Error(fail);
      return { status: "cancelled" };
    }),
  }) as unknown as SubscriptionBillingProvider;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  // Another suite may have left mail settings in a shared database; these tests must not try to send.
  await rt._db.db.delete(schema.platformEmailSettings);
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), saasDatabaseUrl: env.as("app_saas"), poolMax: 5 });
  staffId = (await seedPlatformStaff(rt._db.db, { email: `closure-owner-${Date.now()}@platform.test`, role: "platform_owner" })).userId;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("who may close a store", () => {
  it("only the owner, with the store name and password", async () => {
    const s = await makeStore();
    const asStaff = { ...s.ctx, roles: ["store_staff"] };
    const asSupport: TenantContext = { ...s.ctx, actor: { type: "platform_support", userId: staffId, supportSessionId: crypto.randomUUID() } };
    for (const ctx of [asStaff, asSupport]) {
      expect(await errorOf(closeStore(web, ctx, { confirmName: s.name, password: PASSWORD, reasonCode: "other" }))).toMatch(/^Forbidden/);
      expect(await errorOf(reactivateStore(web, ctx))).toMatch(/^Forbidden/);
    }
    expect(await errorOf(close(s, { confirmName: "something else" }))).toMatch(/Type the store name/);
    expect(await errorOf(close(s, { password: "wrong-password" }))).toMatch(/password is not right\./);
    expect(await statusOf(s.tenantId)).toBe(s.status);

    const noPassword = await makeStore({ password: false });
    expect(await errorOf(close(noPassword))).toMatch(/Set a password first/);
  });

  it("the tenant runtime cannot read or write the closure records", async () => {
    const run = async () => web._db.db.execute(sql`SELECT * FROM tenant_closures`);
    await expect(run()).rejects.toThrow();
  });
});

describe("the billing block", () => {
  it("refuses while a renewal is unpaid and says what is owed", async () => {
    const s = await makeStore();
    await setSub(s.tenantId, { status: "past_due", paymentRequired: false, pastDueSince: new Date() });
    const view = await getStoreClosure(web, s.ctx);
    expect(view.blockers).toEqual([expect.objectContaining({ kind: "failed_charge", currency: "INR", amountMinor: expect.any(Number) })]);
    expect(await errorOf(close(s))).toMatch(/Pay what is owed/);
    expect(await statusOf(s.tenantId)).toBe(s.status);
  });

  it("refuses while an invoice is unpaid", async () => {
    const s = await makeStore();
    await rt._db.db.insert(schema.platformInvoices).values({ tenantId: s.tenantId, number: `INV-OPEN-${s.slug}`, amountPaise: 50000, taxPaise: 0, status: "issued" });
    expect((await getStoreClosure(web, s.ctx)).blockers).toEqual([expect.objectContaining({ kind: "unpaid_invoice", amountMinor: 50000 })]);
    expect(await errorOf(close(s))).toMatch(new RegExp(`INV-OPEN-${s.slug}`));
  });

  it("does not block a store whose trial ended with nothing paid", async () => {
    const s = await makeStore();
    await setSub(s.tenantId, { status: "past_due", paymentRequired: true, pastDueSince: new Date() });
    await close(s);
    expect(await statusOf(s.tenantId)).toBe("closed");
  });
});

describe("closing", () => {
  it("stops the shop, keeps the data 90 days and records both audit trails", async () => {
    const s = await makeStore();
    await rt._db.db.execute(sql`INSERT INTO products (tenant_id, title, slug, status) VALUES (${s.tenantId}, 'Kept', ${`kept-${s.slug}`}, 'active')`);
    const now = new Date();
    const res = await close(s, {}, { now });
    expect(new Date(res.retainUntil).getTime() - now.getTime()).toBe(90 * DAY);
    expect(await statusOf(s.tenantId)).toBe("closed");

    const [domain] = await rt._db.db.select().from(schema.domains).where(eq(schema.domains.tenantId, s.tenantId)).limit(1);
    const access = await evaluateStorefrontAccess(web, domain!.hostname);
    expect(access).toMatchObject({ allowed: false, httpStatus: 503, reason: "closed", noindex: true });
    expect(isCheckoutAllowed("closed")).toBe(false);
    expect(isMarketingAllowed("closed")).toBe(false);

    const admin = await buildTenantContext(web, { entryPath: "admin", headers: new Headers({ "x-store-id": s.tenantId }), session: { user: { id: s.ownerId }, type: "staff" } });
    expect(admin!.permissions.every((p) => p.endsWith(".read"))).toBe(true);

    const view = await getStoreClosure(web, s.ctx);
    expect(view.closure?.retainUntil).toBe(res.retainUntil);
    expect(view.needsPlan).toBe(false);

    const own = await withTenant(rt._db.db, s.tenantId, (tx) => tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, s.tenantId), eq(schema.auditLogs.action, "store.closed"))));
    const platform = await rt._db.db.select().from(schema.platformAuditLogs).where(and(eq(schema.platformAuditLogs.tenantId, s.tenantId), eq(schema.platformAuditLogs.action, "tenant.closed_by_owner")));
    expect(own).toHaveLength(1);
    expect(platform).toHaveLength(1);
    expect(await errorOf(close(s))).toMatch(/already closed/);
  });

  it("stops future plan charges at the end of the paid period, and not at all if the gateway refuses", async () => {
    const s = await makeStore();
    const end = new Date(Date.now() + 20 * DAY);
    await setSub(s.tenantId, { status: "active", providerSubscriptionId: `sub_${s.slug}`, authorizedAt: new Date(), currentPeriodEnd: end });
    expect(await errorOf(close(s, {}, { billingProvider: gateway("gateway is down") }))).toMatch(/could not be stopped/);
    expect(await statusOf(s.tenantId)).toBe(s.status);

    const ok = gateway();
    await close(s, {}, { billingProvider: ok });
    expect(ok.cancelSubscription).toHaveBeenCalledWith(`sub_${s.slug}`, { atCycleEnd: true });
    expect((await subOf(s.tenantId)).cancelAt?.getTime()).toBe(end.getTime());
  });

  it("is not something staff can undo or override, and another store is untouched", async () => {
    const s = await makeStore();
    const other = await makeStore();
    await close(s);
    for (const action of [() => suspendPlatformTenant(rt, staffId, s.tenantId, "x"), () => restorePlatformTenant(rt, staffId, s.tenantId)]) {
      expect(await errorOf(action())).toMatch(/owner closed this store/);
    }
    expect(await statusOf(s.tenantId)).toBe("closed");
    expect(await statusOf(other.tenantId)).toBe(other.status);
    expect((await getStoreClosure(web, other.ctx)).closure).toBeNull();
    expect(await errorOf(reactivateStore(web, other.ctx))).toMatch(/not closed/);
  });
});

describe("reactivating", () => {
  it("returns the store to the state it had", async () => {
    const s = await makeStore();
    await close(s);
    expect(await reactivateStore(web, s.ctx)).toEqual({ status: s.status });
    expect(await statusOf(s.tenantId)).toBe(s.status);
    const [domain] = await rt._db.db.select().from(schema.domains).where(eq(schema.domains.tenantId, s.tenantId)).limit(1);
    expect((await evaluateStorefrontAccess(web, domain!.hostname)).reason).not.toBe("closed");
    // A second closure starts its own record and its own 90 days.
    await close(s);
    const rows = await rt._db.db.select().from(schema.tenantClosures).where(eq(schema.tenantClosures.tenantId, s.tenantId));
    expect(rows.filter((r) => !r.reactivatedAt)).toHaveLength(1);
    expect(rows).toHaveLength(2);
  });

  it("shows at once, even in a process that did not handle the reactivation", async () => {
    const s = await makeStore();
    await close(s);
    const [domain] = await rt._db.db.select().from(schema.domains).where(eq(schema.domains.tenantId, s.tenantId)).limit(1);
    expect((await evaluateStorefrontAccess(web, domain!.hostname)).reason).toBe("closed");
    // Another process reopened it: no cache here was told.
    await rt._db.db.update(schema.tenants).set({ status: "active" }).where(eq(schema.tenants.id, s.tenantId));
    expect((await evaluateStorefrontAccess(web, domain!.hostname)).reason).not.toBe("closed");
  });

  it("asks for a plan first when the plan has lapsed", async () => {
    const s = await makeStore();
    await close(s);
    await setSub(s.tenantId, { status: "cancelled" });
    expect((await getStoreClosure(web, s.ctx)).needsPlan).toBe(true);
    expect(await errorOf(reactivateStore(web, s.ctx))).toMatch(/Choose a plan/);
    expect(await statusOf(s.tenantId)).toBe("closed");

    await setSub(s.tenantId, { status: "active", cancelAt: null });
    await reactivateStore(web, s.ctx);
    expect(await statusOf(s.tenantId)).toBe(s.status);
  });
});

describe("retention", () => {
  it("sends the e-mails and never deletes anything by itself", async () => {
    const s = await makeStore();
    const start = new Date();
    await close(s, {}, { now: start });
    const stage = async () => (await rt._db.db.select().from(schema.tenantClosures).where(eq(schema.tenantClosures.tenantId, s.tenantId)))[0]!.noticeStage;

    for (const [day, expected] of [[0, 1], [1, 1], [76, 2], [87, 3], [90, 4], [200, 4]] as const) {
      await runStoreClosureNoticeSweep(rt, new Date(start.getTime() + day * DAY));
      expect(await stage()).toBe(expected);
    }
    await runDueTenantDeletions(rt, { deps: { now: new Date(start.getTime() + 400 * DAY) } });
    expect(await statusOf(s.tenantId)).toBe("closed");
    const [deletion] = await rt._db.db.select().from(schema.tenantDeletions).where(eq(schema.tenantDeletions.tenantId, s.tenantId));
    expect(deletion).toBeUndefined();
  });

  it("lets the platform owner delete only after the 90 days, whichever way the deletion was started", async () => {
    const s = await makeStore();
    const start = new Date();
    await close(s, {}, { now: start });
    const approve = (day: number) => approveTenantPurge(rt, staffId, { tenantId: s.tenantId, confirmSlug: s.slug }, undefined, new Date(start.getTime() + day * DAY));

    expect(await errorOf(approve(89))).toMatch(/kept until/);
    // Super Admin's own delete keeps its 30 days, but cannot shorten what a merchant was promised.
    await scheduleTenantDeletion(rt, staffId, { tenantId: s.tenantId, confirmSlug: s.slug });
    expect(await errorOf(approve(45))).toMatch(/kept until/);
    await cancelTenantDeletion(rt, staffId, s.tenantId);
    expect(await statusOf(s.tenantId)).toBe("closed");

    expect(await approve(91)).toMatchObject({ ok: true });
    expect(await statusOf(s.tenantId)).toBe("deletion_requested");
    expect(await errorOf(reactivateStore(web, s.ctx))).toMatch(/not closed/);
  });

  it("allows the lifecycle moves it needs and no others", () => {
    expect(() => assertCanTransitionTenant("closed", "active")).not.toThrow();
    expect(() => assertCanTransitionTenant("closed", "deleted")).toThrow();
    expect(() => assertCanTransitionTenant("archived", "closed")).toThrow();
  });
});
