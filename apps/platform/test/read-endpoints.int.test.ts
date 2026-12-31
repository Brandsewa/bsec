import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "@orpc/server";
import { platformContract } from "@bs/contracts";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { createLogger, createPlatformStorageConnection, createRuntime, provisionTenant, startSupportSession, type Runtime } from "@bs/domain";
import { platformRouter, type PlatformContext } from "../src/app.ts";

let env: TestDb;
let rt: Runtime;
let context: PlatformContext;
let tenantId: string;
let storageId: string;
let ownerId: string;

/**
 * Every read (GET) procedure of the platform API, called through the real router against a database that has data.
 * The router validates each response against its contract, so a mismatch between what the code returns and what the
 * Super Admin expects fails here instead of as an HTTP 500 in the browser.
 */
const INPUTS: Record<string, () => unknown> = {
  "system.health": () => undefined,
  "system.data": () => undefined,
  "backups.overview": () => undefined,
  "overview.get": () => undefined,
  "overview.insights": () => undefined,
  "lists.stores": () => ({}),
  "lists.domains": () => ({}),
  "lists.subscriptions": () => ({}),
  "lists.invoices": () => ({}),
  "lists.signups": () => ({}),
  "lists.support": () => ({}),
  "lists.audit": () => ({}),
  "lists.auditFilters": () => undefined,
  "tenants.checkAddress": () => ({ slug: "free-name" }),
  "tenants.controls": () => ({ id: tenantId }),
  "tenants.list": () => ({}),
  "tenants.get": () => ({ id: tenantId }),
  "tenants.countries": () => undefined,
  "tenants.getDetail": () => ({ id: tenantId }),
  "tenants.resetPreview": () => undefined,
  "domains.list": () => ({}),
  "plans.list": () => undefined,
  "plans.invoices": () => ({}),
  "plans.editor": () => undefined,
  "ledger.storeTransactions": () => ({}),
  "plans.listRequests": () => undefined,
  "signups.list": () => ({}),
  "marketing.status": () => undefined,
  "templates.list": () => undefined,
  "templates.get": () => ({ code: "essential-commerce" }),
  "support.list": () => ({}),
  "quotas.list": () => undefined,
  "quotas.matrix": () => undefined,
  "features.list": () => undefined,
  "staff.list": () => undefined,
  "access.overview": () => undefined,
  "access.people": () => ({}),
  "access.person": () => ({ userId: ownerId }),
  "access.agents": () => ({}),
  "access.events": () => ({}),
  "account.get": () => undefined,
  "account.sessions": () => undefined,
  "account.securityEvents": () => undefined,
  "account.activity": () => undefined,
  "audit.list": () => ({}),
  "audit.exportCsv": () => ({}),
  "settings.get": () => undefined,
  "settings.getLoginPanel": () => undefined,
  "mobileApps.list": () => undefined,
  "branding.get": () => undefined,
  "branding.history": () => undefined,
  "email.get": () => undefined,
  "email.recentDeliveries": () => ({}),
  "notifications.matrix": () => undefined,
  "notifications.branding": () => undefined,
  "notifications.inbox": () => undefined,
  "storage.list": () => ({}),
  "storage.stats": () => undefined,
  "storage.get": () => ({ id: storageId }),
  "integrations.overview": () => undefined,
  "integrations.channelStats": () => ({ channel: "email", range: "7d" }),
  "integrations.channelTransactions": () => ({ channel: "email" }),
  "integrations.listProviders": () => ({ channel: "sms" }),
  "integrations.paymentProviders": () => undefined,
  "integrations.authOverview": () => undefined,
  "integrations.billingSettings": () => undefined,
  "integrations.billingPlans": () => undefined,
  "lists.billingWebhooks": () => ({ gateway: "razorpay", search: "paid", sort: "event", dir: "asc" }),
  "marketplace.list": () => undefined,
  "marketplace.pincodeStatus": () => undefined,
  "marketplaceSellers.listReviews": () => undefined,
  "marketplaceSellers.listSellers": () => undefined,
  "billingReset.preview": () => undefined,
  "refunds.invoices": () => undefined,
  "refunds.list": () => undefined,
  "billingTest.get": () => undefined,
  "changelog.list": () => undefined,
  "compliance.list": () => ({}),
  "promotions.list": () => undefined,
  "promotions.listForTenant": () => ({ tenantId }),
  "promotions.listStores": () => ({ id: tenantId }),
  "promotions.subscription": () => ({ tenantId }),
  "promotions.quote": () => ({ planCode: "growth", termMonths: 12 }),
};

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  const staff = await seedPlatformStaff(rt._db.db, { email: "owner@platform.test", role: "platform_owner" });
  context = { rt, log: createLogger("read-endpoints-test"), session: { user: { id: staff.userId }, type: "platform_staff", createdAt: staff.freshSessionAt }, meta: {} };
  const r = await provisionTenant(rt, { storeName: "Read Test", slug: "read-test", owner: { email: "owner@read-test.test", name: "Owner" }, planCode: "growth", source: "platform_admin", actorUserId: staff.userId });
  tenantId = r.tenantId;
  ownerId = r.ownerId;
  // one row of each, so the access lists are checked against their contracts with data in them
  await rt._db.db.insert(schema.agentConnections).values({ tenantId, userId: ownerId, clientId: "read-test", clientName: "Read Test App" });
  await rt._db.db.insert(schema.securityEvents).values({ userId: ownerId, type: "sign_in", ip: "203.0.113.5" });
  await startSupportSession(rt, staff.userId, { tenantId, reason: "read endpoint check", ticketRef: "R-1", consent: "emergency" });
  const storage = await createPlatformStorageConnection(rt, staff.userId, {
    name: "Read Test S3",
    driver: "s3",
    purpose: "public_media",
    bucket: "test-bucket",
  });
  storageId = storage.id;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

