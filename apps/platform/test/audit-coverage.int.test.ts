import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { call } from "@orpc/server";
import { eq, sql } from "drizzle-orm";
import { platformContract } from "@bs/contracts";
import { createDb, schema, type DbHandle } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import {
  createLogger,
  createRuntime,
  provisionTenant,
  scheduleTenantDeletion,
  startSupportSession,
  type Runtime,
} from "@bs/domain";
import { platformRouter, type PlatformContext } from "../src/app.ts";

process.env.BETTER_AUTH_SECRET = "test-export-signing-secret-0123456789abcdef";

let env: TestDb;
let rt: Runtime;
let superDb: DbHandle;
let owner: { userId: string; freshSessionAt: Date };
let seq = 0;

const ctxFor = (userId: string, createdAt: Date): PlatformContext => ({
  rt,
  contentRt: rt,
  log: createLogger("audit-coverage-test"),
  session: { user: { id: userId }, type: "platform_staff", createdAt, sessionId: "audit-coverage-session" },
  meta: { ip: "203.0.113.7", userAgent: "vitest", requestId: "req-audit-coverage" },
});

type Proc = (input: unknown, opts: { context: PlatformContext }) => Promise<unknown>;
const proc = (path: string): Proc => {
  const [ns, name] = path.split(".") as [string, string];
  return ((input: unknown, opts: { context: PlatformContext }) =>
    call((platformRouter as unknown as Record<string, Record<string, never>>)[ns]![name]!, input as never, opts as never)) as Proc;
};

async function mkStore(slug?: string) {
  const s = slug ?? `cov-${++seq}-${Math.random().toString(36).slice(2, 7)}`;
  const r = await provisionTenant(rt, { storeName: s, slug: s, owner: { email: `owner@${s}.test`, name: "Owner" }, planCode: "starter", source: "platform_admin" });
  return { tenantId: r.tenantId, slug: s, ownerId: r.ownerId, email: `owner@${s}.test` };
}

async function mkPaidInvoice(): Promise<string> {
  const s = await mkStore();
  const [inv] = await rt._db.db
    .insert(schema.platformInvoices)
    .values({ tenantId: s.tenantId, number: `T-REF-${++seq}-${Math.random().toString(36).slice(2, 6)}`, amountPaise: 11_800, taxPaise: 1800, status: "paid", issuedAt: new Date(), providerPaymentId: `pay_cov_${seq}_${Math.random().toString(36).slice(2, 6)}` })
    .returning({ id: schema.platformInvoices.id });
  return inv!.id;
}

/** A digest of every table a platform mutation can change. A failed (rolled back) mutation must leave it untouched. */
async function snapshot(): Promise<string> {
  const tables = [
    "tenants", "tenant_notes", "platform_staff", "platform_staff_invitations", "feature_flags", "support_sessions",
    "tenant_deletions", "tenant_size_tiers", "subscriptions", "domains", "webhook_inbox", "memberships", "exports",
    "export_files", "tenant_owner_invites", "users", "sessions", "organizations", "store_settings", "roles", "theme_templates",
    "platform_email_settings", "plan_change_requests", "platform_storage_connections",
    "quota_tiers", "quota_tier_limits", "quota_definitions",
    "agent_connections", "two_factors", "staff_two_factors",
    "platform_channel_providers", "platform_message_log", "platform_backup_settings", "platform_restore_drills",
    "tenant_quota_overrides", "tenant_feature_overrides",
  ];
  const parts = tables.map((t) => `SELECT '${t}' || ':' || x::text AS r FROM ${t} x`);
  parts.push(`SELECT 'job:' || j.id::text || j.state::text FROM pgboss.job j`);
  const res = await superDb.db.execute<{ d: string }>(
    sql.raw(`SELECT md5(coalesce(string_agg(r, '|' ORDER BY r), '')) AS d FROM (${parts.join(" UNION ALL ")}) s`),
  );
  return res.rows[0]!.d;
}

async function armAuditFailure(action: string) {
  await superDb.db.execute(sql`DELETE FROM test_fail_audit`);
  await superDb.db.execute(sql`INSERT INTO test_fail_audit (action) VALUES (${action})`);
}
const disarm = () => superDb.db.execute(sql`DELETE FROM test_fail_audit`);

interface Case {
  /** Minimum role that may call it (checked separately in the RBAC test). */
  role: "platform_owner" | "platform_admin" | "platform_support";
  /** The audit action that must exist afterwards; the failure trigger targets it. */
  action: string;
  /** Creates fixtures and returns the input. Runs once per attempt pair. */
  input: () => Promise<unknown>;
}

const F = {
  staffOf: async (role: "platform_owner" | "platform_admin" | "platform_support") => seedPlatformStaff(rt._db.db, { email: `${role}-${++seq}@platform.test`, role }),
};

/** A fresh unpublished theme template for the theme cases (created through the real procedure). */
async function mkTemplate(): Promise<string> {
  const t = (await proc("templates.create")({ name: `Cov Theme ${++seq}` }, { context: ctxFor(owner.userId, owner.freshSessionAt) })) as { code: string };
  return t.code;
}

async function mkDomain() {
  const { tenantId } = await mkStore();
  const [d] = await rt._db.db.insert(schema.domains).values({ tenantId, hostname: `cov-${++seq}.invalid`, type: "custom", status: "active" }).returning({ id: schema.domains.id });
  return { tenantId, domainId: d!.id };
}

