/**
 * Super Admin global search (docs/ADMIN-SEARCH-SUPERADMIN-PLAN.md section 5): stores and platform records only.
 * The platform role bypasses row-level security, so the boundary is which queries exist here: nothing reads a store's
 * shoppers, orders, catalog or content. Read only, so no audit row; the search text is never logged.
 */
import { sql, type SQL } from "drizzle-orm";
import type { PlatformSearchResult, PlatformSearchType } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { roleAtLeast, type PlatformRole } from "../platform-services.ts";
import { checkRateLimit, RateLimitExceededError } from "../system/rate-limit.ts";
import { escapeLikePattern } from "../media-services.ts";

const SEARCH_LIMIT = 240;
const SEARCH_WINDOW_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Spec {
  minRole: PlatformRole;
  from: SQL;
  id: SQL;
  tenantId?: SQL;
  title: SQL;
  subtitle?: SQL;
  status?: SQL;
  amount?: SQL;
  currency?: SQL;
  hostname?: SQL;
  where?: SQL;
  recency: SQL;
  /** Columns matched as text. */
  columns: SQL[];
  /** Extra conditions that count as an exact match (ids, child rows). */
  also?: (q: string, contains: string) => { exact?: SQL; contains: SQL }[];
}

const SPECS: Record<PlatformSearchType, Spec> = {
  tenant: {
    minRole: "platform_support",
    from: sql`tenants t LEFT JOIN users u ON u.id = t.owner_user_id`,
    id: sql`t.id`,
    tenantId: sql`t.id`,
    title: sql`t.name`,
    subtitle: sql`concat_ws(' · ', t.slug, (SELECT p.name FROM plans p WHERE p.code = t.plan_id OR p.id::text = t.plan_id LIMIT 1))`,
    status: sql`CASE WHEN t.archived_at IS NOT NULL THEN 'archived' ELSE t.status END`,
    hostname: sql`(SELECT d.hostname::text FROM domains d WHERE d.tenant_id = t.id ORDER BY d.is_primary DESC, d.created_at LIMIT 1)`,
    // The platform's own marketing site is a tenant too; only stores are listed.
    where: sql`t.kind = 'store'`,
    recency: sql`t.created_at`,
    columns: [sql`t.name`, sql`t.slug`, sql`t.store_number`, sql`u.name`, sql`u.email`, sql`u.phone`],
    also: (q, contains) => [
      ...(UUID.test(q) ? [{ exact: sql`t.id = ${q}::uuid`, contains: sql`t.id = ${q}::uuid` }] : []),
      {
        exact: sql`EXISTS (SELECT 1 FROM domains d WHERE d.tenant_id = t.id AND lower(d.hostname::text) = lower(${q}))`,
        contains: sql`EXISTS (SELECT 1 FROM domains d WHERE d.tenant_id = t.id AND d.hostname::text ILIKE ${contains})`,
      },
    ],
  },
  domain: {
    minRole: "platform_support",
    from: sql`domains d JOIN tenants t ON t.id = d.tenant_id`,
    id: sql`d.id`,
    tenantId: sql`t.id`,
    title: sql`d.hostname`,
    subtitle: sql`t.name`,
    status: sql`d.status`,
    where: sql`t.kind = 'store'`,
    recency: sql`d.created_at`,
    columns: [sql`d.hostname`],
  },
  invoice: {
    minRole: "platform_support",
    from: sql`platform_invoices i JOIN tenants t ON t.id = i.tenant_id`,
    id: sql`i.id`,
    tenantId: sql`t.id`,
    title: sql`i.number`,
    subtitle: sql`t.name`,
    status: sql`i.status`,
    amount: sql`i.amount_paise`,
    currency: sql`i.currency`,
    recency: sql`i.issued_at`,
    columns: [sql`i.number`, sql`t.name`],
  },
  support_session: {
    minRole: "platform_support",
    from: sql`support_sessions s JOIN tenants t ON t.id = s.tenant_id`,
    id: sql`s.id`,
    tenantId: sql`t.id`,
    title: sql`s.ticket_ref`,
    subtitle: sql`t.name`,
    status: sql`CASE WHEN s.ended_at IS NOT NULL OR s.expires_at <= now() THEN 'ended' ELSE s.scope END`,
    recency: sql`s.created_at`,
    columns: [sql`s.ticket_ref`, sql`t.name`, sql`t.slug`],
  },
  signup: {
    minRole: "platform_support",
    from: sql`signup_leads l`,
    id: sql`l.id`,
    title: sql`coalesce(nullif(l.business_name, ''), l.name, l.email::text, l.phone)`,
    subtitle: sql`concat_ws(' · ', l.email::text, l.desired_slug::text)`,
    status: sql`l.step`,
    recency: sql`l.created_at`,
    columns: [sql`l.email`, sql`l.name`, sql`l.business_name`, sql`l.desired_slug`, sql`l.phone`],
  },
  theme: {
    minRole: "platform_support",
    from: sql`theme_templates h`,
    id: sql`h.code`,
    title: sql`h.name`,
    subtitle: sql`h.industry`,
    recency: sql`h.code`,
    columns: [sql`h.name`, sql`h.code`],
  },
  promotion: {
    minRole: "platform_support",
    from: sql`promotions p`,
    id: sql`p.id`,
    title: sql`p.code`,
    subtitle: sql`p.name`,
    status: sql`CASE WHEN p.archived_at IS NOT NULL THEN 'archived' WHEN p.is_active THEN 'on' ELSE 'off' END`,
    recency: sql`p.created_at`,
    columns: [sql`p.code`, sql`p.name`],
  },
  staff: {
    minRole: "platform_admin",
    // users is shared with shoppers' and merchants' staff: reach it only through platform_staff.
    from: sql`platform_staff f JOIN users u ON u.id = f.user_id`,
    id: sql`u.id`,
    title: sql`u.name`,
    subtitle: sql`u.email`,
    status: sql`CASE WHEN f.is_active THEN replace(f.role, 'platform_', '') ELSE 'deactivated' END`,
    recency: sql`f.created_at`,
    columns: [sql`u.name`, sql`u.email`],
  },
};

