/**
 * Global search of one store's own records (docs/ADMIN-SEARCH-MERCHANT-PLAN.md section 5). Read only: no audit row and no
 * cache. Only the types the member may read are queried, every query filters the tenant besides row-level security, and
 * the search text is never logged.
 */
import { sql, type SQL } from "drizzle-orm";
import { withTenant } from "@bs/db";
import { THEME_PAGE_TYPES } from "@bs/blocks";
import type { AdminSearchResult, AdminSearchType } from "@bs/contracts";
import { hasPermission, type StorePermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { checkRateLimit, RateLimitExceededError } from "../system/rate-limit.ts";
import { escapeLikePattern } from "../media-services.ts";

const SEARCH_LIMIT = 240;
const SEARCH_WINDOW_SECONDS = 60;

interface Terms {
  tenantId: string;
  raw: string;
  contains: string;
  prefix: string;
  /** For numbers written as "#1001": the same text without the "#". */
  bare: string;
  bareContains: string;
  barePrefix: string;
  /** Digits of a query that looks like a phone number (4 or more), else null. */
  digits: string | null;
}

function terms(tenantId: string, q: string): Terms {
  const bare = q.replace(/^#/, "") || q;
  const digits = /^[+\d\s()-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  return {
    tenantId,
    raw: q,
    contains: `%${escapeLikePattern(q)}%`,
    prefix: `${escapeLikePattern(q)}%`,
    bare,
    bareContains: `%${escapeLikePattern(bare)}%`,
    barePrefix: `${escapeLikePattern(bare)}%`,
    digits: digits.length >= 4 ? digits : null,
  };
}

interface Match {
  exact: SQL;
  prefix: SQL;
  contains: SQL;
}

const text = (column: SQL, t: Terms): Match => ({
  exact: sql`lower((${column})::text) = lower(${t.raw})`,
  prefix: sql`(${column})::text ILIKE ${t.prefix}`,
  contains: sql`(${column})::text ILIKE ${t.contains}`,
});

const number = (column: SQL, t: Terms): Match => ({
  exact: sql`lower(ltrim((${column})::text, '#')) = lower(${t.bare})`,
  prefix: sql`ltrim((${column})::text, '#') ILIKE ${t.barePrefix}`,
  contains: sql`(${column})::text ILIKE ${t.bareContains}`,
});

/** Spacing and punctuation differ between how a phone was typed and how it is searched. */
const phone = (column: SQL, t: Terms): Match[] => {
  if (!t.digits) return [text(column, t)];
  const stored = sql`regexp_replace(coalesce((${column})::text, ''), '[^0-9]', '', 'g')`;
  return [{ exact: sql`${stored} = ${t.digits}`, prefix: sql`${stored} LIKE ${`${t.digits}%`}`, contains: sql`${stored} LIKE ${`%${t.digits}%`}` }];
};

/** A value held in a child table: it counts as a match, and as exact when the whole value is typed. */
const child = (from: SQL, column: SQL, t: Terms): Match => ({
  exact: sql`EXISTS (SELECT 1 FROM ${from} AND lower((${column})::text) = lower(${t.raw}))`,
  prefix: sql`FALSE`,
  contains: sql`EXISTS (SELECT 1 FROM ${from} AND (${column})::text ILIKE ${t.contains})`,
});

interface Spec {
  permission: StorePermission;
  /** The searched table is aliased `t`. */
  from: SQL;
  id?: SQL;
  title: SQL;
  subtitle?: SQL;
  status?: SQL;
  amount?: SQL;
  currency?: SQL;
  where?: SQL;
  recency: SQL;
  matches: (t: Terms) => Match[];
}

const themePageTypes = sql.join(
  [...THEME_PAGE_TYPES].map((type) => sql`${type}`),
  sql`, `,
);

const SPECS: Record<AdminSearchType, Spec> = {
  order: {
    permission: "orders.read",
    from: sql`orders t`,
    title: sql`t.number`,
    subtitle: sql`concat_ws(' · ', nullif(t.shipping_address->>'fullName', ''), t.email::text)`,
    status: sql`CASE WHEN t.archived_at IS NOT NULL THEN 'archived' ELSE t.status END`,
    amount: sql`t.grand_total`,
    currency: sql`t.currency`,
    // A PEND- number is a hold for an unpaid online order, not an order yet.
    where: sql`t.number NOT LIKE 'PEND-%'`,
    recency: sql`t.created_at`,
    matches: (q) => [
      number(sql`t.number`, q),
      text(sql`t.email`, q),
      ...phone(sql`t.phone`, q),
      text(sql`t.shipping_address->>'fullName'`, q),
      child(sql`invoices i WHERE i.tenant_id = t.tenant_id AND i.order_id = t.id`, sql`i.number`, q),
      child(sql`fulfillments f WHERE f.tenant_id = t.tenant_id AND f.order_id = t.id`, sql`f.awb`, q),
    ],
  },
  customer: {
    permission: "customers.read",
    from: sql`customers t`,
    title: sql`coalesce(nullif(t.name, ''), t.email::text, t.phone)`,
    subtitle: sql`concat_ws(' · ', t.email::text, t.phone)`,
    status: sql`CASE WHEN t.status <> 'active' THEN t.status END`,
    where: sql`t.deleted_at IS NULL`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.name`, q), text(sql`t.email`, q), ...phone(sql`t.phone`, q)],
  },
  product: {
    permission: "products.read",
    from: sql`products t`,
    title: sql`t.title`,
    subtitle: sql`(SELECT v.sku FROM variants v WHERE v.tenant_id = t.tenant_id AND v.product_id = t.id AND v.sku IS NOT NULL ORDER BY v.position LIMIT 1)`,
    status: sql`t.status`,
    where: sql`t.deleted_at IS NULL`,
    recency: sql`t.created_at`,
    matches: (q) => [
      text(sql`t.title`, q),
      child(sql`variants v WHERE v.tenant_id = t.tenant_id AND v.product_id = t.id`, sql`v.sku`, q),
      child(sql`variants v WHERE v.tenant_id = t.tenant_id AND v.product_id = t.id`, sql`v.barcode`, q),
    ],
  },
  return: {
    permission: "orders.read",
    from: sql`returns t JOIN orders o ON o.tenant_id = t.tenant_id AND o.id = t.order_id`,
    title: sql`t.number`,
    subtitle: sql`concat_ws(' · ', o.number, o.email::text)`,
    status: sql`t.status`,
    recency: sql`t.created_at`,
    matches: (q) => [number(sql`t.number`, q), number(sql`o.number`, q)],
  },
  quote: {
    permission: "orders.read",
    from: sql`quote_requests t`,
    // The quotes screen opens from its own list, searched by number.
    id: sql`t.number`,
    title: sql`t.number`,
    subtitle: sql`concat_ws(' · ', t.name, t.company, t.product_title)`,
    status: sql`t.status`,
    recency: sql`t.created_at`,
    matches: (q) => [number(sql`t.number`, q), text(sql`t.name`, q), text(sql`t.email`, q), ...phone(sql`t.phone`, q), text(sql`t.company`, q)],
  },
  abandoned_checkout: {
    permission: "orders.read",
    from: sql`carts t`,
    id: sql`coalesce(t.email::text, t.phone)`,
    title: sql`coalesce(t.email::text, t.phone)`,
    subtitle: sql`t.shipping_address->>'fullName'`,
    status: sql`CASE WHEN t.recovered_at IS NOT NULL THEN 'recovered' ELSE 'open' END`,
    // Same scope as the abandoned checkouts list: abandoned or recovered, with a contact.
    where: sql`(t.status = 'abandoned' OR t.recovered_at IS NOT NULL) AND (t.email IS NOT NULL OR t.phone IS NOT NULL)`,
    recency: sql`t.last_activity_at`,
    matches: (q) => [text(sql`t.email`, q), ...phone(sql`t.phone`, q)],
  },
  discount: {
    permission: "discounts.write",
    from: sql`discounts t`,
    title: sql`t.title`,
    subtitle: sql`t.code`,
    status: sql`t.status`,
    recency: sql`t.created_at`,
    matches: (q) => [
      text(sql`t.title`, q),
      text(sql`t.code`, q),
      // Generated one-time codes: the whole code only.
      {
        exact: sql`EXISTS (SELECT 1 FROM discount_codes dc WHERE dc.tenant_id = t.tenant_id AND dc.discount_id = t.id AND upper(dc.code) = upper(${q.raw}))`,
        prefix: sql`FALSE`,
        contains: sql`FALSE`,
      },
    ],
  },
  collection: {
    permission: "products.read",
    from: sql`collections t`,
    title: sql`t.title`,
    subtitle: sql`t.slug`,
    status: sql`CASE WHEN NOT t.published THEN 'hidden' END`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.title`, q), text(sql`t.slug`, q)],
  },
  category: {
    permission: "products.read",
    from: sql`categories t`,
    title: sql`t.name`,
    subtitle: sql`t.slug`,
    status: sql`CASE WHEN NOT t.is_active THEN 'hidden' END`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.name`, q), text(sql`t.slug`, q)],
  },
  brand: {
    permission: "products.read",
    from: sql`brands t`,
    id: sql`t.name`,
    title: sql`t.name`,
    subtitle: sql`t.slug`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.name`, q)],
  },
  location: {
    permission: "products.read",
    from: sql`locations t`,
    title: sql`t.name`,
    subtitle: sql`t.pincode`,
    status: sql`CASE WHEN NOT t.is_active THEN 'inactive' END`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.name`, q), text(sql`t.pincode`, q)],
  },
  review: {
    permission: "products.read",
    from: sql`reviews t`,
    id: sql`coalesce(nullif(t.title, ''), t.reviewer_name)`,
    title: sql`coalesce(nullif(t.title, ''), t.reviewer_name)`,
    subtitle: sql`t.reviewer_name || ' · ' || t.rating || '★'`,
    status: sql`t.status`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.reviewer_name`, q), text(sql`t.title`, q)],
  },
  segment: {
    permission: "customers.read",
    from: sql`customer_segments t`,
    title: sql`t.name`,
    subtitle: sql`t.description`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.name`, q)],
  },
  lead: {
    permission: "customers.read",
    from: sql`newsletter_subscribers t`,
    id: sql`t.email::text`,
    title: sql`t.email::text`,
    subtitle: sql`t.source`,
    status: sql`t.status`,
    recency: sql`t.consent_at`,
    matches: (q) => [text(sql`t.email`, q)],
  },
  form_submission: {
    permission: "customers.read",
    from: sql`form_submissions t`,
    id: sql`coalesce(t.email::text, t.name, t.phone)`,
    title: sql`coalesce(nullif(t.name, ''), t.email::text, t.phone)`,
    subtitle: sql`concat_ws(' · ', t.form_name, t.email::text)`,
    status: sql`t.status`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.name`, q), text(sql`t.email`, q), ...phone(sql`t.phone`, q)],
  },
  page: {
    permission: "content.write",
    from: sql`pages t`,
    title: sql`t.title`,
    subtitle: sql`'/' || t.slug`,
    status: sql`t.status`,
    // Theme system pages are edited in the theme editor, not listed as pages.
    where: sql`coalesce(t.type, '') NOT IN (${themePageTypes}) AND t.slug NOT LIKE 'template-%'`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.title`, q), text(sql`t.slug`, q)],
  },
  post: {
    permission: "content.write",
    from: sql`blog_posts t`,
    title: sql`t.title`,
    subtitle: sql`t.slug`,
    status: sql`t.status`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.title`, q), text(sql`t.slug`, q)],
  },
  menu: {
    permission: "content.write",
    from: sql`menus t`,
    id: sql`t.handle`,
    title: sql`t.title`,
    subtitle: sql`t.handle`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.title`, q), text(sql`t.handle`, q)],
  },
  media: {
    permission: "content.write",
    from: sql`media t`,
    title: sql`coalesce(nullif(t.title, ''), t.filename, t.alt, 'Untitled file')`,
    subtitle: sql`t.mime`,
    // Return photos and expense receipts are not part of the library.
    where: sql`t.status <> 'trashed' AND (t.folder IS NULL OR t.folder NOT IN ('returns', 'expense-receipts'))`,
    recency: sql`t.created_at`,
    matches: (q) => [
      text(sql`t.filename`, q),
      { exact: sql`FALSE`, prefix: sql`FALSE`, contains: sql`t.search @@ websearch_to_tsquery('simple', ${q.raw})` },
    ],
  },
  redirect: {
    permission: "content.write",
    from: sql`tenant_redirects t`,
    id: sql`t.from_path`,
    title: sql`t.from_path`,
    subtitle: sql`'→ ' || t.to_path`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.from_path`, q), text(sql`t.to_path`, q)],
  },
  expense: {
    permission: "finance.read",
    from: sql`expenses t`,
    id: sql`coalesce(nullif(t.description, ''), t.payee)`,
    title: sql`coalesce(nullif(t.description, ''), t.payee, t.category)`,
    subtitle: sql`concat_ws(' · ', t.payee, t.date::text)`,
    amount: sql`t.amount`,
    currency: sql`t.currency`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`t.description`, q), text(sql`t.payee`, q)],
  },
  member: {
    permission: "staff.manage",
    // users is a global table: reach it only through this store's memberships.
    from: sql`memberships t JOIN users u ON u.id = t.user_id JOIN roles r ON r.tenant_id = t.tenant_id AND r.id = t.role_id`,
    title: sql`u.name`,
    subtitle: sql`u.email::text || ' · ' || r.name`,
    status: sql`CASE WHEN t.status <> 'active' THEN t.status END`,
    recency: sql`t.created_at`,
    matches: (q) => [text(sql`u.name`, q), text(sql`u.email`, q)],
  },
};