function readProcedures(): string[] {
  const out: string[] = [];
  for (const [ns, procs] of Object.entries(platformContract as unknown as Record<string, Record<string, { "~orpc": { route: { method?: string } } }>>)) {
    for (const [name, def] of Object.entries(procs)) {
      if ("~orpc" in def && (def["~orpc"].route.method ?? "POST") === "GET") out.push(`${ns}.${name}`); // nested Marketing: marketing.int.test.ts
    }
  }
  return out.sort();
}

describe("platform read endpoints return what their contracts promise", () => {
  it("has a case for every GET procedure in the contract", () => {
    expect(Object.keys(INPUTS).sort()).toEqual(readProcedures());
  });

  for (const path of Object.keys(INPUTS)) {
    it(`${path} returns a valid response`, async () => {
      const [ns, name] = path.split(".") as [string, string];
      const proc = (platformRouter as unknown as Record<string, Record<string, never>>)[ns]![name]!;
      await expect(call(proc, INPUTS[path]!() as never, { context } as never)).resolves.toBeDefined();
    });
  }

  it("the tenant detail shows the real store: owner, subscription, tier, members, audit trail and no open deletion", async () => {
    const detail = (await call(platformRouter.tenants.getDetail, { id: tenantId } as never, { context } as never)) as {
      overview: { slug: string; tier: string; owner: { email: string } | null };
      billing: { subscription: { status: string } | null };
      audit: Array<{ action: string }>;
      deletion: unknown;
    };
    expect(detail.overview).toMatchObject({ slug: "read-test", tier: "M", owner: { email: "owner@read-test.test" } });
    expect(detail.billing.subscription?.status).toBe("trialing");
    expect(detail.audit.map((a) => a.action)).toEqual(expect.arrayContaining(["tenant.provisioned", "support_session.emergency_start"]));
    expect(detail.deletion).toBeNull();
  });
});
