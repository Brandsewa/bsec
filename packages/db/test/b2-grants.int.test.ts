import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { bootstrapRoles } from "../src/scripts/bootstrap-roles.ts";
import { runMigrations } from "../src/scripts/migrate.ts";
import "../src/schema/index.ts";
import { APP_SAAS_WRITABLE_TABLES } from "../src/sql/saas-grants.ts";

const PW = { owner: "o_test", rw: "rw_test", platform: "p_test", saas: "s_test" };
let container: StartedPostgreSqlContainer | undefined;
let superUrl: string;

function as(role: "app_owner" | "app_rw" | "app_platform" | "app_saas", password: string): string {
  const u = new URL(superUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

async function q<T extends pg.QueryResultRow>(url: string, text: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await c.query<T>(text, params);
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL_SUPERUSER) {
    superUrl = process.env.TEST_DATABASE_URL_SUPERUSER;
  } else {
    container = await new PostgreSqlContainer("postgres:18").withReuse().start();
    superUrl = container.getConnectionUri();
  }
  await bootstrapRoles(superUrl, PW);
  await runMigrations(as("app_owner", PW.owner));
}, 180_000);

afterAll(async () => {
  await container?.stop();
});

describe("B2: app_rw privileges on platform vs tenant tables", () => {
  it("rejects forbidden writes on platform-owned tables by app_rw", async () => {
    const rw = as("app_rw", PW.rw);

    // 1. Updating a plan price must be rejected
    await expect(
      q(rw, "UPDATE plans SET price_monthly_paise = 1 WHERE code = 'starter'")
    ).rejects.toThrow(/permission denied/i);

    // 2. Deleting a reserved slug must be rejected
    await expect(
      q(rw, "DELETE FROM reserved_slugs WHERE slug = 'admin'")
    ).rejects.toThrow(/permission denied/i);

    // 3. Changing a tenant size tier must be rejected
    await expect(
      q(rw, "UPDATE tenant_size_tiers SET tier = 'L'")
    ).rejects.toThrow(/permission denied/i);

    // 4. Updating or deleting an audit row in platform_audit_logs must be rejected
    await expect(
      q(rw, "UPDATE platform_audit_logs SET action = 'tampered'")
    ).rejects.toThrow(/permission denied/i);
    await expect(
      q(rw, "DELETE FROM platform_audit_logs")
    ).rejects.toThrow(/permission denied/i);

    // 5. Updating or inserting on quota config tables must be rejected
    await expect(
      q(rw, "UPDATE quota_definitions SET tier_xs = 9999 WHERE key = 'products'")
    ).rejects.toThrow(/permission denied/i);
    await expect(
      q(rw, "INSERT INTO tenant_quota_overrides (tenant_id, quota_key, value) VALUES ('0199a000-0000-7000-8000-000000000001', 'products', 9999)")
    ).rejects.toThrow(/permission denied/i);

    // 6. Writes on subscriptions, platform_invoices, quota_events, tenant_owner_invites, signup_leads, slug_reservations must be rejected
    await expect(
      q(rw, "INSERT INTO subscriptions (tenant_id) VALUES ('0199a000-0000-7000-8000-000000000001')")
    ).rejects.toThrow(/permission denied/i);

    await expect(
      q(rw, "INSERT INTO platform_invoices (tenant_id, number, amount_paise, tax_paise) VALUES ('0199a000-0000-7000-8000-000000000001', 'INV-1', 100, 18)")
    ).rejects.toThrow(/permission denied/i);

    await expect(
      q(rw, "INSERT INTO quota_events (tenant_id, quota_key, level, value, limit_value) VALUES ('0199a000-0000-7000-8000-000000000001', 'products', 'pct_80', 80, 100)")
    ).rejects.toThrow(/permission denied/i);

    await expect(
      q(rw, "INSERT INTO tenant_owner_invites (tenant_id, email, token_hash, expires_at) VALUES ('0199a000-0000-7000-8000-000000000001', 'hacker@evil.com', 'h1', now() + interval '1 day')")
    ).rejects.toThrow(/permission denied/i);

    await expect(
      q(rw, "INSERT INTO signup_leads (email) VALUES ('lead@test.com')")
    ).rejects.toThrow(/permission denied/i);

    await expect(
      q(rw, "INSERT INTO slug_reservations (slug, expires_at) VALUES ('badslug', now() + interval '1 hour')")
    ).rejects.toThrow(/permission denied/i);

    // 7. Writes on platform_storage_connections must be rejected for app_rw
    await expect(
      q(rw, "INSERT INTO platform_storage_connections (name, driver, purpose) VALUES ('test', 'local', 'public_media')")
    ).rejects.toThrow(/permission denied/i);

    // 8. Writes on quota_tiers and quota_tier_limits must be rejected for app_rw
    await expect(
      q(rw, "INSERT INTO quota_tiers (code, name) VALUES ('TEST', 'Test Tier')")
    ).rejects.toThrow(/permission denied/i);
    await expect(
      q(rw, "UPDATE quota_tiers SET name = 'Hacked' WHERE code = 'XS'")
    ).rejects.toThrow(/permission denied/i);
    await expect(
      q(rw, "INSERT INTO quota_tier_limits (tier_code, quota_key, value) VALUES ('XS', 'products', 99999)")
    ).rejects.toThrow(/permission denied/i);

    // 9. Writes on platform_payment_providers must be rejected for app_rw
    await expect(
      q(rw, "UPDATE platform_payment_providers SET enabled = true WHERE provider = 'stripe'")
    ).rejects.toThrow(/permission denied/i);

    // 10. The platform Google client and auth switches are read-only for the tenant runtime
    await expect(q(rw, "UPDATE platform_auth_providers SET enabled = true WHERE provider = 'google'")).rejects.toThrow(/permission denied/i);
    await expect(q(rw, "UPDATE platform_google_client SET client_id = 'x'")).rejects.toThrow(/permission denied/i);
    await expect(q(rw, "INSERT INTO platform_google_client (id) VALUES ('default')")).rejects.toThrow(/permission denied/i);
  });

  it("permits legitimate reads on platform tables and append-only on platform_audit_logs", async () => {
    const rw = as("app_rw", PW.rw);

    // Reading plans is allowed
    const plansRes = await q(rw, "SELECT count(*) FROM plans");
    expect(Number(plansRes.rows[0]?.count)).toBeGreaterThan(0);

    // Reading reserved_slugs is allowed
    const slugRes = await q(rw, "SELECT count(*) FROM reserved_slugs");
    expect(Number(slugRes.rows[0]?.count)).toBeGreaterThan(0);

    // Reading platform_storage_connections is allowed for app_rw
    const storageRes = await q(rw, "SELECT count(*) FROM platform_storage_connections");
    expect(Number(storageRes.rows[0]?.count)).toBeGreaterThanOrEqual(0);

    // Reading quota_tiers and quota_tier_limits is allowed for app_rw
    const tiersRes = await q(rw, "SELECT count(*) FROM quota_tiers");
    expect(Number(tiersRes.rows[0]?.count)).toBeGreaterThanOrEqual(4);
    const limitsRes = await q(rw, "SELECT count(*) FROM quota_tier_limits");
    expect(Number(limitsRes.rows[0]?.count)).toBeGreaterThanOrEqual(16);

    // Reading media_usages tenant table is allowed for app_rw
    const mediaUsagesRes = await q(rw, "SELECT count(*) FROM media_usages");
    expect(Number(mediaUsagesRes.rows[0]?.count)).toBeGreaterThanOrEqual(0);

    // Quota definitions include media per-kind keys
    const quotaKeysRes = await q<{ key: string }>(
      rw,
      "SELECT key FROM quota_definitions WHERE key IN ('media_image_mb', 'media_video_mb', 'media_document_mb')",
    );
    expect(quotaKeysRes.rows.map((r) => r.key).sort()).toEqual([
      "media_document_mb",
      "media_image_mb",
      "media_video_mb",
    ]);

    // platform_payment_providers is allowed for app_rw; Stripe ships disabled
    const payRes = await q<{ provider: string; enabled: boolean }>(rw, "SELECT provider, enabled FROM platform_payment_providers ORDER BY sort");
    expect(payRes.rows.map((r) => r.provider)).toEqual(["razorpay", "stripe", "cashfree", "paypal"]);
    expect(payRes.rows.find((r) => r.provider === "stripe")?.enabled).toBe(false);

    // platform_audit_logs allows INSERT (append-only)
    await q(
      rw,
      "INSERT INTO platform_audit_logs (action, target_type, target_id) VALUES ('test_action', 'tenant', '0199a000-0000-7000-8000-000000000001')"
    );
  });
});

