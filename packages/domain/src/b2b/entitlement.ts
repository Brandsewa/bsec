import { sql } from "drizzle-orm";
import type { Db } from "@bs/db";
import type { Tx } from "./common.ts";

/**
 * B2B is included from the Growth plan and above (owner decision 2026-12-13): `plans.features.b2b`, read like custom fields
 * and AI access. A store on another plan keeps its B2B data. It can still read it, delete it and finish orders already
 * placed (payments, claims); it cannot take new trade business, and its trade buyers shop as ordinary customers.
 */
export async function b2bPlanIncluded(db: Db | Tx, tenantId: string): Promise<boolean> {
  const res = await db.execute<{ included: boolean | null }>(sql`
    SELECT coalesce((p.features ->> 'b2b')::boolean, false) AS included
      FROM subscriptions s
      JOIN plans p ON p.id = s.plan_id
     WHERE s.tenant_id = ${tenantId}
       AND s.status IN ('active', 'trialing', 'past_due')
     ORDER BY s.created_at DESC
     LIMIT 1
  `);
  return res.rows[0]?.included === true;
}

export async function assertB2bPlan(db: Db | Tx, tenantId: string): Promise<void> {
  if (!(await b2bPlanIncluded(db, tenantId))) {
    throw new Error("Forbidden: B2B ordering is on the Growth plan and above. Upgrade your plan to use it");
  }
}
