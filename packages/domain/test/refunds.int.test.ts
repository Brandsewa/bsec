import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  checkRefund,
  createRefund,
  createRuntime,
  getBillingTest,
  listAvailablePlans,
  listRefundableInvoices,
  loadCreditNoteData,
  provisionTenant,
  RefundRefusedError,
  renderCreditNotePdf,
  saveBillingTestPlan,
  setLiveTestLock,
  subscribeToPlan,
  syncPendingRefunds,
  updatePlatformBillingSettings,
  type GatewayRefundRequest,
  type RefundGateway,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let owner: string;
let admin: string;
let seq = 0;
const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? null;

async function makeStore() {
  const slug = `ref-store-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "growth", owner: { email: `owner-${slug}@test.com`, name: "Owner" }, source: "platform_admin" });
  const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
  return { ...r, ctx };
}

async function paidInvoice(tenantId: string, paymentId = `pay_${++seq}`) {
  const [inv] = await rt._db.db
    .insert(schema.platformInvoices)
    .values({ tenantId, number: `T-${++seq}`, amountPaise: 11_800, taxPaise: 1_800, status: "paid", issuedAt: new Date(), paidAt: new Date(), providerPaymentId: paymentId })
    .returning();
  return inv!;
}

/** A gateway that records what it was asked and answers as told. */
function fakeGateway(answers: Array<"processed" | "pending" | "refused" | "lost">) {
  const calls: Array<{ kind: "create" | "fetch"; req: GatewayRefundRequest }> = [];
  const next = (kind: "create" | "fetch", req: GatewayRefundRequest) => {
    calls.push({ kind, req });
    const a = answers.shift() ?? "processed";
    if (a === "refused") throw new RefundRefusedError("The payment is too old to refund");
    if (a === "lost") throw new Error("socket hang up");
    return Promise.resolve({ status: a, gatewayRefundId: `rfnd_${calls.length}` });
  };
  const gateway: RefundGateway = { create: (r) => next("create", r), fetch: (r) => next("fetch", r) };
  return { gateway, calls };
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  owner = (await seedPlatformStaff(rt._db.db, { email: "ref-owner@platform.test", role: "platform_owner" })).userId;
  admin = (await seedPlatformStaff(rt._db.db, { email: "ref-admin@platform.test", role: "platform_admin" })).userId;
}, 180_000);

afterAll(async () => {
  await rt?._db.db.execute(sql`DELETE FROM platform_billing_settings`);
  await rt?.close();
  await env?.stop();
});

const base = { reason: "duplicate_payment" as const, method: "gateway" as const };

describe("platform refunds", () => {
  it("refunds in parts, never more than was paid, with credit notes whose tax adds up to the invoice's", async () => {
    const store = await makeStore();
    const inv = await paidInvoice(store.tenantId);
    const fake = fakeGateway([]);
    expect(await errorOf(createRefund(rt, admin, { ...base, invoiceId: inv.id, amountPaise: 100 }, undefined, fake))).toMatch(/platform_owner|Forbidden/i);

    const first = await createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 3_333 }, undefined, { gateway: fake.gateway });
    expect(first).toMatchObject({ status: "processed", creditNoteNumber: expect.stringMatching(/^BS-CN\//) });
    expect(fake.calls[0]!.req).toMatchObject({ gateway: "razorpay", paymentId: inv.providerPaymentId, amountMinor: 3_333 });
    expect(await errorOf(createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 9_000 }, undefined, { gateway: fake.gateway }))).toMatch(/only 84\.67 is left/);
    await createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 8_467 }, undefined, { gateway: fake.gateway });
    expect(await errorOf(createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 100 }, undefined, { gateway: fake.gateway }))).toMatch(/fully refunded/);
    const rows = await rt._db.db.select().from(schema.platformRefunds).where(eq(schema.platformRefunds.invoiceId, inv.id));
    expect(rows.reduce((n, r) => n + r.taxPaise, 0)).toBe(1_800);
    expect((await listRefundableInvoices(rt, admin)).find((i) => i.invoiceId === inv.id)!.refundedPaise).toBe(11_800);

    const note = await loadCreditNoteData(rt, first.id);
    expect((await renderCreditNotePdf(note!)).subarray(0, 4).toString()).toBe("%PDF");
    expect(await loadCreditNoteData(rt, first.id, (await makeStore()).tenantId)).toBeNull(); // another store's
  });

  it("two refunds at once cannot exceed the invoice", async () => {
    const inv = await paidInvoice((await makeStore()).tenantId);
    const results = await Promise.allSettled([1, 2].map(() => createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 8_000 }, undefined, { gateway: fakeGateway([]).gateway })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("a refusal fails the refund and frees the money; a lost answer stays pending and is retried with the same key", async () => {
    const inv = await paidInvoice((await makeStore()).tenantId);
    const refused = await createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 11_800 }, undefined, { gateway: fakeGateway(["refused"]).gateway });
    expect(refused).toMatchObject({ status: "failed", failureReason: expect.stringMatching(/too old/), creditNoteNumber: null });

    const lost = fakeGateway(["lost", "pending", "processed"]);
    const r = await createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 11_800 }, undefined, { gateway: lost.gateway });
    expect(r).toMatchObject({ status: "pending", failureReason: expect.stringMatching(/Not confirmed yet/) });
    expect(await errorOf(createRefund(rt, owner, { ...base, invoiceId: inv.id, amountPaise: 100 }, undefined, { gateway: lost.gateway }))).toMatch(/fully refunded/);
    await checkRefund(rt, owner, r.id, undefined, { gateway: lost.gateway });
    await rt._db.db.update(schema.platformRefunds).set({ createdAt: new Date(Date.now() - 600_000) }).where(eq(schema.platformRefunds.id, r.id));
    await syncPendingRefunds(rt, { gateway: lost.gateway });
    expect(lost.calls.map((c) => c.kind)).toEqual(["create", "create", "fetch"]);
    expect(new Set(lost.calls.map((c) => c.req.refundId)).size).toBe(1);
    const [done] = await rt._db.db.select().from(schema.platformRefunds).where(eq(schema.platformRefunds.id, r.id));
    expect(done!.status).toBe("processed");
  });

  it("records a manual refund with its reference and gives it a credit note", async () => {
    const inv = await paidInvoice((await makeStore()).tenantId);
    expect(await errorOf(createRefund(rt, owner, { invoiceId: inv.id, amountPaise: 500, reason: "goodwill", method: "manual" }))).toMatch(/reference/);
    expect(await createRefund(rt, owner, { invoiceId: inv.id, amountPaise: 500, reason: "goodwill", method: "manual", reference: "UTR123" })).toMatchObject({ status: "processed", method: "manual" });
  });
});

describe("billing test plans and the live lock", () => {
  it("are offered only to the chosen stores, and live payments can be limited to them", async () => {
    const chosen = await makeStore();
    const other = await makeStore();
    expect(await errorOf(saveBillingTestPlan(rt, owner, { gateway: "razorpay", pricePaise: 10_000, cycleDays: 3, tenantIds: [] }))).toMatch(/shortest cycle is 7/);
    await saveBillingTestPlan(rt, owner, { gateway: "cashfree", pricePaise: 10_000, cycleDays: 1, tenantIds: [chosen.tenantId] });
    expect((await getBillingTest(rt, owner)).plans.find((p) => p.gateway === "cashfree")).toMatchObject({ cycleDays: 1, tenantIds: [chosen.tenantId] });
    expect((await listAvailablePlans(rt, chosen.ctx)).map((p) => p.code)).toContain("test_cashfree");
    expect((await listAvailablePlans(rt, other.ctx)).map((p) => p.code)).not.toContain("test_cashfree");

    await updatePlatformBillingSettings(rt, owner, { enabled: true, test: { keyId: "rzp_test_x", keySecret: "x_secret_value" } });
    await updatePlatformBillingSettings(rt, owner, { enabled: true, mode: "live", live: { keyId: "rzp_live_x", keySecret: "x_live_value" } });
    await setLiveTestLock(rt, owner, true);
    expect(await errorOf(subscribeToPlan(rt, other.ctx, { planCode: "test_cashfree", interval: "monthly" }))).toMatch(/from the list/);
    expect(await errorOf(subscribeToPlan(rt, other.ctx, { planCode: "starter", interval: "monthly" }))).toMatch(/not open for your store/);
  });
});
