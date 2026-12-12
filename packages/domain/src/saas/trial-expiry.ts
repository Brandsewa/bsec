import { sql } from "drizzle-orm";
import type { Db } from "@bs/db";
import { LAPSED_TRIAL_TIER } from "./plan-tiers.ts";
import { enforceExtraMarketsQuota } from "../markets/service.ts";

export interface TrialExpirySweepResult {
  inspected: number;
  expired: number;
  expiredSubscriptionIds: string[];
}

/**
 * Subscription Trial Expiry Sweep Job (PLAN §6.4, §14).
 * Finds subscriptions in 'trialing' status whose trial period has elapsed (current_period_end <= now()),
 * moves them to 'past_due', starts the grace clock, asks the owner for a plan (admin shows "Choose a plan") and drops the
 * store to the restricted XS size tier, all in one transaction. The storefront and checkout keep working during the grace
 * period; after it `runTrialLapseSweep` pauses the store until a plan is paid. Paying (webhook) restores the plan's tier.
 * Must run on the self-service (app_saas) connection: it writes platform-owned tables.
 */
export async function runTrialExpirySweep(db: Db): Promise<TrialExpirySweepResult> {
  return db.transaction(async (tx) => {
    const expiredRows = await tx.execute<{ id: string; tenant_id: string }>(sql`
      UPDATE subscriptions
      SET status = 'past_due',
          -- The grace clock starts now (trial-lapse.ts pauses the store when it runs out) and, unless the owner already approved
          -- automatic payment (its first charge is on its way), the admin asks for a plan.
          past_due_since = COALESCE(past_due_since, now()),
          payment_required = (authorized_at IS NULL),
          updated_at = now()
      WHERE status = 'trialing'
        AND current_period_end IS NOT NULL
        AND current_period_end <= now()
      RETURNING id, tenant_id;
    `);

    for (const row of expiredRows.rows) {
      await tx.execute(sql`
        INSERT INTO tenant_size_tiers (tenant_id, tier)
        VALUES (${row.tenant_id}, ${LAPSED_TRIAL_TIER})
        ON CONFLICT (tenant_id) DO UPDATE SET tier = ${LAPSED_TRIAL_TIER}, updated_at = now();
      `);
      await enforceExtraMarketsQuota(tx, row.tenant_id, 0);
    }

    return {
      inspected: expiredRows.rows.length,
      expired: expiredRows.rows.length,
      expiredSubscriptionIds: expiredRows.rows.map((r) => r.id),
    };
  });
}