// Every table the tenant runtime role (app_rw) can write must be either tenant-scoped (RLS enabled)
// or consciously listed here. New tables get full DML for app_rw by default (ALTER DEFAULT PRIVILEGES),
// so a new platform-owned table fails this test until it is revoked in a migration or added here on purpose.
const NON_RLS_TABLES_WRITABLE_BY_APP_RW: string[] = [
  "_platform_meta",
  "accounts",
  // What's new read state (ADR-076, migration 0171): one row per user; entries themselves are SELECT-only for app_rw.
  "changelog_reads",
  "agent_tokens", // AI access (ADR-050, migration 0119): SELECT, INSERT, DELETE and UPDATE(rotated_at, revoked_at) only; a token is resolved before the store is known
  "domains",
  "oauth_authorization_requests", // AI access (ADR-050): single-use authorization requests; SELECT, INSERT, DELETE and UPDATE of the approval columns only
  "oauth_clients", // AI access (ADR-050): registered AI apps (dynamic registration); SELECT, INSERT, DELETE and UPDATE(name, redirect_uris, last_used_at) only
  "platform_audit_logs", // INSERT + SELECT only (append-only), asserted in the test above
  "platform_backup_checks", // backup monitoring (migration 0121): the worker inserts check results and prunes after 14 days; the policy and drill tables are SELECT-only for app_rw
  "platform_email_log", // INSERT (mail diagnostics) + DELETE and SELECT(id, created_at) for the 90-day prune
  "platform_notifications", // INSERT + DELETE and SELECT(id, created_at) (the worker adds Super Admin inbox cards and prunes old ones); staff read them through app_platform
  "platform_message_log", // INSERT (SMS/WhatsApp diagnostics, masked recipients) + DELETE and SELECT(id, created_at) for the 90-day prune
  "rate_limit_counters",
  "security_events", // INSERT + SELECT only (append-only, migration 0116)
  "sessions",
  "staff_two_factors", // store-staff authenticator (migration 0118); the platform's two_factors stays invisible to app_rw
  "tenant_active_jobs",
  "user_notification_mutes",
  "push_subscriptions",
  "users",
  "verifications",
  "webhook_inbox",
];

