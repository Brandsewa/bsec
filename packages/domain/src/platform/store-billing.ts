/**
 * One definition of a store's plan and payment state, for every Super Admin figure and list (docs/SUPERADMIN-IMPROVEMENT-PLAN.md
 * B1, B4, B18). The store list, subscriptions, overview revenue and the daily trend all read it, so they cannot disagree.
 *
 * Aliases used by the SQL here: t = tenants, s = the store's latest subscription, p = its plan, tp = its running promotion.
 */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@bs/db";

export type StoreBillingState = "paid" | "trial" | "past_due" | "free" | "test" | "cancelled" | "none";

/** Joins for a query that already has `tenants t` in FROM. */
export const STORE_BILLING_JOINS: SQL = sql`
  LEFT JOIN LATERAL (SELECT x.* FROM subscriptions x WHERE x.tenant_id = t.id ORDER BY x.created_at DESC LIMIT 1) s ON true
  LEFT JOIN plans p ON p.id = s.plan_id
  LEFT JOIN LATERAL (
    SELECT y.kind, y.percent_off, y.promotion_code, y.ends_at FROM tenant_promotions y
    WHERE y.tenant_id = t.id AND y.status = 'active' AND y.ends_at > now()
    ORDER BY (y.kind = 'lifetime_free') DESC, y.created_at DESC LIMIT 1
  ) tp ON true`;

/**
 * "paid" means the store pays us now. A store that is free for life, or on a hidden live-billing test plan, also has an `active`
 * subscription, but it is not a paying customer and never counts as revenue.
 */
export const STORE_BILLING_STATE: SQL = sql`(CASE
  WHEN s.id IS NULL THEN 'none'
  WHEN s.status IN ('cancelled', 'suspended') THEN 'cancelled'
  WHEN s.provider = 'comped' OR s.status = 'comped' OR tp.kind = 'lifetime_free' THEN 'free'
  WHEN s.status = 'trialing' THEN 'trial'
  WHEN s.status = 'past_due' THEN 'past_due'
  WHEN p.test_gateway IS NOT NULL THEN 'test'
  ELSE 'paid' END)`;

/** Stores outside India are billed in US dollars. */
export const STORE_BILLING_CURRENCY: SQL = sql`(CASE WHEN t.country IS NOT NULL AND upper(t.country::text) <> 'IN' THEN 'USD' ELSE 'INR' END)`;

/**
 * What the plan costs per billing period after a running percent-off promotion, in minor units of STORE_BILLING_CURRENCY. A dollar
 * price that was never set falls back to rupees / 80, as billing does.
 */
export const STORE_PERIOD_AMOUNT: SQL = sql`round(
  (CASE
    WHEN ${STORE_BILLING_CURRENCY} = 'USD' THEN CASE WHEN s.interval = 'yearly' THEN coalesce(p.price_yearly_usd_cents, p.price_yearly_paise / 80.0) ELSE coalesce(p.price_monthly_usd_cents, p.price_monthly_paise / 80.0) END
    ELSE CASE WHEN s.interval = 'yearly' THEN p.price_yearly_paise ELSE p.price_monthly_paise END
  END) * (CASE WHEN tp.kind = 'percent_off' THEN (100 - coalesce(tp.percent_off, 0)) / 100.0 ELSE 1 END)
)`;

/** The same amount spread to one month: a yearly plan counts as a twelfth. */
export const STORE_MONTHLY_AMOUNT: SQL = sql`round(${STORE_PERIOD_AMOUNT} / (CASE WHEN s.interval = 'yearly' THEN 12.0 ELSE 1 END))`;

/** A store that no longer trades (being deleted, or deleted) is not a customer. */
export const LIVE_STORE: SQL = sql`t.kind = 'store' AND t.status NOT IN ('deleted', 'deletion_requested')`;

export interface StoreBillingTotals {
  mrrPaise: number;
  mrrUsdCents: number;
  paid: number;
  trial: number;
  pastDue: number;
  free: number;
  test: number;
  trialsEnding7d: number;
}

