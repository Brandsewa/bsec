import { and, eq, inArray } from "drizzle-orm";
import { schema, type Db } from "@bs/db";

/** The public address of a seller's store, where its joined resellers sign in and order. */
export async function resolveTenantPrimaryUrl(db: Db, tenantId: string): Promise<string | null> {
  const rows = await db
    .select({ hostname: schema.domains.hostname, isPrimary: schema.domains.isPrimary })
    .from(schema.domains)
    .where(and(eq(schema.domains.tenantId, tenantId), inArray(schema.domains.status, ["active", "degraded"])));
  const chosen = rows.find((r) => r.isPrimary) ?? rows[0];
  return chosen ? `https://${chosen.hostname}` : null;
}
