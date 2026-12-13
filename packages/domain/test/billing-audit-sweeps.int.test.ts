import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, like, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import {
  createPlatformQuotaTier,
  createRuntime,
  deletePlatformQuotaTier,
  issueTrialStatements,
  loadPlatformInvoicePdfData,
  markOverdueSubscriptionsPastDue,
  provisionTenant,
  renderPlatformInvoicePdf,
  PayPalBillingSubscriptionProvider,
  type Runtime,
} from "../src/index.ts";

/** Billing audit follow-ups (2026-12-06): overdue active subscriptions, no-charge trial statements, tier delete, PayPal fail-closed. */

let env: TestDb;
let rt: Runtime;
let staffUserId: string;
let seq = 0;
const DAY = 24 * 3600 * 1000;
const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;

async function store() {
  const n = ++seq;
  const r = await provisionTenant(rt, { storeName: `Audit Sweep ${n}`, slug: `audit-sweep-${n}`, planCode: "starter", owner: { email: `audit-sweep-${n}@test.com`, name: "Owner" }, source: "platform_admin" });
  return r.tenantId;
}
const subOf = async (tenantId: string) => (await rt._db.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.tenantId, tenantId)))[0]!;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  staffUserId = (await seedPlatformStaff(rt._db.db, { email: "audit-sweeps@platform.test", role: "platform_admin" })).userId;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

describe("overdue active subscriptions", () => {
  it("moves an active subscription whose paid period ended days ago to past_due, and leaves the others alone", async () => {
    const now = new Date();
    const overdue = await store();
    const recent = await store();
    const cancelling = await store();
    const unlinked = await store();
    const set = (tenantId: string, v: Partial<typeof schema.subscriptions.$inferInsert>) => rt._db.db.update(schema.subscriptions).set(v).where(eq(schema.subscriptions.tenantId, tenantId));
    await set(overdue, { status: "active", providerSubscriptionId: "sub_overdue", currentPeriodEnd: new Date(now.getTime() - 10 * DAY) });
    await set(recent, { status: "active", providerSubscriptionId: "sub_recent", currentPeriodEnd: new Date(now.getTime() - 1 * DAY) });
    await set(cancelling, { status: "active", providerSubscriptionId: "sub_cancelling", currentPeriodEnd: new Date(now.getTime() - 10 * DAY), cancelAt: new Date(now.getTime() - 10 * DAY) });
    await set(unlinked, { status: "active", providerSubscriptionId: null, currentPeriodEnd: new Date(now.getTime() - 10 * DAY) });

    await markOverdueSubscriptionsPastDue(rt, now);

    const o = await subOf(overdue);
    expect(o.status).toBe("past_due");
    expect(o.pastDueSince?.getTime()).toBe(now.getTime());
    expect((await subOf(recent)).status).toBe("active");
    expect((await subOf(cancelling)).status).toBe("active");
    expect((await subOf(unlinked)).status).toBe("active");
    const audit = await rt._db.db.select().from(schema.platformAuditLogs).where(eq(schema.platformAuditLogs.targetId, overdue));
    expect(audit.some((a) => a.action === "billing.period_overdue")).toBe(true);

    // A second run changes nothing.
    expect((await markOverdueSubscriptionsPastDue(rt, now)).marked).toBe(0);
  });
});

describe("no-charge trial statements", () => {
  it("issues one statement per 30 days once a long trial passes 7 days, from its own number series, and never twice", async () => {
    const now = new Date();
    const long = await store();
    const short = await store();
    // A 60-day trial started 40 days ago: statements due at day 7 and day 37.
    await rt._db.db.update(schema.subscriptions).set({ status: "trialing", createdAt: new Date(now.getTime() - 40 * DAY), currentPeriodEnd: new Date(now.getTime() + 20 * DAY) }).where(eq(schema.subscriptions.tenantId, long));
    // A 14-day trial started 3 days ago: not yet.
    await rt._db.db.update(schema.subscriptions).set({ status: "trialing", createdAt: new Date(now.getTime() - 3 * DAY), currentPeriodEnd: new Date(now.getTime() + 11 * DAY) }).where(eq(schema.subscriptions.tenantId, short));

    await issueTrialStatements(rt, now);
    const rows = await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, long));
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r).toMatchObject({ status: "trial", amountPaise: 0, taxPaise: 0 });
      expect(r.number).toMatch(/^BS-T\/\d{2}-\d{2}\/\d{5}$/);
    }
    expect(await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.tenantId, short))).toHaveLength(0);

    expect((await issueTrialStatements(rt, now)).issued).toBe(0);
    // The gapless GST series is untouched.
    const tax = await rt._db.db.select().from(schema.platformInvoices).where(like(schema.platformInvoices.number, "BS/%"));
    expect(tax.every((t) => t.status !== "trial")).toBe(true);

    // Super Admin can render it, and it says nothing is due.
    const data = await loadPlatformInvoicePdfData(rt, rows[0]!.id);
    expect(data?.status).toBe("trial");
    const pdf = await renderPlatformInvoicePdf(data!);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(await loadPlatformInvoicePdfData(rt, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});

describe("quota tier delete", () => {
  it("deletes a custom tier with its limits, and refuses system tiers and tiers with stores", async () => {
    const code = `DEL_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    await createPlatformQuotaTier(rt, staffUserId, { code, name: "Temp tier" });
    expect((await rt._db.db.select().from(schema.quotaTierLimits).where(eq(schema.quotaTierLimits.tierCode, code))).length).toBeGreaterThan(0);

    expect(await errorOf(deletePlatformQuotaTier(rt, staffUserId, "xs"))).toMatch(/Cannot delete tier "XS"/);

    const tenantId = await store();
    await rt._db.db.execute(sql`INSERT INTO tenant_size_tiers (tenant_id, tier) VALUES (${tenantId}, ${code}) ON CONFLICT (tenant_id) DO UPDATE SET tier = ${code}`);
    expect(await errorOf(deletePlatformQuotaTier(rt, staffUserId, code))).toMatch(/store\(s\) are on this tier/);
    await rt._db.db.execute(sql`UPDATE tenant_size_tiers SET tier = 'S' WHERE tenant_id = ${tenantId}`);

    expect(await deletePlatformQuotaTier(rt, staffUserId, code)).toEqual({ ok: true });
    expect(await rt._db.db.select().from(schema.quotaTiers).where(eq(schema.quotaTiers.code, code))).toHaveLength(0);
    expect(await rt._db.db.select().from(schema.quotaTierLimits).where(eq(schema.quotaTierLimits.tierCode, code))).toHaveLength(0);
    const audit = await rt._db.db.select().from(schema.platformAuditLogs).where(eq(schema.platformAuditLogs.targetId, code));
    expect(audit.some((a) => a.action === "quota_tier.deleted")).toBe(true);
    expect(await errorOf(deletePlatformQuotaTier(rt, staffUserId, code))).toMatch(/not found/);
  });
});

describe("PayPal generic signature check", () => {
  it("never accepts a body through the generic check", () => {
    expect(new PayPalBillingSubscriptionProvider({}).verifyWebhookSignature("{}", "anything")).toBe(false);
  });
});
