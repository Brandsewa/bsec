import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, ORPCError } from "@orpc/server";
import { platformContract } from "@bs/contracts";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { createLogger, createRuntime, type Runtime } from "@bs/domain";
import { platformRouter, type PlatformContext } from "../src/app.ts";

type Role = "platform_owner" | "platform_admin" | "platform_support";

let env: TestDb;
let rt: Runtime;

const U = "0199a000-0000-7000-8000-00000000abcd";

/** The least-privileged role allowed to call each procedure. Every procedure in the contract must be listed. */
const MIN_ROLE: Record<string, Role | "public"> = {
  "search.global": "platform_support",
  "system.health": "public",
  "system.data": "platform_support",
  "system.retryJob": "platform_admin",
  "system.retryWebhook": "platform_admin",
  "backups.overview": "platform_support",
  "backups.updateSettings": "platform_admin",
  "backups.recordDrill": "platform_admin",
  "overview.get": "platform_support",
  "overview.insights": "platform_support",
  "lists.stores": "platform_support",
  "lists.domains": "platform_support",
  "lists.subscriptions": "platform_support",
  "lists.invoices": "platform_support",
  "lists.signups": "platform_support",
  "lists.support": "platform_support",
  "lists.audit": "platform_support",
  "lists.auditFilters": "platform_support",
  "tenants.list": "platform_support",
  "tenants.get": "platform_support",
  "tenants.countries": "platform_support",
  "tenants.getDetail": "platform_support",
  "tenants.create": "platform_admin",
  "tenants.resendOwnerInvite": "platform_admin",
  "tenants.suspend": "platform_admin",
  "tenants.restore": "platform_admin",
  "tenants.archive": "platform_admin",
  "tenants.changePlan": "platform_admin",
  "tenants.extendTrial": "platform_admin",
  "tenants.activate": "platform_admin",
  "tenants.transferOwnership": "platform_admin",
  "tenants.addNote": "platform_support",
  "tenants.updateNote": "platform_support",
  "tenants.checkAddress": "platform_support",
  "tenants.controls": "platform_support",
  "tenants.setLimit": "platform_admin",
  "tenants.setFeature": "platform_admin",
  "tenants.bulkExtendTrial": "platform_admin",
  "tenants.bulkSuspend": "platform_admin",
  "tenants.bulkChangeTier": "platform_admin",
  "tenants.requestDeletion": "platform_admin",
  "tenants.cancelDeletion": "platform_admin",
  "tenants.restoreDeleted": "platform_admin",
  "tenants.resetPreview": "platform_owner",
  "tenants.resetAll": "platform_owner",
  "tenants.purge": "platform_owner",
  "tenants.export": "platform_admin",
  "domains.list": "platform_support",
  "domains.recheck": "platform_admin",
  "domains.setPrimary": "platform_admin",
  "plans.list": "platform_support",
  "plans.invoices": "platform_support",
  "plans.editor": "platform_support",
  "plans.updatePlan": "platform_admin",
  "plans.saveCompare": "platform_admin",
  "ledger.storeTransactions": "platform_support",
  "plans.listRequests": "platform_support",
  "plans.decideRequest": "platform_admin",
  "signups.list": "platform_support",
  "marketing.status": "platform_admin",
  "marketing.enable": "platform_admin",
  "templates.list": "platform_support",
  "templates.get": "platform_support",
  "templates.create": "platform_admin",
  "templates.importPackage": "platform_admin",
  "templates.saveDraft": "platform_admin",
  "templates.publish": "platform_admin",
  "templates.updateMeta": "platform_admin",
  "templates.createPreview": "platform_admin",
  "templates.delete": "platform_admin",
  "support.list": "platform_support",
  "support.start": "platform_support",
  "support.extend": "platform_support",
  "support.elevateWrite": "platform_admin",
  "support.end": "platform_support",
  "quotas.list": "platform_support",
  "quotas.matrix": "platform_support",
  "quotas.createTier": "platform_admin",
  "quotas.updateTier": "platform_admin",
  "quotas.deactivateTier": "platform_admin",
  "quotas.deleteTier": "platform_admin",
  "quotas.updateLimits": "platform_admin",
  "quotas.updateDefinition": "platform_admin",
  "features.list": "platform_support",
  "features.update": "platform_admin",
  "features.retire": "platform_admin",
  "marketplace.list": "platform_support",
  "marketplace.pincodeStatus": "platform_support",
  "marketplace.importPincodes": "platform_admin",
  "marketplace.update": "platform_admin",
  "marketplace.setSuspended": "platform_admin",
  "refunds.invoices": "platform_support",
  "refunds.list": "platform_support",
  "refunds.create": "platform_owner",
  "refunds.check": "platform_owner",
  "billingTest.get": "platform_owner",
  "billingTest.save": "platform_owner",
  "billingTest.setLock": "platform_owner",
  "billingReset.preview": "platform_owner",
  "billingReset.run": "platform_owner",
  "changelog.list": "platform_admin",
  "changelog.create": "platform_admin",
  "changelog.update": "platform_admin",
  "changelog.publish": "platform_admin",
  "changelog.unpublish": "platform_admin",
  "changelog.delete": "platform_admin",
  "compliance.list": "platform_support",
  "compliance.certificate": "platform_admin",
  "compliance.review": "platform_admin",
  "marketplaceSellers.listSellers": "platform_support",
  "marketplaceSellers.review": "platform_admin",
  "marketplaceSellers.listReviews": "platform_support",
  "marketplaceSellers.setReviewHidden": "platform_admin",
  "promotions.list": "platform_support",
  "promotions.create": "platform_owner",
  "promotions.update": "platform_owner",
  "promotions.setArchived": "platform_owner",
  "promotions.delete": "platform_owner",
  "promotions.listForTenant": "platform_support",
  "promotions.listStores": "platform_support",
  "promotions.grant": "platform_owner",
  "promotions.cancelGrant": "platform_owner",
  "promotions.subscription": "platform_support",
  "promotions.cancelSubscription": "platform_owner",
  "promotions.quote": "platform_support",
  "features.restore": "platform_owner",
  // Account: any signed-in platform staff member, acting only on their own record.
  "account.get": "platform_support",
  "account.update": "platform_support",
  "account.sessions": "platform_support",
  "account.revokeSession": "platform_support",
  "account.revokeOtherSessions": "platform_support",
  "account.securityEvents": "platform_support",
  "account.activity": "platform_support",
  "access.overview": "platform_admin",
  "access.people": "platform_admin",
  "access.person": "platform_admin",
  "access.agents": "platform_admin",
  "access.events": "platform_admin",
  "access.signOut": "platform_admin",
  "access.suspend": "platform_admin",
  "access.restore": "platform_admin",
  "access.resetAuthenticator": "platform_admin",
  "access.revokeAgent": "platform_admin",
  "staff.list": "platform_admin",
  "staff.invite": "platform_admin",
  "staff.updateRole": "platform_owner",
  "staff.deactivate": "platform_admin",
  "staff.reactivate": "platform_owner",
  "audit.list": "platform_support",
  "audit.archive": "platform_admin",
  "audit.unarchive": "platform_admin",
  "audit.exportCsv": "platform_admin",
  "email.get": "platform_support",
  "email.update": "platform_admin",
  "email.sendTest": "platform_admin",
  "email.recentDeliveries": "platform_support",
  "notifications.matrix": "platform_support",
  "notifications.updateRule": "platform_admin",
  "notifications.branding": "platform_support",
  "notifications.updateBranding": "platform_admin",
  "notifications.previewBranding": "platform_support",
  "notifications.inbox": "platform_support",
  "notifications.markInbox": "platform_support",
  "storage.list": "platform_support",
  "storage.stats": "platform_support",
  "storage.get": "platform_support",
  "storage.create": "platform_admin",
  "storage.update": "platform_admin",
  "storage.activate": "platform_admin",
  "storage.test": "platform_admin",
  "storage.delete": "platform_admin",
  "integrations.overview": "platform_support",
  "integrations.channelStats": "platform_support",
  "integrations.channelTransactions": "platform_support",
  "integrations.listProviders": "platform_support",
  "integrations.createProvider": "platform_admin",
  "integrations.updateProvider": "platform_admin",
  "integrations.deleteProvider": "platform_admin",
  "integrations.setDefaultProvider": "platform_admin",
  "integrations.testProvider": "platform_admin",
  "integrations.paymentProviders": "platform_support",
  "integrations.updatePaymentProvider": "platform_admin",
  "integrations.authOverview": "platform_support",
  "integrations.updateGoogleAuth": "platform_admin",
  "integrations.setGoogleClient": "platform_admin",
  "integrations.testGoogleClient": "platform_admin",
  "integrations.billingSettings": "platform_support",
  "integrations.billingPlans": "platform_support",
  "lists.billingWebhooks": "platform_support",
  "integrations.syncBillingPlans": "platform_owner",
  "integrations.updateBillingSettings": "platform_owner",
  "integrations.testBillingConnection": "platform_owner",
  "settings.get": "platform_support",
  "mobileApps.list": "platform_support",
  "mobileApps.save": "platform_admin",
  "branding.get": "platform_support",
  "settings.update": "platform_owner",
  "settings.getLoginPanel": "platform_support",
  "settings.updateLoginPanel": "platform_admin",
  "branding.update": "platform_admin",
  "branding.history": "platform_support",
  "branding.restore": "platform_admin",
};