function query(spec: Spec, t: Terms, limit: number): SQL {
  const matches = spec.matches(t);
  const any = (pick: (m: Match) => SQL) => sql`(${sql.join(matches.map(pick), sql` OR `)})`;
  return sql`
    SELECT (${spec.id ?? sql`t.id`})::text AS id,
           (${spec.title})::text AS title,
           (${spec.subtitle ?? sql`NULL`})::text AS subtitle,
           (${spec.status ?? sql`NULL`})::text AS status,
           ${spec.amount ?? sql`NULL`} AS amount,
           ${spec.currency ?? sql`NULL`} AS currency,
           CASE WHEN ${any((m) => m.exact)} THEN 0 WHEN ${any((m) => m.prefix)} THEN 1 ELSE 2 END AS rank
    FROM ${spec.from}
    WHERE t.tenant_id = ${t.tenantId}
      AND (${spec.where ?? sql`TRUE`})
      AND ${any((m) => m.contains)}
    ORDER BY rank, ${spec.recency} DESC NULLS LAST, 1 DESC
    LIMIT ${limit + 1}`;
}

interface Row extends Record<string, unknown> {
  id: string | null;
  title: string | null;
  subtitle: string | null;
  status: string | null;
  amount: string | number | null;
  currency: string | null;
  rank: number;
}