function query(spec: Spec, q: string, limit: number): SQL {
  const escaped = escapeLikePattern(q);
  const contains = `%${escaped}%`;
  const extra = spec.also?.(q, contains) ?? [];
  const or = (parts: SQL[]) => (parts.length ? sql`(${sql.join(parts, sql` OR `)})` : sql`FALSE`);
  const exact = or([...spec.columns.map((c) => sql`lower((${c})::text) = lower(${q})`), ...extra.flatMap((e) => (e.exact ? [e.exact] : []))]);
  const prefix = or(spec.columns.map((c) => sql`(${c})::text ILIKE ${`${escaped}%`}`));
  const any = or([...spec.columns.map((c) => sql`(${c})::text ILIKE ${contains}`), ...extra.map((e) => e.contains)]);
  return sql`
    SELECT (${spec.id})::text AS id,
           (${spec.tenantId ?? sql`NULL`})::text AS tenant_id,
           (${spec.title})::text AS title,
           (${spec.subtitle ?? sql`NULL`})::text AS subtitle,
           (${spec.status ?? sql`NULL`})::text AS status,
           ${spec.amount ?? sql`NULL`} AS amount,
           ${spec.currency ?? sql`NULL`} AS currency,
           ${spec.hostname ?? sql`NULL`} AS hostname,
           CASE WHEN ${exact} THEN 0 WHEN ${prefix} THEN 1 ELSE 2 END AS rank
    FROM ${spec.from}
    WHERE (${spec.where ?? sql`TRUE`}) AND ${any}
    ORDER BY rank, ${spec.recency} DESC NULLS LAST, 1 DESC
    LIMIT ${limit + 1}`;
}

interface Row extends Record<string, unknown> {
  id: string;
  tenant_id: string | null;
  title: string | null;
  subtitle: string | null;
  status: string | null;
  amount: string | number | null;
  currency: string | null;
  hostname: string | null;
  rank: number;
}

export async function searchPlatformRecords(
  rt: Runtime,
  userId: string,
  input: { q: string; types: readonly PlatformSearchType[]; limit: number },
): Promise<PlatformSearchResult> {
  const db = rt._db.db;
  const found = await db.execute<{ role: string }>(sql`SELECT role FROM platform_staff WHERE user_id = ${userId} AND is_active`);
  const role = found.rows[0]?.role;
  if (!role) throw new Error("Forbidden: not platform staff");
  const types = [...new Set(input.types)].filter((type) => roleAtLeast(role, SPECS[type].minRole));
  if (types.length === 0) throw new Error("Forbidden: your role cannot search these records");

  const q = input.q.trim();
  if (q.length < 2) return { groups: [] };
  const limit = Math.max(1, Math.min(10, input.limit));

  const rate = await checkRateLimit(db, { key: `search:platform:${userId}`, limit: SEARCH_LIMIT, windowSeconds: SEARCH_WINDOW_SECONDS });
  if (!rate.allowed) throw new RateLimitExceededError("Too many searches. Try again shortly.", rate.retryAfter, rate.limit, "search");

  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL statement_timeout = '2s'`);
    const groups: PlatformSearchResult["groups"] = [];
    for (const type of types) {
      const { rows } = await tx.execute<Row>(query(SPECS[type], q, limit));
      if (rows.length === 0) continue;
      groups.push({
        type,
        hasMore: rows.length > limit,
        items: rows.slice(0, limit).map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          title: r.title ?? r.id,
          subtitle: r.subtitle || null,
          status: r.status || null,
          money: r.amount === null || !r.currency ? null : { amount: Number(r.amount), currency: r.currency },
          primaryHostname: r.hostname,
          exact: Number(r.rank) === 0,
        })),
      });
    }
    return { groups };
  });
}
