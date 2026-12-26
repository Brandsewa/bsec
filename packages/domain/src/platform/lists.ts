/**
 * Super Admin lists (docs/SUPERADMIN-IMPROVEMENT-PLAN.md section 5): filtering, sorting, paging and totals happen in SQL, so a list
 * never stops silently at a cap. Reads only, as app_platform (bypasses RLS); any platform staff member may read them.
 */
import { sql, type SQL } from "drizzle-orm";
import type {
  AuditListInput, AuditListRow, DomainListInput, DomainListRow, InvoiceListInput, InvoiceListRow, ListPageInput, SignupListInput, SignupListRow,
  StoreListInput, StoreListRow, SubscriptionListInput, SubscriptionListRow, SupportListInput, SupportListRow, WebhookListInput, WebhookListRow,
} from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff } from "../platform-services.ts";
import { escapeLikePattern } from "../media-services.ts";
import { LIVE_STORE, STORE_BILLING_CURRENCY, STORE_BILLING_JOINS, STORE_BILLING_STATE, STORE_MONTHLY_AMOUNT, STORE_PERIOD_AMOUNT } from "./store-billing.ts";

export interface ListResult<Row> {
  rows: Row[];
  total: number;
  /** Rows per tab, for the whole list and not only the current filters. */
  counts: Record<string, number>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const isoOr = (v: unknown): string => iso(v) ?? "";
const num = (v: unknown): number => Number(v ?? 0);

function contains(search: string | undefined, ...columns: SQL[]): SQL | undefined {
  const q = search?.trim();
  if (!q) return undefined;
  const term = `%${escapeLikePattern(q)}%`;
  return sql`(${sql.join(columns.map((c) => sql`(${c})::text ILIKE ${term}`), sql` OR `)})`;
}

const all = (parts: (SQL | undefined)[]): SQL => {
  const kept = parts.filter((p): p is SQL => p !== undefined);
  return kept.length ? sql.join(kept.map((p) => sql`(${p})`), sql` AND `) : sql`true`;
};

/** Dates arrive as ISO instants (the screen turns an IST day into its start and end). */
const between = (column: SQL, from: string | undefined, to: string | undefined): SQL | undefined => {
  const parts = [from ? sql`${column} >= ${from}::timestamptz` : undefined, to ? sql`${column} < ${to}::timestamptz` : undefined];
  return parts.some(Boolean) ? all(parts) : undefined;
};

/** `sort` is looked up in a fixed list, never placed in the query as text. The id makes the order stable across pages. */
function orderBy(input: ListPageInput, columns: Record<string, SQL>, fallback: SQL, id: SQL): SQL {
  const col = input.sort ? columns[input.sort] : undefined;
  if (!col) return sql`ORDER BY ${fallback}, ${id} DESC`;
  return sql`ORDER BY ${col} ${input.dir === "asc" ? sql`ASC` : sql`DESC`} NULLS LAST, ${id} DESC`;
}

const paged = (input: ListPageInput): SQL => sql`LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}`;

async function run<Raw extends Record<string, unknown>, Row>(
  rt: Runtime,
  q: { select: SQL; from: SQL; where: SQL; order: SQL; input: ListPageInput; map: (r: Raw) => Row; tabs?: Record<string, SQL>; base?: SQL },
): Promise<ListResult<Row>> {
  const db = rt._db.db;
  const tabs = Object.entries(q.tabs ?? {});
  const [rows, total, counts] = await Promise.all([
    db.execute<Raw>(sql`SELECT ${q.select} FROM ${q.from} WHERE ${q.where} ${q.order} ${paged(q.input)}`),
    db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM ${q.from} WHERE ${q.where}`),
    tabs.length
      ? db.execute<Record<string, string>>(sql`SELECT ${sql.join(tabs.map(([k, cond]) => sql`count(*) FILTER (WHERE ${cond})::text AS ${sql.identifier(k)}`), sql`, `)} FROM ${q.from} WHERE ${q.base ?? sql`true`}`)
      : Promise.resolve({ rows: [] as Record<string, string>[] }),
  ]);
  return {
    rows: rows.rows.map((r) => q.map(r as Raw)),
    total: num(total.rows[0]?.n),
    counts: Object.fromEntries(Object.entries(counts.rows[0] ?? {}).map(([k, v]) => [k, num(v)])),
  };
}

// ---- Stores ------------------------------------------------------------------------------------------------------------

const PRIMARY_HOST = sql`(SELECT d.hostname::text FROM domains d WHERE d.tenant_id = t.id AND d.status <> 'removed' ORDER BY d.is_primary DESC, d.created_at LIMIT 1)`;
/** A custom domain somebody still has to act on. */
const DOMAIN_ATTENTION = sql`d.type = 'custom' AND d.status NOT IN ('active', 'removed')`;
const DOMAIN_FAILED = sql`EXISTS (SELECT 1 FROM domains d WHERE d.tenant_id = t.id AND d.type = 'custom' AND d.status IN ('failed', 'degraded'))`;
const TRIAL_ENDING = sql`(${STORE_BILLING_STATE} = 'trial' AND s.current_period_end BETWEEN now() AND now() + interval '7 days')`;
const LISTED = sql`t.kind = 'store' AND t.status <> 'deleted'`;
/** Closed by its owner and past the retention period: waiting for a person to delete it (ADR-075). Nothing does so by itself. */
const CLOSURE_OVER = sql`(t.status = 'closed' AND EXISTS (SELECT 1 FROM tenant_closures c WHERE c.tenant_id = t.id AND c.reactivated_at IS NULL AND c.retain_until <= now()))`;
const STORE_ATTENTION = sql`(${CLOSURE_OVER} OR t.status NOT IN ('deletion_requested', 'archived', 'closed') AND (${STORE_BILLING_STATE} = 'past_due' OR ${TRIAL_ENDING} OR ${DOMAIN_FAILED}))`;

const STORE_TABS: Record<string, SQL> = {
  all: sql`true`,
  active: sql`t.status = 'active'`,
  trial: sql`${STORE_BILLING_STATE} = 'trial' AND t.status NOT IN ('deletion_requested', 'archived')`,
  attention: STORE_ATTENTION,
  suspended: sql`t.status = 'suspended'`,
  closed: sql`t.status = 'closed'`,
  deletion: sql`t.status = 'deletion_requested'`,
};

export async function listStores(rt: Runtime, staffUserId: string, input: StoreListInput): Promise<ListResult<StoreListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  const q = input.search?.trim() ?? "";
  const term = `%${escapeLikePattern(q)}%`;
  const where = all([
    // Deleted stores are hidden unless asked for by status.
    input.status === "deleted" ? sql`t.kind = 'store'` : LISTED,
    STORE_TABS[input.tab ?? "all"],
    input.status ? sql`t.status = ${input.status}` : undefined,
    input.plan ? sql`p.code = ${input.plan}` : undefined,
    input.billing ? sql`${STORE_BILLING_STATE} = ${input.billing}` : undefined,
    input.country === "other" ? sql`t.country IS NOT NULL AND upper(t.country::text) <> 'IN'` : input.country ? sql`upper(t.country::text) = ${input.country.toUpperCase()}` : undefined,
    input.trialEnding ? TRIAL_ENDING : undefined,
    between(sql`t.created_at`, input.from, input.to),
    q
      ? sql`(t.name ILIKE ${term} OR t.slug::text ILIKE ${term} OR u.email::text ILIKE ${term} OR u.name ILIKE ${term}
          OR ('BCSID-' || lpad(t.store_number::text, 4, '0')) ILIKE ${term} OR ${UUID.test(q) ? sql`t.id = ${q}::uuid` : sql`false`}
          OR EXISTS (SELECT 1 FROM domains d WHERE d.tenant_id = t.id AND d.hostname::text ILIKE ${term}))`
      : undefined,
  ]);
  type Raw = Record<string, string | number | boolean | null>;
  return run<Raw, StoreListRow>(rt, {
    input,
    select: sql`t.id::text AS id, t.store_number, t.name, t.slug::text AS slug, t.status, t.country::text AS country, t.currency::text AS currency, t.created_at,
      ${PRIMARY_HOST} AS hostname, u.email::text AS owner_email, u.name AS owner_name, p.code AS plan_code, p.name AS plan_name,
      ${STORE_BILLING_STATE} AS billing, s.interval, s.current_period_end, coalesce(s.payment_required, false) AS payment_required,
      (SELECT z.tier FROM tenant_size_tiers z WHERE z.tenant_id = t.id LIMIT 1) AS tier,
      ${TRIAL_ENDING} AS trial_ending, ${DOMAIN_FAILED} AS domain_failed, ${CLOSURE_OVER} AS closure_over,
      (SELECT count(*)::int FROM orders o WHERE o.tenant_id = t.id AND o.created_at >= now() - interval '30 days' AND o.status <> 'cancelled') AS orders_30d,
      (SELECT max(o.created_at) FROM orders o WHERE o.tenant_id = t.id) AS last_order_at,
      (SELECT count(*)::int FROM products x WHERE x.tenant_id = t.id) AS products`,
    from: sql`tenants t LEFT JOIN users u ON u.id = t.owner_user_id ${STORE_BILLING_JOINS}`,
    where,
    order: orderBy(input, { name: sql`lower(t.name)`, created: sql`t.created_at`, status: sql`t.status`, plan: sql`p.sort`, renews: sql`s.current_period_end`, owner: sql`lower(u.email::text)` }, sql`t.created_at DESC`, sql`t.id`),
    tabs: STORE_TABS,
    base: LISTED,
    map: (r) => ({
      id: String(r.id),
      storeNumber: r.store_number === null ? null : num(r.store_number),
      name: String(r.name),
      slug: String(r.slug),
      hostname: (r.hostname as string | null) ?? null,
      status: String(r.status),
      ownerEmail: (r.owner_email as string | null) ?? null,
      ownerName: (r.owner_name as string | null) ?? null,
      country: (r.country as string | null)?.trim() ?? null,
      currency: (r.currency as string | null)?.trim() ?? null,
      tier: (r.tier as string | null)?.trim() ?? null,
      planCode: (r.plan_code as string | null) ?? null,
      planName: (r.plan_name as string | null) ?? null,
      billing: r.billing as StoreListRow["billing"],
      interval: (r.interval as string | null) ?? null,
      periodEnd: iso(r.current_period_end),
      attention: r.closure_over ? ["ready_to_delete" as const] : ["deletion_requested", "archived", "closed"].includes(String(r.status)) ? [] : [...(r.billing === "past_due" ? ["past_due" as const] : []), ...(r.trial_ending ? ["trial_ending" as const] : []), ...(r.domain_failed ? ["domain_failed" as const] : [])],
      orders30d: num(r.orders_30d),
      products: num(r.products),
      lastOrderAt: iso(r.last_order_at),
      createdAt: isoOr(r.created_at),
    }),
  });
}

// ---- Domains -----------------------------------------------------------------------------------------------------------

export async function listDomains(rt: Runtime, staffUserId: string, input: DomainListInput): Promise<ListResult<DomainListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  const base = sql`t.kind = 'store' AND d.status <> 'removed'`;
  const tabs: Record<string, SQL> = { all: sql`true`, attention: DOMAIN_ATTENTION, custom: sql`d.type = 'custom'`, subdomain: sql`d.type <> 'custom'` };
  type Raw = Record<string, unknown>;
  return run<Raw, DomainListRow>(rt, {
    input,
    select: sql`d.id::text AS id, d.tenant_id::text AS tenant_id, t.name AS store_name, t.slug::text AS slug, d.hostname::text AS hostname, d.type, d.is_primary, d.status,
      d.ssl_status, d.failure_reason, d.routing_status, d.routing_detail, d.verification, d.last_checked_at, d.created_at`,
    from: sql`domains d JOIN tenants t ON t.id = d.tenant_id`,
    where: all([
      base,
      tabs[input.tab ?? "all"],
      input.status ? sql`d.status = ${input.status}` : undefined,
      input.ssl === "active" ? sql`d.ssl_status = 'active'` : input.ssl === "pending" ? sql`d.ssl_status IS DISTINCT FROM 'active'` : undefined,
      input.primary === "yes" ? sql`d.is_primary` : input.primary === "no" ? sql`NOT d.is_primary` : undefined,
      input.tenantId ? sql`d.tenant_id = ${input.tenantId}::uuid` : undefined,
      contains(input.search, sql`d.hostname`, sql`t.name`, sql`t.slug`),
    ]),
    order: orderBy(input, { hostname: sql`d.hostname`, store: sql`lower(t.name)`, status: sql`d.status`, created: sql`d.created_at`, checked: sql`d.last_checked_at` }, sql`d.created_at DESC`, sql`d.id`),
    tabs,
    base,
    map: (r) => {
      const v = (r.verification ?? null) as { cname?: string; txt?: { name: string; value: string }; dcv?: { name: string; value: string } } | null;
      return {
        id: String(r.id),
        tenantId: String(r.tenant_id),
        storeName: String(r.store_name),
        storeSlug: String(r.slug),
        hostname: String(r.hostname),
        type: String(r.type),
        isPrimary: Boolean(r.is_primary),
        status: String(r.status),
        sslStatus: (r.ssl_status as string | null) ?? null,
        failureReason: (r.failure_reason as string | null) ?? null,
        routingStatus: (r.routing_status as string | null) ?? null,
        // The same records the merchant sees in their own Domains screen; nothing secret.
        records: [
          ...(v?.cname ? [{ type: "CNAME" as const, name: String(r.hostname), value: v.cname }] : []),
          ...(v?.txt ? [{ type: "TXT" as const, name: v.txt.name, value: v.txt.value }] : []),
          ...(v?.dcv ? [{ type: "TXT" as const, name: v.dcv.name, value: v.dcv.value }] : []),
        ],
        lastCheckedAt: iso(r.last_checked_at),
        createdAt: isoOr(r.created_at),
      };
    },
  });
}

// ---- Subscriptions -----------------------------------------------------------------------------------------------------

export async function listSubscriptions(rt: Runtime, staffUserId: string, input: SubscriptionListInput): Promise<ListResult<SubscriptionListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  // A store queued for deletion stays under "All" only, so the tabs agree with the billing summary.
  const live = (v: string) => sql`${STORE_BILLING_STATE} = ${v} AND ${LIVE_STORE}`;
  const tabs: Record<string, SQL> = { all: sql`true`, trial: live("trial"), paid: live("paid"), past_due: live("past_due"), free: live("free") };
  type Raw = Record<string, string | number | boolean | null>;
  return run<Raw, SubscriptionListRow>(rt, {
    input,
    select: sql`t.id::text AS tenant_id, t.name, t.slug::text AS slug, t.status AS store_status, p.code AS plan_code, p.name AS plan_name, ${STORE_BILLING_STATE} AS billing, s.interval,
      s.provider, s.provider_subscription_id IS NOT NULL AS on_gateway, s.authorized_at, s.current_period_end, s.cancel_at, coalesce(s.payment_required, false) AS payment_required,
      ${STORE_BILLING_CURRENCY} AS currency, coalesce(${STORE_PERIOD_AMOUNT}, 0)::text AS amount, coalesce(${STORE_MONTHLY_AMOUNT}, 0)::text AS monthly,
      tp.kind AS promo_kind, tp.percent_off, tp.promotion_code`,
    from: sql`tenants t ${STORE_BILLING_JOINS}`,
    where: all([
      LISTED,
      tabs[input.tab ?? "all"],
      input.billing ? sql`${STORE_BILLING_STATE} = ${input.billing}` : undefined,
      input.plan ? sql`p.code = ${input.plan}` : undefined,
      input.gateway === "none" ? sql`s.provider_subscription_id IS NULL` : input.gateway ? sql`s.provider = ${input.gateway} AND s.provider_subscription_id IS NOT NULL` : undefined,
      input.currency ? sql`${STORE_BILLING_CURRENCY} = ${input.currency}` : undefined,
      between(sql`s.current_period_end`, input.from, input.to),
      contains(input.search, sql`t.name`, sql`t.slug`),
    ]),
    order: orderBy(input, { store: sql`lower(t.name)`, plan: sql`p.sort`, renews: sql`s.current_period_end`, amount: STORE_MONTHLY_AMOUNT, state: STORE_BILLING_STATE }, sql`s.current_period_end ASC NULLS LAST`, sql`t.id`),
    tabs,
    base: LISTED,
    map: (r) => {
      const free = r.billing === "free";
      return {
        tenantId: String(r.tenant_id),
        storeName: String(r.name),
        storeSlug: String(r.slug),
        storeStatus: String(r.store_status),
        planCode: (r.plan_code as string | null) ?? null,
        planName: (r.plan_name as string | null) ?? null,
        billing: r.billing as SubscriptionListRow["billing"],
        interval: (r.interval as string | null) ?? null,
        gateway: r.on_gateway ? String(r.provider) : null,
        paymentApproved: Boolean(r.authorized_at) || (Boolean(r.on_gateway) && r.billing === "paid"),
        periodEnd: iso(r.current_period_end),
        cancelAt: iso(r.cancel_at),
        currency: r.currency as "INR" | "USD",
        amount: free ? 0 : num(r.amount),
        monthlyAmount: free ? 0 : num(r.monthly),
        promotion: r.promo_kind === "lifetime_free" ? "Free for life" : r.promo_kind === "percent_off" ? `${num(r.percent_off)}% off` : r.promo_kind === "free_months" ? "Free months" : null,
        promotionCode: (r.promotion_code as string | null) ?? null,
      };
    },
  });
}

// ---- Invoices ----------------------------------------------------------------------------------------------------------

export async function listInvoices(rt: Runtime, staffUserId: string, input: InvoiceListInput): Promise<ListResult<InvoiceListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  const refunded = sql`(SELECT coalesce(sum(r.amount_paise), 0) FROM platform_refunds r WHERE r.invoice_id = i.id AND r.status <> 'failed')`;
  type Raw = Record<string, string | number | null>;
  return run<Raw, InvoiceListRow>(rt, {
    input,
    select: sql`i.id::text AS id, i.tenant_id::text AS tenant_id, t.name, i.number, i.amount_paise::text AS amount, i.tax_paise::text AS tax, i.currency::text AS currency, i.status, i.gateway, i.gateway_mode,
      i.issued_at, i.paid_at, ${refunded}::text AS refunded`,
    from: sql`platform_invoices i JOIN tenants t ON t.id = i.tenant_id`,
    where: all([
      input.status === "refunded" ? sql`${refunded} > 0` : input.status ? sql`i.status = ${input.status}` : undefined,
      input.currency ? sql`i.currency = ${input.currency}` : undefined,
      input.gateway ? sql`i.gateway = ${input.gateway}` : undefined,
      input.tenantId ? sql`i.tenant_id = ${input.tenantId}::uuid` : undefined,
      between(sql`i.issued_at`, input.from, input.to),
      contains(input.search, sql`i.number`, sql`t.name`, sql`t.slug`),
    ]),
    order: orderBy(input, { number: sql`i.number`, store: sql`lower(t.name)`, amount: sql`i.amount_paise`, issued: sql`i.issued_at`, status: sql`i.status` }, sql`i.issued_at DESC`, sql`i.id`),
    map: (r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      storeName: String(r.name),
      number: String(r.number),
      amountPaise: num(r.amount),
      taxPaise: num(r.tax),
      refundedPaise: num(r.refunded),
      currency: String(r.currency),
      status: String(r.status),
      gateway: (r.gateway as string | null) ?? null,
      gatewayMode: (r.gateway_mode as string | null) ?? null,
      issuedAt: isoOr(r.issued_at),
      paidAt: iso(r.paid_at),
    }),
  });
}

// ---- Billing webhooks --------------------------------------------------------------------------------------------------

export async function listBillingWebhooks(rt: Runtime, staffUserId: string, input: WebhookListInput): Promise<ListResult<WebhookListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  // Each gateway names the event differently in its message.
  const event = sql`left(coalesce(w.payload_sanitized->>'type', w.payload_sanitized->>'event', w.payload_sanitized->>'event_type', 'unknown'), 80)`;
  const detail = sql`left(w.payload_sanitized->'data'->'subscription_details'->>'subscription_status', 40)`;
  const results = { processed: sql`w.signature_valid AND w.status = 'processed'`, refused: sql`NOT w.signature_valid`, other: sql`w.signature_valid AND w.status <> 'processed'` };
  return run<Record<string, unknown>, WebhookListRow>(rt, {
    input,
    select: sql`w.id::text AS id, ${event} AS event, ${detail} AS detail, w.signature_valid, w.status, w.error, w.attempts, w.received_at, w.updated_at`,
    from: sql`webhook_inbox w`,
    where: all([sql`w.provider = ${`${input.gateway}_platform`}`, input.result ? results[input.result] : undefined, between(sql`w.updated_at`, input.from, input.to), contains(input.search, event, detail, sql`w.error`)]),
    order: orderBy(input, { when: sql`w.updated_at`, event }, sql`w.updated_at DESC`, sql`w.id`),
    map: (r) => ({
      id: String(r.id),
      eventType: String(r.event),
      detail: (r.detail as string | null) ?? null,
      signatureValid: Boolean(r.signature_valid),
      status: String(r.status),
      error: (r.error as string | null) ?? null,
      attempts: num(r.attempts),
      receivedAt: isoOr(r.received_at),
      updatedAt: isoOr(r.updated_at),
    }),
  });
}

// ---- Signups -----------------------------------------------------------------------------------------------------------

export const SIGNUP_STEPS = ["started", "subdomain_selected", "basics_entered", "credentials_entered", "template_chosen", "plan_chosen", "store_created", "abandoned"] as const;

export async function listSignups(rt: Runtime, staffUserId: string, input: SignupListInput): Promise<ListResult<SignupListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  const step = sql`lower(l.step)`;
  // A finished lead's store is the one that took the address it asked for.
  const store = (col: SQL) => sql`(SELECT ${col} FROM tenants t WHERE ${step} = 'store_created' AND l.desired_slug IS NOT NULL AND t.slug = l.desired_slug AND t.kind = 'store' LIMIT 1)`;
  type Raw = Record<string, string | null>;
  return run<Raw, SignupListRow>(rt, {
    input,
    select: sql`l.id::text AS id, l.email::text AS email, l.phone, l.name, l.business_name, l.desired_slug::text AS desired_slug, l.industry, l.source, ${step} AS step, l.created_at, l.updated_at,
      ${store(sql`t.id::text`)} AS store_id, ${store(sql`t.name`)} AS store_name`,
    from: sql`signup_leads l`,
    where: all([
      input.step ? sql`${step} = ${input.step}` : undefined,
      input.finished === "yes" ? sql`${step} = 'store_created'` : input.finished === "no" ? sql`${step} <> 'store_created'` : undefined,
      between(sql`l.created_at`, input.from, input.to),
      contains(input.search, sql`l.email`, sql`l.name`, sql`l.business_name`, sql`l.desired_slug`, sql`l.phone`),
    ]),
    order: orderBy(input, { created: sql`l.created_at`, step: step, business: sql`lower(l.business_name)` }, sql`l.created_at DESC`, sql`l.id`),
    tabs: { all: sql`true`, ...Object.fromEntries(SIGNUP_STEPS.map((s) => [s, sql`${step} = ${s}`])) },
    map: (r) => ({
      id: String(r.id),
      email: r.email ?? null,
      phone: r.phone ?? null,
      name: r.name ?? null,
      businessName: r.business_name ?? null,
      desiredSlug: r.desired_slug ?? null,
      industry: r.industry ?? null,
      source: r.source ?? null,
      step: String(r.step),
      storeId: r.store_id ?? null,
      storeName: r.store_name ?? null,
      createdAt: isoOr(r.created_at),
      updatedAt: isoOr(r.updated_at),
    }),
  });
}

// ---- Support sessions --------------------------------------------------------------------------------------------------

/** Same order of checks as supportSessionStatus(), in SQL so it can be filtered and counted. */
const SESSION_STATUS = sql`(CASE WHEN x.denied_at IS NOT NULL THEN 'denied' WHEN x.ended_at IS NOT NULL THEN 'ended' WHEN x.expires_at <= now() THEN 'expired'
  WHEN x.consent = 'owner_approved' AND x.approved_at IS NULL THEN 'pending_owner_approval' ELSE 'active' END)`;

export async function listSupportSessionsPage(rt: Runtime, staffUserId: string, input: SupportListInput): Promise<ListResult<SupportListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  const tabs: Record<string, SQL> = {
    all: sql`true`,
    active: sql`${SESSION_STATUS} = 'active'`,
    waiting: sql`${SESSION_STATUS} = 'pending_owner_approval'`,
    ended: sql`${SESSION_STATUS} IN ('ended', 'expired', 'denied')`,
  };
  type Raw = Record<string, string | number | null>;
  return run<Raw, SupportListRow>(rt, {
    input,
    select: sql`x.id::text AS id, x.tenant_id::text AS tenant_id, t.name AS store_name, t.slug::text AS slug, x.platform_user_id::text AS staff_id, u.email::text AS staff_email, u.name AS staff_name,
      x.reason, x.ticket_ref, x.scope, x.consent, ${SESSION_STATUS} AS status, x.started_at, x.expires_at, x.ended_at, x.actions_count`,
    from: sql`support_sessions x JOIN tenants t ON t.id = x.tenant_id JOIN users u ON u.id = x.platform_user_id`,
    where: all([
      tabs[input.tab ?? "all"],
      input.tenantId ? sql`x.tenant_id = ${input.tenantId}::uuid` : undefined,
      input.staffId ? sql`x.platform_user_id = ${input.staffId}::uuid` : undefined,
      between(sql`x.created_at`, input.from, input.to),
      contains(input.search, sql`x.ticket_ref`, sql`x.reason`, sql`t.name`, sql`t.slug`),
    ]),
    order: orderBy(input, { started: sql`x.started_at`, store: sql`lower(t.name)`, expires: sql`x.expires_at` }, sql`x.created_at DESC`, sql`x.id`),
    tabs,
    map: (r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      storeName: String(r.store_name),
      storeSlug: String(r.slug),
      staffId: String(r.staff_id),
      staffEmail: String(r.staff_email),
      staffName: (r.staff_name as string | null) ?? null,
      reason: String(r.reason),
      ticketRef: String(r.ticket_ref),
      scope: r.scope as SupportListRow["scope"],
      consent: r.consent as SupportListRow["consent"],
      status: r.status as SupportListRow["status"],
      startedAt: isoOr(r.started_at),
      expiresAt: isoOr(r.expires_at),
      endedAt: iso(r.ended_at),
      actionsCount: num(r.actions_count),
    }),
  });
}

// ---- Audit log ---------------------------------------------------------------------------------------------------------

export async function listAudit(rt: Runtime, staffUserId: string, input: AuditListInput): Promise<ListResult<AuditListRow>> {
  await assertPlatformStaff(rt, staffUserId);
  type Raw = Record<string, unknown>;
  return run<Raw, AuditListRow>(rt, {
    input,
    select: sql`a.id::text AS id, a.actor_user_id::text AS actor_id, u.email::text AS actor_email, u.name AS actor_name, a.actor_type, a.action, a.target_type, a.target_id, a.tenant_id::text AS tenant_id,
      t.name AS store_name, a.ip, a.user_agent, a.request_id, a.diff, a.created_at, z.audit_log_id IS NOT NULL AS archived`,
    from: sql`platform_audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id LEFT JOIN tenants t ON t.id = a.tenant_id LEFT JOIN platform_audit_log_archives z ON z.audit_log_id = a.id`,
    where: all([
      input.archived === "all" ? undefined : input.archived === "only" ? sql`z.audit_log_id IS NOT NULL` : sql`z.audit_log_id IS NULL`,
      input.tenantId ? sql`a.tenant_id = ${input.tenantId}::uuid` : undefined,
      input.actorId ? sql`a.actor_user_id = ${input.actorId}::uuid` : undefined,
      input.area ? sql`split_part(a.action, '.', 1) = ${input.area}` : undefined,
      between(sql`a.created_at`, input.from, input.to),
      contains(input.search, sql`a.action`, sql`t.name`, sql`u.email`, sql`a.target_id`),
    ]),
    order: orderBy(input, { created: sql`a.created_at`, action: sql`a.action`, store: sql`lower(t.name)` }, sql`a.created_at DESC`, sql`a.id`),
    map: (r) => ({
      id: String(r.id),
      actorId: (r.actor_id as string | null) ?? null,
      actorEmail: (r.actor_email as string | null) ?? null,
      actorName: (r.actor_name as string | null) ?? null,
      actorType: String(r.actor_type),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      tenantId: (r.tenant_id as string | null) ?? null,
      storeName: (r.store_name as string | null) ?? null,
      ip: (r.ip as string | null) ?? null,
      userAgent: (r.user_agent as string | null) ?? null,
      requestId: (r.request_id as string | null) ?? null,
      diff: r.diff ?? null,
      archived: Boolean(r.archived),
      createdAt: isoOr(r.created_at),
    }),
  });
}

/** The people and areas that appear in the log, for its two filters. */
export async function auditFilterOptions(rt: Runtime, staffUserId: string): Promise<{ people: { id: string; email: string }[]; areas: string[] }> {
  await assertPlatformStaff(rt, staffUserId);
  const db = rt._db.db;
  const [people, areas] = await Promise.all([
    db.execute<{ id: string; email: string }>(sql`SELECT u.id::text, u.email::text FROM users u WHERE EXISTS (SELECT 1 FROM platform_audit_logs a WHERE a.actor_user_id = u.id) ORDER BY u.email LIMIT 200`),
    db.execute<{ area: string }>(sql`SELECT DISTINCT split_part(action, '.', 1) AS area FROM platform_audit_logs ORDER BY 1 LIMIT 100`),
  ]);
  return { people: people.rows.map((r) => ({ id: r.id, email: r.email })), areas: areas.rows.map((r) => r.area) };
}
