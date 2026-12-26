import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantTable } from "../tenant-table.ts";
import { bytea, citext } from "./custom-types.ts";
import { users } from "./identity.ts";
import { organizations, tenants } from "./tenants.ts";

export { citext, organizations, tenants };

/**
 * Domains: hostname to tenant mapping for host resolution (PLAN §4, §5.1).
 * Platform-managed; no RLS.
 */
export const domains = pgTable("domains", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  hostname: citext("hostname").notNull().unique(),
  type: text("type").notNull().default("platform_subdomain"),
  isPrimary: boolean("is_primary").notNull().default(false),
  status: text("status").notNull().default("active"),
  prevalidateTxt: boolean("prevalidate_txt").default(false),
  cfCustomHostnameId: text("cf_custom_hostname_id"),
  verification: jsonb("verification"),
  sslStatus: text("ssl_status"),
  failureReason: text("failure_reason"),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  /** unknown | dns_missing | dns_wrong | dns_ok | reachable (migration 0081): what the domain's own DNS and a real request showed. */
  routingStatus: text("routing_status"),
  routingDetail: jsonb("routing_detail"),
  routingCheckedAt: timestamp("routing_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
}, (t) => [
  // A store's own domains (list, primary, quota count) are read by tenant (audit A10-02, migration 0114).
  index("domains_tenant_id_idx").on(t.tenantId),
]);

/**
 * Feature flags catalog: global flag definitions (PLAN §5.1, M1).
 * Platform-managed; no RLS.
 */
export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  defaultOn: boolean("default_on").notNull().default(false),
  rules: jsonb("rules"),
  killSwitch: boolean("kill_switch").notNull().default(false),
  /** "release": temporary rollout flag that can be retired. "kill_switch": long-lived emergency switch, never retired (migration 0063). */
  kind: text("kind").notNull().default("release"),
  description: text("description"),
  /** Set when the feature was made permanent: the flag is then always on and hidden from the main list. */
  retiredAt: timestamp("retired_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Tenant feature overrides: per-store overrides for feature flags (PLAN §5.1, M1).
 * Tenant table: RLS enabled.
 */
export const tenantFeatureOverrides = tenantTable(
  "tenant_feature_overrides",
  {
    key: text("key").notNull().references(() => featureFlags.key, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull(),
    setBy: uuid("set_by"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.key] }),
  ],
);

/**
 * Platform staff: super admin team members (PLAN §5.1).
 * Distinct from store staff; platform-managed; no RLS.
 */