/** Valid-shaped inputs, so the role check (which runs first) is what decides the outcome. */
const INPUT: Record<string, unknown> = {
  "search.global": { q: "zz", types: ["tenant"], limit: 5 },
  "account.update": {},
  "account.revokeSession": { id: "no-such-session" },
  "system.retryJob": { jobId: "x" },
  "system.retryWebhook": { webhookId: U },
  "backups.updateSettings": { dumpMaxAgeHours: 26 },
  "backups.recordDrill": { kind: "dump", result: "pass", drilledAt: "2026-11-24T00:00:00.000Z" },
  "tenants.get": { id: U },
  "tenants.getDetail": { id: U },
  "tenants.create": { storeName: "S", slug: "rbac-store", clientEmail: "c@x.test", planCode: "starter", state: "trial" },
  "tenants.resendOwnerInvite": { id: U },
  "tenants.suspend": { id: U, reason: "r" },
  "tenants.restore": { id: U },
  "tenants.archive": { id: U },
  "tenants.changePlan": { id: U, planCode: "growth" },
  "tenants.extendTrial": { id: U, additionalDays: 3 },
  "tenants.activate": { id: U, days: 30, reason: "test store" },
  "tenants.transferOwnership": { id: U, newOwnerEmail: "n@x.test" },
  "tenants.addNote": { id: U, body: "b" },
  "tenants.updateNote": { id: U, noteId: U, pinned: true },
  "tenants.checkAddress": { slug: "free-name" },
  "tenants.controls": { id: U },
  "tenants.setLimit": { id: U, key: "products", value: 5, reason: "r" },
  "tenants.setFeature": { id: U, key: "x", enabled: true, reason: "r" },
  "tenants.bulkExtendTrial": { tenantIds: [U], additionalDays: 3 },
  "domains.recheck": { tenantId: U, domainId: U },
  "domains.setPrimary": { tenantId: U, domainId: U },
  "lists.stores": {},
  "lists.domains": {},
  "lists.subscriptions": {},
  "lists.invoices": {},
  "lists.signups": {},
  "lists.support": {},
  "lists.audit": {},
  "tenants.bulkSuspend": { tenantIds: [U], reason: "r", confirmation: "SUSPEND 1" },
  "tenants.bulkChangeTier": { tenantIds: [U], tier: "M", confirmation: "TIER M 1" },
  "tenants.requestDeletion": { id: U, confirmSlug: "x" },
  "tenants.cancelDeletion": { id: U },
  "tenants.restoreDeleted": { id: U, confirmSlug: "x" },
  "tenants.resetAll": { confirmation: "x", expectedStores: 0 },
  "tenants.purge": { id: U, confirmSlug: "x" },
  "tenants.export": { id: U },
  "support.start": { tenantId: U, reason: "reason", ticketRef: "T", scope: "read_only", consent: "owner_approved" },
  "support.extend": { id: U },
  "support.elevateWrite": { id: U },
  "support.end": { id: U },
  "templates.get": { code: "essential-commerce" },
  "templates.create": { name: "Rbac Theme" },
  "templates.importPackage": { theme: { format: "bs-theme@1", code: "rbac-imported", name: "Rbac import", tokens: {}, pages: { home: [] } } },
  "templates.saveDraft": { code: "essential-commerce", pages: { home: [] } },
  "templates.publish": { code: "essential-commerce" },
  "templates.updateMeta": { code: "essential-commerce", name: "Renamed" },
  "templates.createPreview": { code: "essential-commerce" },
  "templates.delete": { code: "rbac-missing-theme" },
  "features.update": { featureKey: "k", defaultOn: true },
  "features.retire": { featureKey: "k" },
  "changelog.create": { title: "Rbac entry", summary: "Rbac", body: "", label: "new", area: "orders", tryPath: null, imageMediaId: null, imageAlt: null },
  "changelog.update": { id: U, title: "Rbac entry", summary: "Rbac", body: "", label: "new", area: "orders", tryPath: null, imageMediaId: null, imageAlt: null },
  "changelog.publish": { id: U },
  "changelog.unpublish": { id: U },
  "changelog.delete": { id: U },
  "compliance.certificate": { id: U },
  "compliance.review": { id: U, decision: "verified" },
  "marketplaceSellers.listSellers": {},
  "marketplaceSellers.review": { tenantId: U, decision: "approved" },
  "marketplaceSellers.listReviews": {},
  "marketplaceSellers.setReviewHidden": { id: U, hidden: true },
  "promotions.create": { code: "RBAC-TEST", name: "Rbac", kind: "free_months", durationMonths: 1 },
  "marketplace.importPincodes": { data: "{}" },
  "marketplace.update": { key: "state-pricing", enabled: true },
  "marketplace.setSuspended": { key: "state-pricing", tenantId: U, suspended: true },
  "promotions.update": { id: U, name: "x" },
  "billingReset.run": { tenantIds: [U], days: 30, phrase: "no" },
  "refunds.create": { invoiceId: U, amountPaise: 100, reason: "other", method: "manual", reference: "x" },
  "refunds.check": { id: U },
  "billingTest.save": { gateway: "cashfree", pricePaise: 10000, cycleDays: 1, tenantIds: [] },
  "billingTest.setLock": { locked: false },
  "promotions.setArchived": { id: U, archived: true },
  "promotions.delete": { id: U },
  "promotions.listForTenant": { tenantId: U },
  "promotions.listStores": { id: U },
  "promotions.grant": { tenantId: U, termMonths: 12, custom: { kind: "free_months", durationMonths: 1 } },
  "promotions.cancelGrant": { id: U },
  "promotions.subscription": { tenantId: U },
  "promotions.cancelSubscription": { tenantId: U },
  "promotions.quote": { planCode: "starter", termMonths: 12 },
  "audit.archive": { ids: [U] },
  "audit.unarchive": { ids: [U] },
  "features.restore": { featureKey: "k" },
  "plans.decideRequest": { id: U, decision: "declined" },
  "settings.update": { requireStaffMfa: true },
  "settings.updateLoginPanel": { heading: "Hello", body: "", textColor: "#ffffff", backgroundFrom: "#111111", backgroundTo: "#333333", imageUrl: null, verticalAlign: "middle" },
  "mobileApps.save": { key: "merchant-android", settings: { appName: "Store Admin", versionName: "1.0.0", iconUrl: null, iconStyle: "logo", iconBackground: "#12734a", splashBackground: "#12734a", releases: [] } },
  "branding.restore": { version: 1 },
  "branding.update": { logo: { dark: { full: null, icon: null }, light: { full: null, icon: null } }, favicon: null, color: { primary: "#1f6f4a", secondary: "#1c1f1d" }, button: { dark: { background: "#ffffff", text: "#1c1f1d" }, light: { background: "#1f6f4a", text: "#ffffff" } }, identity: { name: "", tagline: "" }, font: "system", logoSize: { width: null, height: null } },
  "access.people": {},
  "access.person": { userId: U },
  "access.agents": {},
  "access.events": {},
  "access.signOut": { userId: U },
  "access.suspend": { userId: U, reason: "No reason" },
  "access.restore": { userId: U },
  "access.resetAuthenticator": { userId: U, kind: "store" },
  "access.revokeAgent": { connectionId: U },
  "staff.invite": { email: "i@x.test", role: "platform_support" },
  "staff.updateRole": { userId: U, role: "platform_admin" },
  "staff.deactivate": { userId: U },
  "staff.reactivate": { userId: U },
  "email.update": {
    provider: "zoho_zeptomail",
    host: "smtp.zeptomail.in",
    port: 587,
    secureMode: "starttls",
    username: "emailapikey",
    fromEmail: "no-reply@bcom.si",
    fromName: "Brand Sewa",
    enabled: true,
  },
  "email.sendTest": { toEmail: "admin@platform.test" },
  "notifications.updateRule": { eventKey: "platform_store_signup", channel: "email", enabled: true },
  "notifications.updateBranding": { accent: "#0b6b42" },
  "notifications.previewBranding": { accent: "#0b6b42" },
  "notifications.markInbox": { all: true },
  "storage.list": {},
  "storage.stats": {},
  "storage.get": { id: U },
  "storage.create": { name: "Rbac Storage", driver: "local", purpose: "public_media" },
  "storage.update": { id: U, name: "Renamed Storage" },
  "storage.activate": { id: U },
  "storage.test": { id: U },
  "storage.delete": { id: U },
  "integrations.overview": {},
  "integrations.channelStats": { channel: "email", range: "7d" },
  "integrations.channelTransactions": { channel: "email" },
  "integrations.listProviders": { channel: "sms" },
  "integrations.createProvider": { channel: "sms", provider: "zoho_cpaas", displayName: "Zoho SMS", enabled: false, isDefault: false },
  "integrations.updateProvider": { id: U, displayName: "Zoho SMS Renamed" },
  "integrations.deleteProvider": { id: U },
  "integrations.setDefaultProvider": { id: U },
  "integrations.updatePaymentProvider": { provider: "stripe", enabled: true },
  "integrations.authOverview": {},
  "integrations.updateGoogleAuth": { oneTapAllowed: true },
  "integrations.setGoogleClient": { clientId: "123456789012-rbacclientaaaaaaaa.apps.googleusercontent.com", clientSecret: "GOCSPX-rbac-secret" },
  "integrations.testGoogleClient": {},
  "integrations.billingSettings": {},
  "integrations.billingPlans": {},
  "lists.billingWebhooks": { gateway: "razorpay" },
  "integrations.syncBillingPlans": {},
  "integrations.updateBillingSettings": { graceDays: 7 },
  "integrations.testBillingConnection": { mode: "test" },
  "integrations.testProvider": { id: U, to: "+919876543210" },
  "plans.editor": {},
  "plans.updatePlan": { code: "starter", tagline: "Launch your brand" },
  "plans.saveCompare": { rows: [] },
  "ledger.storeTransactions": {},
  "quotas.matrix": {},
  "quotas.createTier": { code: "RBAC_TIER", name: "RBAC Tier" },
  "quotas.updateTier": { code: "XS", name: "Renamed XS" },
  "quotas.deactivateTier": { code: "NON_EXISTENT" },
  "quotas.deleteTier": { code: "NON_EXISTENT" },
  "quotas.updateLimits": { updates: [{ tierCode: "XS", quotaKey: "products", value: 50 }] },
  "quotas.updateDefinition": { key: "products", description: "Desc" },
};

