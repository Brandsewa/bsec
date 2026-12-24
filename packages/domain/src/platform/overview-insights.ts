/** Super Admin Overview and Billing summary: what needs a person today, who pays, and how it moves (docs/SUPERADMIN-IMPROVEMENT-PLAN.md 7.3). */
import { sql, type SQL } from "drizzle-orm";
import type { PlatformAttentionItem, PlatformInsights } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff } from "../platform-services.ts";
import { LIVE_STORE, loadStoreBillingTotals, STORE_BILLING_JOINS, STORE_BILLING_STATE } from "./store-billing.ts";

const SHOWN = 5;

export async function getPlatformInsights(rt: Runtime, staffUserId: string): Promise<PlatformInsights> {
  await assertPlatformStaff(rt, staffUserId);
  const db = rt._db.db;
  type Row = { id: string; name: string; detail: string | null; n: string };

  // Each query returns the first few stores and, on every row, how many there are in all.
  const stores = (detail: SQL, where: SQL, order: SQL) =>
    db.execute<Row>(sql`SELECT t.id::text, t.name, (${detail})::text AS detail, count(*) OVER ()::text AS n FROM tenants t ${STORE_BILLING_JOINS} WHERE ${LIVE_STORE} AND ${where} ORDER BY ${order} LIMIT ${SHOWN}`);

  const [totals, pastDue, trials, waiting, domains, requests, refunds, webhooks, jobs, collected, lapsed, days, monthly, daily] = await Promise.all([
    loadStoreBillingTotals(db),
    stores(sql`to_char(s.past_due_since AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`, sql`t.status <> 'archived' AND ${STORE_BILLING_STATE} = 'past_due'`, sql`s.past_due_since NULLS LAST`),
    stores(sql`to_char(s.current_period_end AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`, sql`t.status <> 'archived' AND ${STORE_BILLING_STATE} = 'trial' AND s.current_period_end BETWEEN now() AND now() + interval '7 days'`, sql`s.current_period_end`),
    stores(sql`''`, sql`s.payment_required AND s.status NOT IN ('past_due', 'cancelled')`, sql`t.created_at DESC`),
    db.execute<Row>(sql`SELECT t.id::text, t.name, d.hostname::text AS detail, count(*) OVER ()::text AS n FROM domains d JOIN tenants t ON t.id = d.tenant_id
      WHERE ${LIVE_STORE} AND d.type = 'custom' AND d.status NOT IN ('active', 'removed') ORDER BY d.created_at DESC LIMIT ${SHOWN}`),
    db.execute<Row>(sql`SELECT t.id::text, t.name, p.name AS detail, count(*) OVER ()::text AS n FROM plan_change_requests r JOIN tenants t ON t.id = r.tenant_id LEFT JOIN plans p ON p.id = r.to_plan_id
      WHERE r.status = 'open' ORDER BY r.created_at LIMIT ${SHOWN}`),
    db.execute<Row>(sql`SELECT t.id::text, t.name, r.status AS detail, count(*) OVER ()::text AS n FROM platform_refunds r JOIN tenants t ON t.id = r.tenant_id
      WHERE r.status = 'pending' OR (r.status = 'failed' AND r.created_at > now() - interval '30 days') ORDER BY r.created_at DESC LIMIT ${SHOWN}`),
    db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM webhook_inbox WHERE status = 'failed'`),
    db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM pgboss.job WHERE state = 'failed'`),
    // Money received this month, less what was refunded this month. Test-mode payments are not money.
    db.execute<{ currency: string; amount: string }>(sql`
      WITH m AS (SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS start),
      x AS (
        SELECT currency::text, amount_paise AS amount FROM platform_invoices, m WHERE status = 'paid' AND gateway_mode IS DISTINCT FROM 'test' AND coalesce(paid_at, issued_at) >= m.start
        UNION ALL
        SELECT r.currency::text, -r.amount_paise FROM platform_refunds r JOIN platform_invoices i ON i.id = r.invoice_id, m
        WHERE r.status = 'processed' AND i.gateway_mode IS DISTINCT FROM 'test' AND coalesce(r.processed_at, r.created_at) >= m.start
      ) SELECT currency, sum(amount)::text AS amount FROM x GROUP BY currency`),
    db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM tenants t ${STORE_BILLING_JOINS}
      WHERE t.kind = 'store' AND ${STORE_BILLING_STATE} NOT IN ('paid', 'free', 'test')
        AND EXISTS (SELECT 1 FROM platform_invoices i WHERE i.tenant_id = t.id AND i.status = 'paid' AND i.amount_paise > 0 AND i.gateway_mode IS DISTINCT FROM 'test')`),
    db.execute<{ day: string; orders: string; stores: string }>(sql`
      WITH d AS (SELECT generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 29, (now() AT TIME ZONE 'Asia/Kolkata')::date, '1 day')::date AS day),
      o AS (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, count(*) AS n FROM orders WHERE created_at > now() - interval '31 days' AND status <> 'cancelled' GROUP BY 1),
      s AS (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, count(*) AS n FROM tenants WHERE created_at > now() - interval '31 days' AND kind = 'store' GROUP BY 1)
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(o.n, 0)::text AS orders, coalesce(s.n, 0)::text AS stores FROM d LEFT JOIN o USING (day) LEFT JOIN s USING (day) ORDER BY d.day`),
    db.execute<{ month: string; currency: string; amount: string }>(sql`
      SELECT to_char(coalesce(paid_at, issued_at) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, currency::text, sum(amount_paise)::text AS amount FROM platform_invoices
      WHERE status = 'paid' AND gateway_mode IS DISTINCT FROM 'test' AND coalesce(paid_at, issued_at) > now() - interval '12 months' GROUP BY 1, 2 ORDER BY 1`),
    db.execute<{ day: string; mrr_paise: string; mrr_usd_cents: string; paid_stores: number; trial_stores: number }>(sql`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, mrr_paise::text, mrr_usd_cents::text, paid_stores, trial_stores FROM platform_daily_metrics WHERE day > (now() AT TIME ZONE 'Asia/Kolkata')::date - 90 ORDER BY day`),
  ]);

  const item = (kind: PlatformAttentionItem["kind"], rows: Row[]): PlatformAttentionItem => ({
    kind,
    count: Number(rows[0]?.n ?? 0),
    stores: rows.map((r) => ({ tenantId: r.id, name: r.name, detail: r.detail || null })),
  });
  const plain = (kind: PlatformAttentionItem["kind"], n: string | undefined): PlatformAttentionItem => ({ kind, count: Number(n ?? 0), stores: [] });
  const money = (currency: string) => Number(collected.rows.find((r) => r.currency === currency)?.amount ?? 0);

  return {
    attention: [
      item("plan_requests", requests.rows),
      item("past_due", pastDue.rows),
      item("trials_ending", trials.rows),
      item("waiting_payment", waiting.rows),
      item("domains", domains.rows),
      item("refunds", refunds.rows),
      plain("webhooks", webhooks.rows[0]?.n),
      plain("jobs", jobs.rows[0]?.n),
    ].filter((a) => a.count > 0),
    billing: {
      ...totals,
      openRequests: Number(requests.rows[0]?.n ?? 0),
      stoppedPaying: Number(lapsed.rows[0]?.n ?? 0),
      collectedThisMonthPaise: money("INR"),
      collectedThisMonthUsdCents: money("USD"),
    },
    days: days.rows.map((r) => ({ day: r.day, orders: Number(r.orders), newStores: Number(r.stores) })),
    collectedByMonth: monthly.rows.map((r) => ({ month: r.month, currency: r.currency, amount: Number(r.amount) })),
    revenueByDay: daily.rows.map((r) => ({ day: r.day, mrrPaise: Number(r.mrr_paise), mrrUsdCents: Number(r.mrr_usd_cents), paidStores: r.paid_stores, trialStores: r.trial_stores })),
  };
}
