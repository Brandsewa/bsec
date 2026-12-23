import { sql } from "drizzle-orm";
import { withTenant, type Db } from "@bs/db";
import type { NotifyInput } from "../notifications/dispatcher.ts";
import { LIVE_STORE, STORE_BILLING_JOINS, STORE_BILLING_STATE } from "./store-billing.ts";

/** Staff alert for a merchant's plan request. The merchant is told "Platform staff have been notified"; this is that notice. */
export async function planRequestNotice(db: Db, input: { requestId: string; tenantId: string }): Promise<NotifyInput | null> {
  const res = await withTenant(db, input.tenantId, (tx) =>
    tx.execute<{ name: string; from_plan: string | null; to_plan: string | null; interval: string; note: string | null }>(sql`
      SELECT t.name, f.name AS from_plan, n.name AS to_plan, r.interval, r.note
      FROM plan_change_requests r JOIN tenants t ON t.id = r.tenant_id LEFT JOIN plans f ON f.id = r.from_plan_id LEFT JOIN plans n ON n.id = r.to_plan_id
      WHERE r.id = ${input.requestId} AND r.tenant_id = ${input.tenantId} AND r.status = 'open'`),
  );
  const row = res.rows[0];
  if (!row) return null; // decided or withdrawn before the job ran
  const { name: storeName, note } = row;
  const change = row.from_plan ? `${row.from_plan} to ${row.to_plan ?? "a new plan"}` : (row.to_plan ?? "a new plan");
  return {
    eventKey: "platform_plan_request",
    tenantId: input.tenantId,
    eventRef: `plan_request_${input.requestId}`,
    title: `Plan request: ${storeName}`,
    body: `${storeName} asked to change plan: ${change}, billed ${row.interval}.`,
    emailLines: [`${storeName} asked to change plan: ${change}, billed ${row.interval}.`, ...(note ? [`Note from the store: ${note}`] : [])],
    link: "/billing/subscriptions?tab=requests",
    ctaLabel: "Review request",
  };
}

/** Trials that end within `days`, one notice per trial end date, so an extended trial is announced again. */
export async function trialEndingNotices(db: Db, days = 3): Promise<NotifyInput[]> {
  const res = await db.execute<{ id: string; name: string; plan: string | null; ends: string }>(sql`
    SELECT t.id::text, t.name, p.name AS plan, to_char(s.current_period_end AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS ends
    FROM tenants t ${STORE_BILLING_JOINS}
    WHERE ${LIVE_STORE} AND ${STORE_BILLING_STATE} = 'trial' AND s.authorized_at IS NULL
      AND s.current_period_end BETWEEN now() AND now() + make_interval(days => ${days}::int)
    ORDER BY s.current_period_end LIMIT 200`);
  return res.rows.map((r) => ({
    eventKey: "platform_trial_ending",
    tenantId: r.id,
    eventRef: `trial_ending_${r.id}_${r.ends}`,
    title: `Trial ending: ${r.name}`,
    body: `The ${r.plan ?? "current"} trial ends on ${r.ends} and no payment is set up.`,
    link: `/stores/${r.id}?tab=billing`,
    ctaLabel: "Open store",
  }));
}