export async function loadStoreBillingTotals(db: Db): Promise<StoreBillingTotals> {
  const res = await db.execute<Record<"mrr_inr" | "mrr_usd" | "paid" | "trial" | "past_due" | "free" | "test" | "ending", string>>(sql`
    WITH b AS (
      SELECT ${STORE_BILLING_STATE} AS state, ${STORE_BILLING_CURRENCY} AS currency, ${STORE_MONTHLY_AMOUNT} AS monthly, s.current_period_end AS period_end
      FROM tenants t ${STORE_BILLING_JOINS}
      WHERE ${LIVE_STORE}
    )
    SELECT coalesce(sum(monthly) FILTER (WHERE state = 'paid' AND currency = 'INR'), 0)::text AS mrr_inr,
           coalesce(sum(monthly) FILTER (WHERE state = 'paid' AND currency = 'USD'), 0)::text AS mrr_usd,
           count(*) FILTER (WHERE state = 'paid')::text AS paid,
           count(*) FILTER (WHERE state = 'trial')::text AS trial,
           count(*) FILTER (WHERE state = 'past_due')::text AS past_due,
           count(*) FILTER (WHERE state = 'free')::text AS free,
           count(*) FILTER (WHERE state = 'test')::text AS test,
           count(*) FILTER (WHERE state = 'trial' AND period_end BETWEEN now() AND now() + interval '7 days')::text AS ending
    FROM b`);
  const r = res.rows[0];
  const n = (v: string | undefined) => Number(v ?? 0);
  return {
    mrrPaise: n(r?.mrr_inr),
    mrrUsdCents: n(r?.mrr_usd),
    paid: n(r?.paid),
    trial: n(r?.trial),
    pastDue: n(r?.past_due),
    free: n(r?.free),
    test: n(r?.test),
    trialsEnding7d: n(r?.ending),
  };
}

/** Stores per plan, paying and on trial, keyed by plan id. */
export async function loadPlanStoreCounts(db: Db): Promise<Map<string, { paid: number; trial: number; free: number; pastDue: number }>> {
  const res = await db.execute<{ plan_id: string; paid: string; trial: string; free: string; past_due: string }>(sql`
    WITH b AS (SELECT s.plan_id, ${STORE_BILLING_STATE} AS state FROM tenants t ${STORE_BILLING_JOINS} WHERE ${LIVE_STORE} AND s.plan_id IS NOT NULL)
    SELECT plan_id::text, count(*) FILTER (WHERE state IN ('paid', 'test'))::text AS paid, count(*) FILTER (WHERE state = 'past_due')::text AS past_due,
           count(*) FILTER (WHERE state = 'trial')::text AS trial, count(*) FILTER (WHERE state = 'free')::text AS free
    FROM b GROUP BY plan_id`);
  return new Map(res.rows.map((r) => [r.plan_id, { paid: Number(r.paid), trial: Number(r.trial), free: Number(r.free), pastDue: Number(r.past_due) }]));
}

/** Writes today's (IST) figures. Runs hourly on app_saas, so the last run of a day is what the trend keeps. */
export async function recordDailyMetrics(db: Db): Promise<void> {
  const m = await loadStoreBillingTotals(db);
  await db.execute(sql`
    INSERT INTO platform_daily_metrics (day, mrr_paise, mrr_usd_cents, paid_stores, trial_stores, past_due_stores, free_stores)
    VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, ${m.mrrPaise}, ${m.mrrUsdCents}, ${m.paid}, ${m.trial}, ${m.pastDue}, ${m.free})
    ON CONFLICT (day) DO UPDATE SET mrr_paise = excluded.mrr_paise, mrr_usd_cents = excluded.mrr_usd_cents, paid_stores = excluded.paid_stores,
      trial_stores = excluded.trial_stores, past_due_stores = excluded.past_due_stores, free_stores = excluded.free_stores, updated_at = now()`);
}