export const platformStaff = pgTable("platform_staff", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("platform_support"),
  isActive: boolean("is_active").notNull().default(true),
  mfaRequired: boolean("mfa_required").notNull().default(false),
  /** Set when MFA enrolment completed; a session is only valid if it was created after this. */
  mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Platform Staff Invitations: Pending invites for new Super Admin members (PLAN §6).
 * Platform-managed; no RLS.
 */
export const platformStaffInvitations = pgTable("platform_staff_invitations", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  email: citext("email").notNull().unique(),
  role: text("role").notNull().default("platform_support"),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Support Sessions: Audited time-boxed impersonation (PLAN §5.1, §6.3).
 * Platform-managed; no RLS.
 */
export const supportSessions = pgTable("support_sessions", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  platformUserId: uuid("platform_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  impersonatedUserId: uuid("impersonated_user_id").references(() => users.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  ticketRef: text("ticket_ref").notNull(),
  scope: text("scope").notNull().default("read_only"), // 'read_only' | 'write'
  consent: text("consent").notNull().default("owner_approved"), // 'owner_approved' | 'standing_consent' | 'emergency'
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`now()`),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  endedBy: uuid("ended_by").references(() => users.id, { onDelete: "set null" }),
  actionsCount: integer("actions_count").notNull().default(0),
  /** SHA-256 of the raw support token (shown once to the staff member who started the session). */
  tokenHash: text("token_hash").unique(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  deniedAt: timestamp("denied_at", { withTimezone: true }),
  extendedAt: timestamp("extended_at", { withTimezone: true }),
  writeConfirmedAt: timestamp("write_confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Tenant Deletions: Long-running deletion workflow (PLAN §5.1, §6.4).
 * Platform-managed; no RLS.
 */
export const tenantDeletions = pgTable("tenant_deletions", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  step: text("step").notNull().default("requested"), // 'requested', 'exported', 'billing_stopped', 'domains_disconnected', 'media_scheduled', 'db_purged', 'verified', 'deleted'
  exportId: uuid("export_id"),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
  error: text("error"),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * A store its owner closed (ADR-075). Platform-managed; no RLS, and the tenant runtime has no access (migration 0170).
 * The open closure is the one with no `reactivatedAt`.
 */
export const tenantClosures = pgTable("tenant_closures", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  closedBy: uuid("closed_by").references(() => users.id, { onDelete: "set null" }),
  reasonCode: text("reason_code").notNull(),
  reason: text("reason"),
  /** Where reactivation puts the store back. */
  previousStatus: text("previous_status").notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true }).notNull().default(sql`now()`),
  /** Data is kept at least until this moment; deletion after it is still a manual staff action. */
  retainUntil: timestamp("retain_until", { withTimezone: true }).notNull(),
  /** E-mails already sent: 0 none, 1 confirmation, 2 and 3 reminders, 4 retention over. */
  noticeStage: integer("notice_stage").notNull().default(0),
  reactivatedAt: timestamp("reactivated_at", { withTimezone: true }),
  reactivatedBy: uuid("reactivated_by").references(() => users.id, { onDelete: "set null" }),
});

/**
 * Tenant Notes: Internal operator notes for Super Admin (PLAN §6 "Notes tab").
 * Platform-managed; no RLS.
 */
export const tenantNotes = pgTable("tenant_notes", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  /** Set while the note is pinned to the top of the store's notes (migration 0167). */
  pinnedAt: timestamp("pinned_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});


/**
 * Export archive contents (gzipped JSON). Platform-only: the tenant runtime has no access.
 */
export const exportFiles = pgTable("export_files", {
  exportId: uuid("export_id").primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull().default("application/gzip"),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Platform Settings (single row, id = 'default'): platform-wide operational toggles.
 * Created empty by migration 0073 on purpose — absence means the environment default
 * (required in production, optional when APP_ENV=local). The Super Admin toggle writes the row.
 * Platform-level: no tenant column, writable only by app_platform, no RLS.
 */
export const platformSettings = pgTable("platform_settings", {
  id: text("id").primaryKey().default("default"), // Enforces single row
  requireStaffMfa: boolean("require_staff_mfa").notNull().default(true),
  /** Content panel beside the admin sign-in form (validated in domain/platform/login-panel.ts). NULL = built-in default. */
  loginPanel: jsonb("login_panel"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Platform Branding (single row, id = 'default'): validated brand tokens (logos, favicon, colours, buttons).
 * Created empty by migration 0099; absence means built-in defaults. Platform-level: no tenant column, no RLS.
 */
export const platformBranding = pgTable("platform_branding", {
  id: text("id").primaryKey().default("default"),
  tokens: jsonb("tokens").notNull().default(sql`'{}'::jsonb`),
  version: integer("version").notNull().default(0),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Settings of the platform's own mobile apps (ADR-064, migration 0145). Platform-level: no tenant column. */
export const platformAppSettings = pgTable("platform_app_settings", {
  id: text("id").primaryKey(),
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  version: integer("version").notNull().default(0),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Append-only brand history (migration 0100). Platform-level: no tenant column. */
export const platformBrandingVersions = pgTable("platform_branding_versions", {
  version: integer("version").primaryKey(),
  tokens: jsonb("tokens").notNull(),
  action: text("action").notNull().default("update"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * Backup monitoring policy (single row, id = 'default'). Alert thresholds and drill cadence only: it never changes how
 * backups are taken (that lives in Coolify and Postgres, docs/BACKUP-DR-PLAN.md G10). Platform-level, no RLS.
 */
export const platformBackupSettings = pgTable("platform_backup_settings", {
  id: text("id").primaryKey().default("default"),
  /** Newest daily dump older than this raises an alert. Daily schedule plus margin. */
  dumpMaxAgeHours: integer("dump_max_age_hours").notNull().default(26),
  /** Newest archived WAL older than this raises an alert, only once walArchivingExpected is on. */
  walMaxLagMinutes: integer("wal_max_lag_minutes").notNull().default(10),
  /** A passing restore drill must be newer than this. */
  drillEveryDays: integer("drill_every_days").notNull().default(35),
  /** Turn on once pgBackRest WAL archiving is live, so a quiet archiver becomes an alert. */
  walArchivingExpected: boolean("wal_archiving_expected").notNull().default(false),
  /** Where alerts are sent (the admin address). */
  alertEmails: text("alert_emails").array().notNull().default(sql`'{}'::text[]`),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** One row per check run by the worker (dump freshness, WAL archiver, drill age). Pruned after 14 days. Platform-level. */
export const platformBackupChecks = pgTable(
  "platform_backup_checks",
  {
    id: uuid("id").primaryKey().default(sql`uuidv7()`),
    kind: text("kind").notNull(),
    ok: boolean("ok").notNull(),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index("platform_backup_checks_kind_checked_idx").on(t.kind, t.checkedAt)],
);

/** Restore drill log: the proof that a backup can be restored. Platform-level. */
export const platformRestoreDrills = pgTable(
  "platform_restore_drills",
  {
    id: uuid("id").primaryKey().default(sql`uuidv7()`),
    /** dump | pitr | tenant | rebuild */
    kind: text("kind").notNull(),
    result: text("result").notNull(),
    drilledAt: timestamp("drilled_at", { withTimezone: true }).notNull(),
    rtoSeconds: integer("rto_seconds"),
    rpoSeconds: integer("rpo_seconds"),
    notes: text("notes"),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index("platform_restore_drills_drilled_idx").on(t.drilledAt)],
);
