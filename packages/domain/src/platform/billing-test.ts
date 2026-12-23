import { and, eq, inArray, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";

/**
 * Live-billing test plans (docs/LIVE-BILLING-TEST-GUIDE.md, ADR-068): one hidden plan per Indian gateway, billed every N days
 * and offered only to the stores the owner picks, so the real plans are never touched. The lock stops every other store from
 * paying while the keys are live.
 */

export type TestGateway = "razorpay" | "cashfree";

/** Razorpay refuses daily plans shorter than this. */
export const RAZORPAY_MIN_CYCLE_DAYS = 7;

const TEST_PLANS: Record<TestGateway, { code: string; name: string; defaultCycle: number }> = {
  cashfree: { code: "test_cashfree", name: "Billing test (Cashfree)", defaultCycle: 1 },
  razorpay: { code: "test_razorpay", name: "Billing test (Razorpay)", defaultCycle: 7 },
};

export interface BillingTestPlan {
  gateway: TestGateway;
  code: string;
  name: string;
  pricePaise: number;
  priceUsdCents: number | null;
  cycleDays: number;
  tenantIds: string[];
}

export interface BillingTestView {
  liveTestLock: boolean;
  mode: "test" | "live";
  plans: BillingTestPlan[];
  stores: Array<{ tenantId: string; name: string; slug: string }>;
}

export async function getBillingTest(rt: Runtime, staffUserId: string): Promise<BillingTestView> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_owner", "setting up billing tests");
  const db = rt._db.db;
  const rows = await db.select().from(schema.plans).where(inArray(schema.plans.code, Object.values(TEST_PLANS).map((p) => p.code)));
  const [settings] = await db.select().from(schema.platformBillingSettings).where(eq(schema.platformBillingSettings.id, "default")).limit(1);
  const stores = await db
    .select({ tenantId: schema.tenants.id, name: schema.tenants.name, slug: schema.tenants.slug })
    .from(schema.tenants)
    .where(and(eq(schema.tenants.kind, "store"), sql`${schema.tenants.status} NOT IN ('deleted', 'deletion_requested')`))
    .orderBy(schema.tenants.createdAt);
  return {
    liveTestLock: Boolean(settings?.liveTestLock),
    mode: settings?.mode === "live" ? "live" : "test",
    plans: (Object.keys(TEST_PLANS) as TestGateway[]).map((gateway) => {
      const def = TEST_PLANS[gateway];
      const row = rows.find((r) => r.code === def.code);
      return {
        gateway,
        code: def.code,
        name: def.name,
        pricePaise: row?.priceMonthlyPaise ?? 10_000,
        priceUsdCents: row?.priceMonthlyUsdCents !== null && row?.priceMonthlyUsdCents !== undefined ? Number(row.priceMonthlyUsdCents) : null,
        cycleDays: row?.cycleDays ?? def.defaultCycle,
        tenantIds: row?.testTenantIds ?? [],
      };
    }),
    stores: stores.map((s) => ({ ...s, slug: String(s.slug) })),
  };
}

export interface SaveBillingTestInput {
  gateway: TestGateway;
  pricePaise: number;
  /** For a store outside India paying by Razorpay. Null: rupee price / 80. */
  priceUsdCents?: number | null | undefined;
  cycleDays: number;
  tenantIds: string[];
}

export async function saveBillingTestPlan(rt: Runtime, staffUserId: string, input: SaveBillingTestInput, meta?: AuditMeta): Promise<BillingTestView> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_owner", "setting up billing tests");
  const def = TEST_PLANS[input.gateway];
  if (!def) throw new Error("Bad Request: choose Razorpay or Cashfree");
  if (!Number.isInteger(input.pricePaise) || input.pricePaise < 100 || input.pricePaise > 1_500_000) throw new Error("Bad Request: the test price is between 1 and 15,000 rupees");
  const min = input.gateway === "razorpay" ? RAZORPAY_MIN_CYCLE_DAYS : 1;
  if (!Number.isInteger(input.cycleDays) || input.cycleDays < min || input.cycleDays > 365) {
    throw new Error(input.gateway === "razorpay" ? `Bad Request: Razorpay's shortest cycle is ${RAZORPAY_MIN_CYCLE_DAYS} days` : "Bad Request: the cycle is 1 to 365 days");
  }

  await rt._db.db.transaction(async (tx) => {
    // The test plan copies Growth's limits and features, so a store on it works as usual.
    const [base] = await tx.select().from(schema.plans).where(eq(schema.plans.code, "growth")).limit(1);
    if (!base) throw new Error("Bad Request: the Growth plan is missing");
    const values = {
      priceMonthlyPaise: input.pricePaise,
      priceYearlyPaise: input.pricePaise,
      priceMonthlyUsdCents: input.priceUsdCents ?? null,
      priceYearlyUsdCents: input.priceUsdCents ?? null,
      testGateway: input.gateway,
      cycleDays: input.cycleDays,
      testTenantIds: input.tenantIds,
      updatedAt: new Date(),
    };
    await tx
      .insert(schema.plans)
      .values({ code: def.code, name: def.name, limits: base.limits, features: base.features, isPublic: false, sort: 100, ...values })
      .onConflictDoUpdate({ target: schema.plans.code, set: values });
    await writePlatformAudit(tx, staffUserId, "billing.test_plan_saved", "plan", def.code, null, { pricePaise: input.pricePaise, cycleDays: input.cycleDays, stores: input.tenantIds.length }, meta);
  });
  return getBillingTest(rt, staffUserId);
}

export async function setLiveTestLock(rt: Runtime, staffUserId: string, locked: boolean, meta?: AuditMeta): Promise<BillingTestView> {
  const staff = await assertPlatformStaff(rt, staffUserId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_owner", "locking live payments");
  await rt._db.db.transaction(async (tx) => {
    await tx
      .insert(schema.platformBillingSettings)
      .values({ id: "default", liveTestLock: locked })
      .onConflictDoUpdate({ target: schema.platformBillingSettings.id, set: { liveTestLock: locked } });
    await writePlatformAudit(tx, staffUserId, "billing.live_test_lock", "platform_billing", "default", null, { locked }, meta);
  });
  return getBillingTest(rt, staffUserId);
}
