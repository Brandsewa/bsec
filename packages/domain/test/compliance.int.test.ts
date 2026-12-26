import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  createRuntime,
  getCertificateForReview,
  getCompliance,
  getStorefrontFssaiNumber,
  listComplianceForReview,
  provisionTenant,
  requestCertificateUpload,
  reviewCompliance,
  runFssaiExpirySweep,
  setSellsFood,
  submitCompliance,
  type CertificateStorage,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { splitMediaKeysByBucket } from "../src/platform/deletion-steps.ts";

let env: TestDb;
let rt: Runtime; // platform
let web: Runtime; // app_rw, as the web service
let admin: string;
let support: string;
let seq = 0;
const removed: string[] = [];
const PDF = new TextEncoder().encode("%PDF-1.7 test");
let head: Uint8Array = PDF;

const storage: CertificateStorage = {
  presignUpload: async () => ({ uploadUrl: "https://storage.test/put", headers: {} }),
  inspect: async () => ({ bytes: 1000, head }),
  presignView: async (key) => `https://storage.test/${key}`,
  remove: async (key) => void removed.push(key),
};

const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e))?.message ?? "";

async function makeStore(country = "IN") {
  const slug = `cmp-${Date.now()}-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, planCode: "starter", owner: { email: `o-${slug}@test.com`, name: "Owner" }, source: "platform_admin" });
  await rt._db.db.update(schema.tenants).set({ country }).where(eq(schema.tenants.id, r.tenantId));
  const ctx: TenantContext = { tenantId: r.tenantId, storeStatus: "live", actor: { type: "staff", userId: r.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
  return { ...r, ctx };
}

async function submitFssai(ctx: TenantContext, expiresOn = "2030-01-31", number = "12345678901234") {
  const up = await requestCertificateUpload(web, ctx, { kind: "fssai", mime: "application/pdf", bytes: 1000 }, storage);
  await submitCompliance(web, ctx, { kind: "fssai", number, certificateKey: up.key, fssaiType: "licence", expiresOn }, storage);
  return up.key;
}
const pendingOf = async (tenantId: string) => (await listComplianceForReview(rt, admin)).find((d) => d.tenantId === tenantId)!;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  // Another suite may have left mail settings in a shared database; these tests must not try to send.
  await rt._db.db.delete(schema.platformEmailSettings);
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  admin = (await seedPlatformStaff(rt._db.db, { email: `cmp-admin-${Date.now()}@platform.test`, role: "platform_admin" })).userId;
  support = (await seedPlatformStaff(rt._db.db, { email: `cmp-support-${Date.now()}@platform.test`, role: "platform_support" })).userId;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("who is asked", () => {
  it("asks Indian stores only, and FSSAI only of food sellers", async () => {
    const s = await makeStore();
    expect(await getCompliance(web, s.ctx)).toMatchObject({ applies: true, sellsFood: null, fssaiRequired: false, actionNeeded: true });
    await setSellsFood(web, s.ctx, true);
    expect(await getCompliance(web, s.ctx)).toMatchObject({ fssaiRequired: true, actionNeeded: true });
    await setSellsFood(web, s.ctx, false);
    expect((await getCompliance(web, s.ctx)).actionNeeded).toBe(false);

    const abroad = await makeStore("US");
    expect(await getCompliance(web, abroad.ctx)).toMatchObject({ applies: false, actionNeeded: false });
    expect(await errorOf(requestCertificateUpload(web, abroad.ctx, { kind: "gst", mime: "application/pdf", bytes: 10 }, storage))).toMatch(/only to stores in India/);
  });

  it("saves the answer for a store that has no settings row yet", async () => {
    const s = await makeStore();
    await rt._db.db.delete(schema.storeSettings).where(eq(schema.storeSettings.tenantId, s.tenantId));
    await setSellsFood(web, s.ctx, true);
    expect(await getCompliance(web, s.ctx)).toMatchObject({ sellsFood: true, fssaiRequired: true });
  });
});

describe("submitting", () => {
  it("checks the numbers, the file and whose certificate it is", async () => {
    const s = await makeStore();
    const other = await makeStore();
    const up = await requestCertificateUpload(web, s.ctx, { kind: "fssai", mime: "application/pdf", bytes: 1000 }, storage);
    expect(up.key.startsWith(`compliance/${s.tenantId}/fssai/`)).toBe(true);
    const base = { kind: "fssai" as const, certificateKey: up.key, fssaiType: "licence" as const, expiresOn: "2030-01-31" };
    expect(await errorOf(submitCompliance(web, s.ctx, { ...base, number: "123" }, storage))).toMatch(/14 digits/);
    expect(await errorOf(submitCompliance(web, s.ctx, { ...base, number: "12345678901234", expiresOn: "2001-01-01" }, storage))).toMatch(/expired/);
    expect(await errorOf(submitCompliance(web, other.ctx, { ...base, number: "12345678901234" }, storage))).toMatch(/upload the certificate again/);
    head = new TextEncoder().encode("<html>");
    expect(await errorOf(submitCompliance(web, s.ctx, { ...base, number: "12345678901234" }, storage))).toMatch(/not a PDF/);
    head = PDF;
    expect(await errorOf(submitCompliance(web, s.ctx, { kind: "gst", number: "29AAAAA0000A1Z0", certificateKey: up.key, legalName: "A", state: "Karnataka" }, storage))).toMatch(/Bad Request/);
    expect(await errorOf(setSellsFood(web, { ...s.ctx, permissions: ["settings.read"] }, true))).toMatch(/settings.write/);
  });

  it("is one store's own: another store never sees it", async () => {
    const s = await makeStore();
    const other = await makeStore();
    await submitFssai(s.ctx);
    expect((await getCompliance(web, other.ctx)).fssai).toBeNull();
    const rows = await withTenant(web._db.db, other.tenantId, (tx) => tx.select().from(schema.complianceDocuments));
    expect(rows).toEqual([]);
    expect(splitMediaKeysByBucket([`compliance/${s.tenantId}/fssai/x.pdf`], true).privateKeys).toHaveLength(1);
  });
});

describe("review", () => {
  it("shows the number only once verified, and records who did what", async () => {
    const s = await makeStore();
    const first = await submitFssai(s.ctx);
    expect(await getStorefrontFssaiNumber(web, s.tenantId)).toBeNull();
    const doc = await pendingOf(s.tenantId);

    expect(await errorOf(reviewCompliance(rt, support, { id: doc.id, decision: "verified" }))).not.toBe("");
    expect(await errorOf(reviewCompliance(rt, admin, { id: doc.id, decision: "rejected" }))).toMatch(/say why/);
    await reviewCompliance(rt, admin, { id: doc.id, decision: "rejected", reason: "The scan is unreadable" });
    expect((await getCompliance(web, s.ctx)).fssai).toMatchObject({ status: "rejected", rejectionReason: "The scan is unreadable" });

    await submitFssai(s.ctx);
    expect(removed).toContain(first);
    const again = await pendingOf(s.tenantId);
    await getCertificateForReview(rt, admin, again.id, storage);
    await reviewCompliance(rt, admin, { id: again.id, decision: "verified" });
    expect(await getStorefrontFssaiNumber(web, s.tenantId)).toBe("12345678901234");
    // Not selling food any more hides the number; the verified licence stays on file.
    await setSellsFood(web, s.ctx, false);
    expect(await getStorefrontFssaiNumber(web, s.tenantId)).toBeNull();
    await setSellsFood(web, s.ctx, true);
    expect(await getStorefrontFssaiNumber(web, s.tenantId)).toBe("12345678901234");
    expect(await errorOf(reviewCompliance(rt, admin, { id: again.id, decision: "verified" }))).toMatch(/already reviewed/);

    const actions = (await rt._db.db.select().from(schema.platformAuditLogs).where(eq(schema.platformAuditLogs.tenantId, s.tenantId))).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["compliance.rejected", "compliance.certificate_viewed", "compliance.verified"]));
    const own = await withTenant(rt._db.db, s.tenantId, (tx) => tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, s.tenantId), eq(schema.auditLogs.action, "compliance.fssai_verified"))));
    expect(own).toHaveLength(1);
  });
});

describe("expiry reminders", () => {
  it("sends one at 60, 30 and 7 days and then stops", async () => {
    const s = await makeStore();
    await submitFssai(s.ctx, "2031-06-30");
    const at = (daysBefore: number) => new Date(Date.parse("2031-06-30T06:00:00Z") - daysBefore * 24 * 3600_000);
    const stage = async () => (await rt._db.db.select().from(schema.complianceDocuments).where(eq(schema.complianceDocuments.tenantId, s.tenantId)))[0]!.reminderDays;
    for (const [daysBefore, expected] of [[90, null], [60, 60], [59, 60], [30, 30], [7, 7], [1, 7]] as const) {
      await runFssaiExpirySweep(rt, at(daysBefore));
      expect(await stage()).toBe(expected);
    }
  });

  it("creates store_settings with the tenant's own name when answering the food question (2-F1)", async () => {
    const s = await makeStore();
    await withTenant(web._db.db, s.tenantId, (tx) =>
      tx.delete(schema.storeSettings).where(eq(schema.storeSettings.tenantId, s.tenantId)),
    );
    const [tenant] = await rt._db.db
      .select({ name: schema.tenants.name })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, s.tenantId))
      .limit(1);

    await setSellsFood(web, s.ctx, true);
    expect((await getCompliance(web, s.ctx)).sellsFood).toBe(true);

    const [row] = await withTenant(web._db.db, s.tenantId, (tx) =>
      tx.select({ storeName: schema.storeSettings.storeName }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, s.tenantId)).limit(1),
    );
    expect(row?.storeName).toBe(tenant?.name);
  });
});