const RANK: Record<Role, number> = { platform_support: 1, platform_admin: 2, platform_owner: 3 };

const ctx = (session: PlatformContext["session"]): PlatformContext => ({ rt, log: createLogger("rbac-test"), session, meta: {} });

async function codeOf(path: string, context: PlatformContext): Promise<string> {
  const [ns, name] = path.split(".") as [string, string];
  const proc = (platformRouter as unknown as Record<string, Record<string, never>>)[ns]![name]!;
  try {
    await call(proc, (INPUT[path] ?? undefined) as never, { context } as never);
    return "OK";
  } catch (err) {
    return err instanceof ORPCError ? err.code : `ERR:${(err as Error).message}`;
  }
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 4 });
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

function everyProcedure(): string[] {
  const out: string[] = [];
  for (const [ns, procs] of Object.entries(platformContract as unknown as Record<string, Record<string, unknown>>)) {
    // Marketing's nested content procedures have their own suite (marketing.int.test.ts).
    for (const [name, def] of Object.entries(procs)) if ("~orpc" in (def as object)) out.push(`${ns}.${name}`);
  }
  return out.sort();
}

describe("platform authorization", () => {
  it("every procedure in the contract has a declared minimum role", () => {
    expect(Object.keys(MIN_ROLE).sort()).toEqual(everyProcedure());
  });

  it("refuses every protected procedure without a session, with a customer session, and without a MFA-fresh session", async () => {
    const stale = await seedPlatformStaff(rt._db.db, { email: "stale@platform.test", role: "platform_owner" });
    const noMfa = await seedPlatformStaff(rt._db.db, { email: "nomfa@platform.test", role: "platform_owner", mfa: "none" });
    const unfinished = await seedPlatformStaff(rt._db.db, { email: "unfinished@platform.test", role: "platform_owner", mfa: "enrolled_not_completed" });
    const inactive = await seedPlatformStaff(rt._db.db, { email: "inactive@platform.test", role: "platform_owner", active: false });

    for (const [path, min] of Object.entries(MIN_ROLE)) {
      if (min === "public") continue;
      expect(await codeOf(path, ctx(null)), `${path} without session`).toBe("UNAUTHORIZED");
      expect(await codeOf(path, ctx({ user: { id: U }, type: "customer", createdAt: new Date() })), `${path} customer`).toBe("UNAUTHORIZED");
      expect(await codeOf(path, ctx({ user: { id: stale.userId }, type: "platform_staff", createdAt: stale.staleSessionAt })), `${path} stale session`).toBe("FORBIDDEN");
      expect(await codeOf(path, ctx({ user: { id: noMfa.userId }, type: "platform_staff", createdAt: new Date() })), `${path} no MFA`).toBe("FORBIDDEN");
      expect(await codeOf(path, ctx({ user: { id: unfinished.userId }, type: "platform_staff", createdAt: new Date() })), `${path} unfinished MFA`).toBe("FORBIDDEN");
      expect(await codeOf(path, ctx({ user: { id: inactive.userId }, type: "platform_staff", createdAt: new Date() })), `${path} inactive`).toBe("FORBIDDEN");
    }
  });

  it("enforces the minimum role on every procedure: a lower role gets FORBIDDEN before anything runs", async () => {
    const staff: Record<Role, { userId: string; freshSessionAt: Date }> = {
      platform_support: await seedPlatformStaff(rt._db.db, { email: "support@platform.test", role: "platform_support" }),
      platform_admin: await seedPlatformStaff(rt._db.db, { email: "admin@platform.test", role: "platform_admin" }),
      platform_owner: await seedPlatformStaff(rt._db.db, { email: "owner@platform.test", role: "platform_owner" }),
    };
    for (const [path, min] of Object.entries(MIN_ROLE)) {
      if (min === "public") continue;
      for (const role of Object.keys(RANK) as Role[]) {
        const code = await codeOf(path, ctx({ user: { id: staff[role].userId }, type: "platform_staff", createdAt: staff[role].freshSessionAt }));
        if (RANK[role] < RANK[min]) {
          expect(code, `${role} calling ${path} (needs ${min})`).toBe("FORBIDDEN");
        } else {
          // allowed by role: it may still fail on the fake ids/business rules, but never on authorization
          expect(["UNAUTHORIZED"], `${role} calling ${path}`).not.toContain(code);
          if (code === "FORBIDDEN") {
            // the only FORBIDDEN an authorized role may get is a business rule, never the role gate
            const [ns, name] = path.split(".") as [string, string];
            const proc = (platformRouter as unknown as Record<string, Record<string, never>>)[ns]![name]!;
            const err = await call(proc, (INPUT[path] ?? undefined) as never, { context: ctx({ user: { id: staff[role].userId }, type: "platform_staff", createdAt: staff[role].freshSessionAt }) } as never).catch((e: Error) => e);
            expect((err as Error).message, `${role} calling ${path}`).not.toMatch(/requires the .* role or higher/);
          }
        }
      }
    }
  });

  it("the health check stays public", async () => {
    expect(await codeOf("system.health", ctx(null))).toBe("OK");
  });
});