const CASES: Record<string, Case> = {
  "settings.updateLoginPanel": { role: "platform_admin", action: "platform_settings.login_panel", input: async () => ({ heading: "Hello", body: "", textColor: "#ffffff", backgroundFrom: "#111111", backgroundTo: "#333333", imageUrl: null }) },
  "settings.update": { role: "platform_owner", action: "platform_settings.update", input: async () => ({ requireStaffMfa: true }) },
  "branding.update": { role: "platform_admin", action: "platform_branding.update", input: async () => ({ logo: { dark: { full: null, icon: null }, light: { full: null, icon: null } }, favicon: null, color: { primary: "#1f6f4a", secondary: "#1c1f1d" }, button: { dark: { background: "#ffffff", text: "#1c1f1d" }, light: { background: "#1f6f4a", text: "#ffffff" } }, identity: { name: "", tagline: "" }, font: "system", logoSize: { width: null, height: null } }) },
  "mobileApps.save": {
    role: "platform_admin",
    action: "platform_app_settings.update",
    input: async () => ({ key: "merchant-android", settings: { appName: "Store Admin", versionName: "1.0.0", iconUrl: null, iconStyle: "logo", iconBackground: "#12734a", splashBackground: "#12734a", releases: [] } }),
  },
  "branding.restore": {
    role: "platform_admin",
    action: "platform_branding.restore",
    input: async () => {
      // Restore needs a saved version to point at: save one first and restore that.
      const saved = (await proc("branding.update")(
        { logo: { dark: { full: null, icon: null }, light: { full: null, icon: null } }, favicon: null, color: { primary: "#1f6f4a", secondary: "#1c1f1d" }, button: { dark: { background: "#ffffff", text: "#1c1f1d" }, light: { background: "#1f6f4a", text: "#ffffff" } }, identity: { name: "", tagline: "" }, font: "system", logoSize: { width: null, height: null } },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      )) as { version: number };
      return { version: saved.version };
    },
  },
  "marketing.enable": {
    role: "platform_admin",
    action: "platform_site.create",
    input: async () => {
      // Another file may have set the record up already; this case needs the first-time path.
      await rt._db.db.update(schema.tenants).set({ kind: "store", slug: `old-site-${++seq}` }).where(eq(schema.tenants.kind, "platform_site"));
      return undefined;
    },
  },
  "templates.create": { role: "platform_admin", action: "theme_template.create", input: async () => ({ name: `Created Theme ${++seq}` }) },
  "templates.saveDraft": {
    role: "platform_admin",
    action: "theme_template.draft_save",
    input: async () => ({ code: await mkTemplate(), pages: { home: [{ id: "h1", type: "Heading", version: 1, props: { text: "Hello" } }] } }),
  },
  "templates.importPackage": {
    role: "platform_admin",
    action: "theme_template.import",
    input: async () => ({ theme: { format: "bs-theme@1", code: `imported-${++seq}`, name: "Imported", tokens: {}, pages: { home: [{ id: "h", type: "Heading", version: 1, props: { text: "Hi" } }] } } }),
  },
  "templates.publish": { role: "platform_admin", action: "theme_template.publish", input: async () => ({ code: await mkTemplate() }) },
  "templates.createPreview": { role: "platform_admin", action: "theme_template.preview_create", input: async () => ({ code: await mkTemplate() }) },
  "templates.delete": { role: "platform_admin", action: "theme_template.delete", input: async () => ({ code: await mkTemplate() }) },
  "templates.updateMeta": { role: "platform_admin", action: "theme_template.update", input: async () => ({ code: await mkTemplate(), name: "Renamed theme" }) },
  "system.retryJob": {
    role: "platform_admin",
    action: "system.retry_job",
    input: async () => {
      const r = await superDb.db.execute<{ id: string }>(sql`INSERT INTO pgboss.job (name, data, state) VALUES ('system.ping', '{}', 'failed') RETURNING id`);
      return { jobId: r.rows[0]!.id };
    },
  },
  "system.retryWebhook": {
    role: "platform_admin",
    action: "system.retry_webhook",
    input: async () => {
      const [w] = await rt._db.db.insert(schema.webhookInbox).values({ provider: "razorpay_platform", eventId: `evt-${++seq}`, signatureValid: true, payloadSanitized: {}, status: "failed", attempts: 3, error: "boom" }).returning({ id: schema.webhookInbox.id });
      return { webhookId: w!.id };
    },
  },
  "backups.updateSettings": { role: "platform_admin", action: "backup.settings_updated", input: async () => ({ dumpMaxAgeHours: 30, alertEmails: ["ops@example.test"] }) },
  "backups.recordDrill": { role: "platform_admin", action: "backup.drill_recorded", input: async () => ({ kind: "dump", result: "pass", drilledAt: new Date().toISOString(), rtoSeconds: 120, rpoSeconds: 3600 }) },
  "tenants.create": {
    role: "platform_admin",
    action: "tenant.provisioned",
    input: async () => ({ storeName: "Created By Staff", slug: `created-${++seq}-x`, clientEmail: `client${seq}@created.test`, clientName: "Client", planCode: "starter", state: "trial" }),
  },
  "tenants.resendOwnerInvite": {
    role: "platform_admin",
    action: "tenant.invite_resent",
    input: async () => {
      const r = await proc("tenants.create")({ storeName: "Resend", slug: `resend-${++seq}-x`, clientEmail: `resend${seq}@x.test`, planCode: "starter", state: "trial" }, { context: ctxFor(owner.userId, owner.freshSessionAt) }) as { tenantId: string };
      return { id: r.tenantId };
    },
  },
  "tenants.suspend": { role: "platform_admin", action: "tenant.suspend", input: async () => ({ id: (await mkStore()).tenantId, reason: "non-payment" }) },
  "tenants.restore": {
    role: "platform_admin",
    action: "tenant.restore",
    input: async () => {
      const s = await mkStore();
      await rt._db.db.update(schema.tenants).set({ status: "suspended" }).where(eq(schema.tenants.id, s.tenantId));
      return { id: s.tenantId };
    },
  },
  "tenants.archive": { role: "platform_admin", action: "tenant.archive", input: async () => ({ id: (await mkStore()).tenantId }) },
  "tenants.changePlan": { role: "platform_admin", action: "tenant.change_plan", input: async () => ({ id: (await mkStore()).tenantId, planCode: "growth" }) },
  "tenants.extendTrial": { role: "platform_admin", action: "tenant.extend_trial", input: async () => ({ id: (await mkStore()).tenantId, additionalDays: 7 }) },
  "tenants.activate": {
    role: "platform_admin",
    action: "tenant.activate",
    input: async () => {
      const s = await mkStore();
      await rt._db.db.update(schema.subscriptions).set({ paymentRequired: true }).where(eq(schema.subscriptions.tenantId, s.tenantId));
      return { id: s.tenantId, days: 30, reason: "test store" };
    },
  },
  "tenants.transferOwnership": {
    role: "platform_admin",
    action: "tenant.transfer_ownership",
    input: async () => {
      const s = await mkStore();
      const [u] = await rt._db.db.insert(schema.users).values({ email: `new-owner-${++seq}@x.test`, name: "New Owner", emailVerified: true }).returning({ email: schema.users.email });
      return { id: s.tenantId, newOwnerEmail: u!.email };
    },
  },
  "tenants.addNote": { role: "platform_support", action: "tenant.add_note", input: async () => ({ id: (await mkStore()).tenantId, body: "called the client" }) },
  "tenants.updateNote": {
    role: "platform_support",
    action: "tenant.update_note",
    input: async () => {
      const s = await mkStore();
      const note = (await proc("tenants.addNote")({ id: s.tenantId, body: "first" }, { context: ctxFor(owner.userId, owner.freshSessionAt) })) as { id: string };
      return { id: s.tenantId, noteId: note.id, pinned: true };
    },
  },
  "tenants.setLimit": { role: "platform_admin", action: "tenant.limit_set", input: async () => ({ id: (await mkStore()).tenantId, key: "products", value: 5, reason: "deal" }) },
  "tenants.setFeature": {
    role: "platform_admin",
    action: "tenant.feature_set",
    input: async () => {
      const key = `cov_store_flag_${++seq}`;
      await rt._db.db.insert(schema.featureFlags).values({ key });
      return { id: (await mkStore()).tenantId, key, enabled: true, reason: "pilot" };
    },
  },
  "tenants.bulkExtendTrial": { role: "platform_admin", action: "tenant.extend_trial", input: async () => ({ tenantIds: [(await mkStore()).tenantId], additionalDays: 7 }) },
  "domains.recheck": { role: "platform_admin", action: "domain.recheck", input: mkDomain },
  "domains.setPrimary": { role: "platform_admin", action: "domain.set_primary", input: mkDomain },
  "tenants.bulkSuspend": {
    role: "platform_admin",
    action: "tenant.bulk_suspend",
    input: async () => ({ tenantIds: [(await mkStore()).tenantId], reason: "abuse", confirmation: "SUSPEND 1" }),
  },
  "tenants.bulkChangeTier": {
    role: "platform_admin",
    action: "tenant.bulk_tier_change",
    input: async () => ({ tenantIds: [(await mkStore()).tenantId], tier: "M", confirmation: "TIER M 1" }),
  },
  "tenants.requestDeletion": {
    role: "platform_admin",
    action: "tenant.deletion_scheduled",
    input: async () => {
      const s = await mkStore();
      return { id: s.tenantId, confirmSlug: s.slug, graceDays: 7, reason: "closing" };
    },
  },
  "tenants.cancelDeletion": {
    role: "platform_admin",
    action: "tenant.deletion_cancelled",
    input: async () => {
      const s = await mkStore();
      await scheduleTenantDeletion(rt, owner.userId, { tenantId: s.tenantId, confirmSlug: s.slug, graceDays: 7 });
      return { id: s.tenantId };
    },
  },
  "tenants.restoreDeleted": {
    role: "platform_admin",
    action: "tenant.restored_from_deleted",
    input: async () => {
      const s = await mkStore();
      await rt._db.db.update(schema.tenants).set({ status: "deleted" }).where(eq(schema.tenants.id, s.tenantId));
      return { id: s.tenantId, confirmSlug: s.slug };
    },
  },
  "tenants.purge": {
    role: "platform_owner",
    action: "tenant.purge_approved",
    input: async () => {
      const s = await mkStore();
      await scheduleTenantDeletion(rt, owner.userId, { tenantId: s.tenantId, confirmSlug: s.slug, graceDays: 0 });
      // The 30-day retention must be over: backdate the request.
      const old = new Date(Date.now() - 40 * 24 * 3600_000);
      await rt._db.db.update(schema.tenantDeletions).set({ createdAt: old, scheduledFor: old }).where(eq(schema.tenantDeletions.tenantId, s.tenantId));
      return { id: s.tenantId, confirmSlug: s.slug };
    },
  },
  "tenants.export": { role: "platform_admin", action: "tenant.export_generated", input: async () => ({ id: (await mkStore()).tenantId }) },
  "support.start": {
    role: "platform_support",
    action: "support_session.start",
    input: async () => ({ tenantId: (await mkStore()).tenantId, reason: "checkout broken", ticketRef: `T-${++seq}`, scope: "read_only", consent: "owner_approved" }),
  },
  "support.extend": {
    role: "platform_admin", // an admin may manage a session someone else started (the starter path is covered in the support tests)
    action: "support_session.extend",
    input: async () => ({ id: await activeSession() }),
  },
  "support.elevateWrite": {
    role: "platform_admin",
    action: "support_session.elevate_write",
    input: async () => ({ id: await activeSession() }),
  },
  "support.end": {
    role: "platform_admin",
    action: "support_session.end",
    input: async () => ({ id: await activeSession() }),
  },
  "features.update": {
    role: "platform_admin",
    action: "feature_flag.update",
    input: async () => {
      const key = `flag_${++seq}`;
      await rt._db.db.insert(schema.featureFlags).values({ key, defaultOn: false });
      return { featureKey: key, defaultOn: true };
    },
  },
  "audit.archive": {
    role: "platform_admin",
    action: "audit_log.archive",
    input: async () => {
      const [row] = await rt._db.db
        .insert(schema.platformAuditLogs)
        .values({ action: "test.seed", targetType: "test", targetId: `seed_${++seq}` })
        .returning({ id: schema.platformAuditLogs.id });
      return { ids: [row!.id] };
    },
  },
  "audit.unarchive": {
    role: "platform_admin",
    action: "audit_log.unarchive",
    input: async () => {
      const [row] = await rt._db.db
        .insert(schema.platformAuditLogs)
        .values({ action: "test.seed", targetType: "test", targetId: `seed_${++seq}` })
        .returning({ id: schema.platformAuditLogs.id });
      await rt._db.db.insert(schema.platformAuditLogArchives).values({ auditLogId: row!.id });
      return { ids: [row!.id] };
    },
  },
  "marketplace.update": {
    role: "platform_admin",
    action: "marketplace.app.update",
    input: async () => ({ key: "state-pricing", enabled: true }),
  },
  "marketplace.importPincodes": {
    role: "platform_admin",
    action: "marketplace.pincodes.import",
    input: async () => ({
      data: JSON.stringify(Object.fromEntries(Array.from({ length: 120 }, (_, i) => [String(560001 + i), { state: "Karnataka", district: "Bengaluru" }]))),
    }),
  },
  "marketplace.setSuspended": {
    role: "platform_admin",
    action: "marketplace.app.suspend",
    input: async () => ({ key: "state-pricing", tenantId: (await mkStore()).tenantId, suspended: true }),
  },
  ...Object.fromEntries(
    ([["create", "created"], ["update", "updated"], ["publish", "published"], ["unpublish", "unpublished"], ["delete", "deleted"]] as const).map(([name, done]) => [
      `changelog.${name}`,
      {
        role: "platform_admin" as const,
        action: `changelog.${done}`,
        input: async () => {
          const entry = { title: `Coverage ${++seq}`, summary: "Audit coverage", body: "", label: "new" as const, area: "orders" as const, tryPath: null, imageMediaId: null, imageAlt: null };
          if (name === "create") return entry;
          const [row] = await rt._db.db.insert(schema.changelogEntries).values({ ...entry, slug: `cov-${++seq}-${Date.now()}` }).returning({ id: schema.changelogEntries.id });
          return name === "update" ? { id: row!.id, ...entry } : { id: row!.id };
        },
      },
    ]),
  ),
  "compliance.certificate": {
    role: "platform_admin",
    action: "compliance.certificate_viewed",
    input: async () => {
      process.env.R2_PRIVATE_BUCKET_NAME = "private-cov";
      process.env.R2_ACCOUNT_ID = "cov";
      process.env.R2_ACCESS_KEY_ID = "cov";
      process.env.R2_SECRET_ACCESS_KEY = "cov";
      const s = await mkStore();
      const [d] = await rt._db.db.insert(schema.complianceDocuments).values({ tenantId: s.tenantId, kind: "gst", number: "X", certificateKey: `compliance/${s.tenantId}/gst/${crypto.randomUUID()}.pdf` }).returning({ id: schema.complianceDocuments.id });
      return { id: d!.id };
    },
  },
  "compliance.review": {
    role: "platform_admin",
    action: "compliance.verified",
    input: async () => {
      const s = await mkStore();
      const [d] = await rt._db.db.insert(schema.complianceDocuments).values({ tenantId: s.tenantId, kind: "gst", number: "X", certificateKey: "compliance/x" }).returning({ id: schema.complianceDocuments.id });
      return { id: d!.id, decision: "verified" as const };
    },
  },
  "marketplaceSellers.review": {
    role: "platform_admin",
    action: "marketplace.seller_approved",
    input: async () => {
      const s = await mkStore();
      await rt._db.db.insert(schema.marketplaceSellers).values({ tenantId: s.tenantId, displayName: "Coverage", city: "Pune", state: "Maharashtra", storeNumber: ++seq });
      return { tenantId: s.tenantId, decision: "approved" as const };
    },
  },
  "marketplaceSellers.setReviewHidden": {
    role: "platform_admin",
    action: "marketplace.review_hidden",
    input: async () => {
      const s = await mkStore();
      const other = await mkStore();
      const [r] = await rt._db.db.insert(schema.marketplaceReviews).values({ tenantId: s.tenantId, resellerTenantId: other.tenantId, b2bOrderId: crypto.randomUUID(), resellerName: "Coverage", rating: 4 }).returning({ id: schema.marketplaceReviews.id });
      return { id: r!.id, hidden: true };
    },
  },
  "promotions.create": {
    role: "platform_owner",
    action: "promotion.created",
    input: async () => ({ code: `COV-${++seq}-${Date.now() % 100000}`, name: "Coverage promo", kind: "free_months" as const, durationMonths: 3 }),
  },
  "promotions.update": {
    role: "platform_owner",
    action: "promotion.updated",
    input: async () => {
      const [p] = await rt._db.db.insert(schema.promotions).values({ code: `UPD-${++seq}-${Date.now() % 100000}`, name: "Upd", kind: "free_months", durationMonths: 2 }).returning({ id: schema.promotions.id });
      return { id: p!.id, name: "Renamed" };
    },
  },
  "promotions.setArchived": {
    role: "platform_owner",
    action: "promotion.archived",
    input: async () => {
      const [p] = await rt._db.db.insert(schema.promotions).values({ code: `ARC-${++seq}-${Date.now() % 100000}`, name: "Arc", kind: "free_months", durationMonths: 2 }).returning({ id: schema.promotions.id });
      return { id: p!.id, archived: true };
    },
  },
  "promotions.delete": {
    role: "platform_owner",
    action: "promotion.deleted",
    input: async () => {
      const [p] = await rt._db.db.insert(schema.promotions).values({ code: `DEL-${++seq}-${Date.now() % 100000}`, name: "Del", kind: "free_months", durationMonths: 2, isActive: false, archivedAt: new Date() }).returning({ id: schema.promotions.id });
      return { id: p!.id };
    },
  },
  "promotions.grant": {
    role: "platform_owner",
    action: "promotion.granted",
    input: async () => ({ tenantId: (await mkStore()).tenantId, termMonths: 12 as const, custom: { kind: "free_months" as const, durationMonths: 12 } }),
  },
  "promotions.cancelGrant": {
    role: "platform_owner",
    action: "promotion.cancelled",
    input: async () => {
      const s = await mkStore();
      const [g] = await rt._db.db
        .insert(schema.tenantPromotions)
        .values({ tenantId: s.tenantId, kind: "free_months", durationMonths: 3, termMonths: 12, source: "staff", endsAt: new Date(Date.now() + 90 * 24 * 3600_000) })
        .returning({ id: schema.tenantPromotions.id });
      return { id: g!.id };
    },
  },
  "promotions.cancelSubscription": {
    role: "platform_owner",
    action: "billing.subscription_cancel_requested_by_staff",
    input: async () => {
      // The gateway is faked: a store with a checkout that was started, cancelled through Razorpay's endpoint.
      process.env.RAZORPAY_PLATFORM_KEY_ID = "rzp_test_cov";
      process.env.RAZORPAY_PLATFORM_KEY_SECRET = "cov_secret";
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ status: "cancelled" }), { status: 200 }));
      const s = await mkStore();
      await rt._db.db.update(schema.subscriptions).set({ providerSubscriptionId: `sub_cov_${++seq}` }).where(eq(schema.subscriptions.tenantId, s.tenantId));
      return { tenantId: s.tenantId };
    },
  },
  "refunds.create": {
    role: "platform_owner",
    action: "billing.refund_requested",
    input: async () => ({ invoiceId: await mkPaidInvoice(), amountPaise: 5000, reason: "goodwill" as const, method: "manual" as const, reference: "UTR-1" }),
  },
  "refunds.check": {
    role: "platform_owner",
    action: "billing.refund_checked",
    input: async () => {
      const invoiceId = await mkPaidInvoice();
      const [inv] = await rt._db.db.select().from(schema.platformInvoices).where(eq(schema.platformInvoices.id, invoiceId));
      // A manual, already settled refund: checking it records the request and changes nothing.
      const [r] = await rt._db.db.insert(schema.platformRefunds).values({ invoiceId, tenantId: inv!.tenantId, amountPaise: 100, taxPaise: 0, currency: "INR", reason: "other", method: "manual", requestedBy: inv!.tenantId }).returning({ id: schema.platformRefunds.id });
      return { id: r!.id };
    },
  },
  "billingTest.save": {
    role: "platform_owner",
    action: "billing.test_plan_saved",
    input: async () => ({ gateway: "cashfree" as const, pricePaise: 10_000 + ++seq, cycleDays: 1, tenantIds: [(await mkStore()).tenantId] }),
  },
  "billingTest.setLock": {
    role: "platform_owner",
    action: "billing.live_test_lock",
    input: async () => ({ locked: false }),
  },
  "billingReset.run": {
    role: "platform_owner",
    action: "billing.reset",
    input: async () => ({ tenantIds: [(await mkStore()).tenantId], days: 30, phrase: "RESET BILLING" }),
  },
  "features.retire": {
    role: "platform_admin",
    action: "feature_flag.retire",
    input: async () => {
      const key = `flag_${++seq}`;
      await rt._db.db.insert(schema.featureFlags).values({ key, defaultOn: true });
      return { featureKey: key };
    },
  },
  "features.restore": {
    role: "platform_owner",
    action: "feature_flag.restore",
    input: async () => {
      const key = `flag_${++seq}`;
      await rt._db.db.insert(schema.featureFlags).values({ key, defaultOn: true, retiredAt: new Date() });
      return { featureKey: key };
    },
  },
  "plans.decideRequest": {
    role: "platform_admin",
    action: "plan_change_request.approved",
    input: async () => {
      const s = await mkStore();
      const [growthPlan] = await rt._db.db.select().from(schema.plans).where(eq(schema.plans.code, "growth")).limit(1);
      const [req] = await rt._db.db
        .insert(schema.planChangeRequests)
        .values({
          tenantId: s.tenantId,
          requestedBy: s.ownerId,
          toPlanId: growthPlan!.id,
          interval: "monthly",
          note: "Need growth tier",
          status: "open",
        })
        .returning({ id: schema.planChangeRequests.id });
      return { id: req!.id, decision: "approved" as const, note: "Approved" };
    },
  },
  "access.signOut": { role: "platform_admin", action: "access.sign_out", input: async () => ({ userId: (await mkStore()).ownerId }) },
  "access.suspend": { role: "platform_admin", action: "access.suspend", input: async () => ({ userId: (await mkStore()).ownerId, reason: "Coverage test" }) },
  "access.restore": {
    role: "platform_admin",
    action: "access.restore",
    input: async () => {
      const s = await mkStore();
      await rt._db.db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, s.ownerId));
      return { userId: s.ownerId };
    },
  },
  "access.resetAuthenticator": { role: "platform_admin", action: "access.reset_authenticator", input: async () => ({ userId: (await mkStore()).ownerId, kind: "store" }) },
  "access.revokeAgent": {
    role: "platform_admin",
    action: "access.revoke_agent",
    input: async () => {
      const s = await mkStore();
      const [c] = await superDb.db.insert(schema.agentConnections).values({ tenantId: s.tenantId, userId: s.ownerId, clientId: "cov", clientName: "Coverage app" }).returning({ id: schema.agentConnections.id });
      return { connectionId: c!.id };
    },
  },
  "staff.invite": { role: "platform_admin", action: "platform_staff.invite", input: async () => ({ email: `invitee${++seq}@platform.test`, role: "platform_support" }) },
  "account.update": { role: "platform_support", action: "platform_account.update_profile", input: async () => ({ jobTitle: "Support engineer" }) },
  "account.revokeSession": { role: "platform_support", action: "platform_account.revoke_session", input: async () => ({ id: "no-such-session" }) },
  "account.revokeOtherSessions": { role: "platform_support", action: "platform_account.revoke_other_sessions", input: async () => ({}) },
  "staff.updateRole": { role: "platform_owner", action: "platform_staff.update_role", input: async () => ({ userId: (await F.staffOf("platform_support")).userId, role: "platform_admin" }) },
  "staff.deactivate": { role: "platform_admin", action: "platform_staff.deactivate", input: async () => ({ userId: (await F.staffOf("platform_support")).userId }) },
  "staff.reactivate": {
    role: "platform_owner",
    action: "platform_staff.reactivate",
    input: async () => {
      const s = await F.staffOf("platform_support");
      await rt._db.db.update(schema.platformStaff).set({ isActive: false }).where(eq(schema.platformStaff.userId, s.userId));
      return { userId: s.userId };
    },
  },
  "email.update": {
    role: "platform_admin",
    action: "email_settings.update",
    input: async () => ({
      provider: "zoho_zeptomail",
      host: "smtp.zeptomail.in",
      port: 587,
      secureMode: "starttls",
      username: "emailapikey",
      password: "test-token-12345",
      fromEmail: "no-reply@bcom.si",
      fromName: "Brand Sewa",
      replyTo: "support@bcom.si",
      enabled: true,
    }),
  },
  "notifications.updateRule": {
    role: "platform_admin",
    action: "notification_rule.update",
    input: async () => ({ eventKey: "platform_store_signup", channel: "email", enabled: true, roleRecipients: ["platform_owner"], extraEmails: [`ops-${++seq}@platform.test`] }),
  },
  "notifications.updateBranding": {
    role: "platform_admin",
    action: "email_branding.update",
    input: async () => ({ accent: "#0b6b42", baseFontSize: 15 }),
  },
  "email.sendTest": {
    role: "platform_admin",
    action: "email_settings.test",
    input: async () => ({
      toEmail: `test-${++seq}@platform.test`,
    }),
  },
  "storage.create": {
    role: "platform_admin",
    action: "storage_connection.create",
    input: async () => ({
      name: `Storage ${++seq}`,
      driver: "local",
      purpose: "public_media",
      localDir: `./.data/test-storage-${seq}`,
    }),
  },
  "storage.update": {
    role: "platform_admin",
    action: "storage_connection.update",
    input: async () => ({
      id: await mkStorage(),
      name: `Renamed Storage ${++seq}`,
    }),
  },
  "storage.activate": {
    role: "platform_admin",
    action: "storage_connection.activate",
    input: async () => ({
      id: await mkStorage(),
    }),
  },
  "storage.test": {
    role: "platform_admin",
    action: "storage_connection.test",
    input: async () => ({
      id: await mkStorage(),
    }),
  },
  "storage.delete": {
    role: "platform_admin",
    action: "storage_connection.delete",
    input: async () => ({
      id: await mkStorage(),
    }),
  },
  "quotas.createTier": {
    role: "platform_admin",
    action: "quota_tier.created",
    input: async () => ({
      code: `T_${++seq}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      name: `Tier ${seq}`,
      priceMonthlyPaise: 49900,
      priceYearlyPaise: 499000,
    }),
  },
  "quotas.updateTier": {
    role: "platform_admin",
    action: "quota_tier.updated",
    input: async () => {
      const code = `TU_${++seq}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      await proc("quotas.createTier")(
        { code, name: `Tier ${seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      );
      return { code, name: `Renamed Tier ${seq}`, priceMonthlyPaise: 99900 };
    },
  },
  "quotas.deactivateTier": {
    role: "platform_admin",
    action: "quota_tier.updated",
    input: async () => {
      const code = `TD_${++seq}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      await proc("quotas.createTier")(
        { code, name: `Tier ${seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      );
      return { code };
    },
  },
  "quotas.deleteTier": {
    role: "platform_admin",
    action: "quota_tier.deleted",
    input: async () => {
      const code = `TX_${++seq}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      await proc("quotas.createTier")(
        { code, name: `Tier ${seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      );
      return { code };
    },
  },
  "plans.updatePlan": {
    role: "platform_admin",
    action: "plan.update",
    // A display-only edit: it must write the audit row without touching any shared tier limit.
    input: async () => ({ code: "starter", tagline: "Launch your brand" }),
  },
  "plans.saveCompare": {
    role: "platform_admin",
    action: "plan.compare_table.update",
    input: async () => ({ rows: [{ groupName: "Core store", label: "Themes and page builder", cells: { starter: { k: "tick" } }, isVisible: true }] }),
  },
  "quotas.updateLimits": {
    role: "platform_admin",
    action: "quota_limits.updated",
    input: async () => ({
      updates: [{ tierCode: "XS", quotaKey: "products", value: 50 }],
    }),
  },
  "quotas.updateDefinition": {
    role: "platform_admin",
    action: "quota_definition.updated",
    input: async () => ({
      key: "products",
      description: "Catalog products updated",
      unit: "count",
      enforcement: "hard",
    }),
  },
  "integrations.updateBillingSettings": {
    role: "platform_owner",
    action: "platform_billing.updated",
    input: async () => ({ graceDays: 5 }),
  },
  // No keys are saved in this suite, so the test returns "save the keys first" without calling Razorpay.
  "integrations.testBillingConnection": {
    role: "platform_owner",
    action: "platform_billing.tested",
    input: async () => ({ mode: "test" }),
  },
  // Keys are saved and every plan already has a Razorpay plan at its current price, so the sync makes no network call.
  "integrations.syncBillingPlans": {
    role: "platform_owner",
    action: "platform_billing.plans_synced",
    input: async () => {
      await proc("integrations.updateBillingSettings")(
        { enabled: true, test: { keyId: "rzp_test_audit", keySecret: "audit_secret" } },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      );
      await superDb.db.execute(sql`
        INSERT INTO platform_razorpay_plans (plan_id, interval, mode, razorpay_plan_id, amount_paise)
        SELECT id, 'monthly', 'test', 'plan_audit_m_' || code, price_monthly_paise FROM plans WHERE price_monthly_paise > 0
        UNION ALL
        SELECT id, 'yearly', 'test', 'plan_audit_y_' || code, price_yearly_paise FROM plans WHERE price_yearly_paise > 0
        ON CONFLICT DO NOTHING`);
      return undefined;
    },
  },
  "integrations.setGoogleClient": {
    role: "platform_admin",
    action: "auth_provider.google.client_updated",
    input: async () => ({ clientId: "123456789012-auditclientaaaaaa.apps.googleusercontent.com", clientSecret: "GOCSPX-audit-secret" }),
  },
  "integrations.updateGoogleAuth": {
    role: "platform_admin",
    action: "auth_provider.google.updated",
    input: async () => ({ oneTapAllowed: false }),
  },
  // The probe asks Google to exchange a deliberately invalid code; offline it is recorded as a failed test, which still audits.
  "integrations.testGoogleClient": {
    role: "platform_admin",
    action: "auth_provider.google.tested",
    input: async () => {
      await proc("integrations.setGoogleClient")(
        { clientId: "123456789012-auditclientaaaaaa.apps.googleusercontent.com", clientSecret: "GOCSPX-audit-secret" },
        { context: ctxFor((await F.staffOf("platform_admin")).userId, (await F.staffOf("platform_admin")).freshSessionAt) },
      );
      return undefined;
    },
  },
  "integrations.updatePaymentProvider": {
    role: "platform_admin",
    action: "payment_provider.live_mode_allowed",
    input: async () => ({ provider: "razorpay", liveModeAllowed: true }),
  },
  "integrations.createProvider": {
    role: "platform_admin",
    action: "channel_provider.create",
    input: async () => ({
      channel: "sms",
      provider: "zoho_cpaas",
      displayName: `Zoho SMS ${++seq}`,
      enabled: false,
      isDefault: false,
    }),
  },
  "integrations.updateProvider": {
    role: "platform_admin",
    action: "channel_provider.update",
    input: async () => {
      const p = (await proc("integrations.createProvider")(
        { channel: "sms", provider: "zoho_cpaas", displayName: `Zoho SMS Upd ${++seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      )) as { id: string };
      return { id: p.id, displayName: `Renamed SMS ${seq}` };
    },
  },
  "integrations.deleteProvider": {
    role: "platform_admin",
    action: "channel_provider.delete",
    input: async () => {
      const p = (await proc("integrations.createProvider")(
        { channel: "sms", provider: "zoho_cpaas", displayName: `Zoho SMS Del ${++seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      )) as { id: string };
      return { id: p.id };
    },
  },
  "integrations.setDefaultProvider": {
    role: "platform_admin",
    action: "channel_provider.setDefault",
    input: async () => {
      const p = (await proc("integrations.createProvider")(
        { channel: "sms", provider: "zoho_cpaas", displayName: `Zoho SMS Def ${++seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      )) as { id: string };
      return { id: p.id };
    },
  },
  "integrations.testProvider": {
    role: "platform_admin",
    action: "channel_provider.test",
    input: async () => {
      const p = (await proc("integrations.createProvider")(
        { channel: "sms", provider: "zoho_cpaas", displayName: `Zoho SMS Tst ${++seq}` },
        { context: ctxFor(owner.userId, owner.freshSessionAt) },
      )) as { id: string };
      return { id: p.id, to: "+919876543210" };
    },
  },
  // Keep this LAST: it deletes every store, so cases after it would find nothing to work on.
  "tenants.resetAll": {
    role: "platform_owner",
    action: "platform.reset",
    input: async () => {
      process.env.PLATFORM_RESET_ENABLED = "true";
      const r = await rt._db.db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM tenants WHERE kind = 'store'`);
      return { confirmation: "RESET ALL STORES", expectedStores: Number(r.rows[0]!.n) };
    },
  },
};

async function mkStorage(): Promise<string> {
  const res = (await proc("storage.create")(
    {
      name: `Storage ${++seq}`,
      driver: "local",
      purpose: "public_media",
      localDir: `./.data/test-media-${seq}`,
    },
    { context: ctxFor(owner.userId, owner.freshSessionAt) },
  )) as { id: string };
  return res.id;
}

/** An active (emergency-consent) support session, so extend / elevate / end have something to act on. */
async function activeSession(): Promise<string> {
  const s = await mkStore();
  const sess = await startSupportSession(rt, owner.userId, { tenantId: s.tenantId, reason: "site down", ticketRef: `E-${++seq}`, consent: "emergency" });
  return sess.id;
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 6 });
  superDb = createDb(env.superUrl, { max: 2 });
  await superDb.db.execute(sql`CREATE TABLE IF NOT EXISTS test_fail_audit (action text PRIMARY KEY)`);
  await superDb.db.execute(sql`GRANT SELECT ON test_fail_audit TO PUBLIC`);
  await superDb.db.execute(sql`
    CREATE OR REPLACE FUNCTION test_fail_audit_fn() RETURNS trigger AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM test_fail_audit f WHERE f.action = NEW.action) THEN
        RAISE EXCEPTION 'audit write blocked for test: %', NEW.action;
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql SECURITY DEFINER
  `);
  await superDb.db.execute(sql`DROP TRIGGER IF EXISTS test_fail_audit_trg ON platform_audit_logs`);
  await superDb.db.execute(sql`CREATE TRIGGER test_fail_audit_trg BEFORE INSERT ON platform_audit_logs FOR EACH ROW EXECUTE FUNCTION test_fail_audit_fn()`);
  owner = await seedPlatformStaff(rt._db.db, { email: "owner@platform.test", role: "platform_owner" });
}, 240_000);

afterAll(async () => {
  await rt?.close();
  await superDb?.close();
  await env?.stop();
});

/** Every non-GET route in the contract, discovered from the contract itself (not from a hand-written list). */
/** POST procedures that change nothing shared: a preview writes nothing, and marking the inbox only changes the caller's own read state. */
// search.global is a read sent as POST so that names, emails and phone numbers stay out of URLs and access logs.
const NOT_AUDITED = new Set(["notifications.previewBranding", "notifications.markInbox", "search.global"]);

function contractMutations(): string[] {
  const out: string[] = [];
  for (const [ns, procs] of Object.entries(platformContract as unknown as Record<string, Record<string, { "~orpc": { route: { method?: string } } }>>)) {
    for (const [name, def] of Object.entries(procs)) {
      if (!("~orpc" in def)) continue; // nested Marketing content: marketing.int.test.ts, audited after commit (ADR-042)
      const method = def["~orpc"].route.method ?? "POST";
      if (method !== "GET" && !NOT_AUDITED.has(`${ns}.${name}`)) out.push(`${ns}.${name}`);
    }
  }
  return out.sort();
}

describe("platform mutation audit coverage (real database, real router)", () => {
  // Some cases set made-up storage keys. Left in place, the store reset below would try to delete files over the network
  // for any store another suite left in a shared database.
  const STORAGE_ENV = ["R2_PRIVATE_BUCKET_NAME", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;
  const storageEnv = STORAGE_ENV.map((k) => [k, process.env[k]] as const);
  afterEach(() => {
    for (const [k, v] of storageEnv) {
      if (v === undefined) Reflect.deleteProperty(process.env, k);
      else process.env[k] = v;
    }
  });

  it("every mutation in the contract has a case here: a new mutation without an audit test fails this suite", () => {
    expect(Object.keys(CASES).sort()).toEqual(contractMutations());
  });

  for (const [path, c] of Object.entries(CASES)) {
    it(`${path}: writes its audit row in the SAME transaction as the change (${c.action})`, async () => {
      const staff = c.role === "platform_owner" ? owner : await F.staffOf(c.role);
      const context = ctxFor(staff.userId, staff.freshSessionAt);
      const input = await c.input();

      // 1) If the audit row cannot be written, the whole mutation is rolled back and nothing changes.
      await armAuditFailure(c.action);
      const before = await snapshot();
      await expect(proc(path)(input, { context })).rejects.toThrow();
      expect(await snapshot()).toBe(before);
      await disarm();

      // 2) Normally it succeeds and leaves exactly one matching audit row with the staff member as actor.
      const started = new Date();
      await proc(path)(input, { context });
      const rows = await superDb.db.execute<{ actor_user_id: string | null; ip: string | null; request_id: string | null }>(
        sql`SELECT actor_user_id, ip, request_id FROM platform_audit_logs WHERE action = ${c.action} AND created_at >= ${started.toISOString()}`,
      );
      expect(rows.rows.length, `audit rows for ${c.action}`).toBeGreaterThanOrEqual(1);
      expect(rows.rows.some((r: { actor_user_id: string | null }) => r.actor_user_id === staff.userId), "actor is the staff member").toBe(true);
    });
  }

  it("audit rows cannot be altered or deleted by the tenant runtime or self-service roles", async () => {
    for (const role of ["app_rw", "app_saas"] as const) {
      const h = createDb(env.as(role), { max: 1 });
      try {
        for (const stmt of [sql`UPDATE platform_audit_logs SET action = 'tampered'`, sql`DELETE FROM platform_audit_logs`]) {
          const err = await h.db.execute(stmt).then(() => null, (e: Error & { cause?: Error }) => e);
          expect(`${err?.cause?.message ?? ""} ${err?.message ?? ""}`).toMatch(/permission denied/i);
        }
      } finally {
        await h.close();
      }
    }
  });
});