export async function searchAdminRecords(
  rt: Runtime,
  ctx: TenantContext,
  input: { q: string; types: readonly AdminSearchType[]; limit: number },
): Promise<AdminSearchResult> {
  const actor = ctx.actor;
  if (actor.type !== "staff" && actor.type !== "platform_support" && actor.type !== "agent") {
    throw new Error("Forbidden: search is for store staff");
  }
  const types = [...new Set(input.types)].filter((type) => hasPermission(ctx.permissions, SPECS[type].permission));
  if (types.length === 0) throw new Error("Forbidden: missing required permission to search these records");

  const q = input.q.trim();
  if (q.length < 2) return { groups: [] };
  const limit = Math.max(1, Math.min(10, input.limit));

  const rate = await checkRateLimit(rt._db.db, { key: `search:admin:${ctx.tenantId}:${actor.userId}`, limit: SEARCH_LIMIT, windowSeconds: SEARCH_WINDOW_SECONDS });
  if (!rate.allowed) throw new RateLimitExceededError("Too many searches. Try again shortly.", rate.retryAfter, rate.limit, "search");

  const t = terms(ctx.tenantId, q);
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx.execute(sql`SET LOCAL statement_timeout = '2s'`);
    const groups: AdminSearchResult["groups"] = [];
    for (const type of types) {
      const result = await tx.execute<Row>(query(SPECS[type], t, limit));
      const rows = result.rows.filter((r) => r.id);
      if (rows.length === 0) continue;
      groups.push({
        type,
        hasMore: rows.length > limit,
        items: rows.slice(0, limit).map((r) => ({
          id: String(r.id),
          title: r.title ?? String(r.id),
          subtitle: r.subtitle || null,
          status: r.status || null,
          money: r.amount === null || !r.currency ? null : { amount: Number(r.amount), currency: r.currency },
          exact: Number(r.rank) === 0,
        })),
      });
    }
    return { groups };
  });
}
