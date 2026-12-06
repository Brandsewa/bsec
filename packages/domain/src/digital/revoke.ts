import { and, eq, sql } from "drizzle-orm";
import { schema, type withTenant } from "@bs/db";

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

/**
 * Refund and cancellation take digital access away (ADR-060). Idempotent. Kept in its own file with no heavy imports so
 * the refund and order state-machine code can call it without pulling in the email and job code.
 */
export async function revokeDigitalForOrder(tx: Tx, tenantId: string, orderId: string, reason: "refund" | "cancelled"): Promise<number> {
  const res = await tx
    .update(schema.digitalEntitlements)
    .set({ revokedAt: new Date(), revokeReason: reason })
    .where(and(eq(schema.digitalEntitlements.tenantId, tenantId), eq(schema.digitalEntitlements.orderId, orderId), sql`${schema.digitalEntitlements.revokedAt} IS NULL`))
    .returning({ id: schema.digitalEntitlements.id });
  for (const r of res) {
    await tx.insert(schema.auditLogs).values({ tenantId, actorType: "system", actorId: null, action: `digital.revoke_${reason}`, targetType: "digital_entitlement", targetId: r.id, diff: { orderId } });
  }
  return res.length;
}