describe("B2: app_rw write surface stays intentional", () => {
  it("only tenant-scoped (RLS) tables and the listed runtime tables are writable by app_rw", async () => {
    const { rows } = await q<{ table_name: string }>(
      as("app_owner", PW.owner),
      `select c.relname as table_name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
          and (has_table_privilege('app_rw', c.oid, 'INSERT')
            or has_table_privilege('app_rw', c.oid, 'UPDATE')
            or has_table_privilege('app_rw', c.oid, 'DELETE'))
        order by 1`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([...NON_RLS_TABLES_WRITABLE_BY_APP_RW].sort());
  });
});

describe("B2: app_saas write surface stays intentional", () => {
  it("app_saas can write exactly the tables app_rw can, plus the listed self-service platform tables", async () => {
    const { rows } = await q<{ table_name: string }>(
      as("app_owner", PW.owner),
      `select c.relname as table_name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and (has_table_privilege('app_saas', c.oid, 'INSERT')
            or has_table_privilege('app_saas', c.oid, 'UPDATE')
            or has_table_privilege('app_saas', c.oid, 'DELETE'))
          and not (has_table_privilege('app_rw', c.oid, 'INSERT')
            or has_table_privilege('app_rw', c.oid, 'UPDATE')
            or has_table_privilege('app_rw', c.oid, 'DELETE'))
        order by 1`,
    );
    // platform_daily_metrics (0167) and tenant_closures (0170) are granted on their own: INSERT and UPDATE, no DELETE.
    expect(rows.map((r) => r.table_name)).toEqual([...APP_SAAS_WRITABLE_TABLES, "platform_daily_metrics", "tenant_closures"].sort());
  });
});

describe("B2: platform-only tables are invisible to the tenant runtime", () => {
  it("app_rw and app_saas have no privileges (not even SELECT) on TOTP seeds, staff, deletions, notes, invitations, export files", async () => {
    const tables = ["two_factors", "platform_staff", "platform_staff_invitations", "tenant_deletions", "tenant_notes", "export_files"];
    for (const role of ["app_rw", "app_saas"]) {
      for (const t of tables) {
        const { rows } = await q<{ ok: boolean }>(
          as("app_owner", PW.owner),
          `select (has_table_privilege('${role}', '${t}', 'SELECT') or has_table_privilege('${role}', '${t}', 'INSERT') or has_table_privilege('${role}', '${t}', 'UPDATE') or has_table_privilege('${role}', '${t}', 'DELETE')) as ok`,
        );
        expect(rows[0]!.ok, `${role} must have no access to ${t}`).toBe(false);
      }
    }
    // reading or writing them fails outright
    await expect(q(as("app_rw", PW.rw), "select secret from two_factors")).rejects.toThrow(/permission denied/i);
    await expect(q(as("app_saas", PW.saas), "select * from platform_staff")).rejects.toThrow(/permission denied/i);
  });

  it("app_rw sees support_sessions only through column grants: no raw reads of the operator's private columns, no inserts, no deletes", async () => {
    const rw = as("app_rw", PW.rw);
    await expect(q(rw, "select impersonated_user_id from support_sessions")).rejects.toThrow(/permission denied/i);
    await expect(q(rw, "delete from support_sessions")).rejects.toThrow(/permission denied/i);
    await expect(q(rw, "insert into support_sessions (tenant_id, platform_user_id, reason, ticket_ref, expires_at) values (gen_random_uuid(), gen_random_uuid(), 'x', 'x', now())")).rejects.toThrow(/permission denied/i);
    await expect(q(rw, "update support_sessions set scope = 'write'")).rejects.toThrow(/permission denied/i);
    await expect(q(rw, "select id, tenant_id, scope, token_hash, actions_count from support_sessions limit 1")).resolves.toBeDefined();
  });
});
