import { and, eq, inArray } from "drizzle-orm";
import { schema, type Db } from "@bs/db";

/** Why a "refunded" return should not say so yet: the money is on its way, or was never sent. Null = say "Refunded". */
export type ReturnRefundState = "in_progress" | "not_sent" | null;

export async function returnRefundStates(
  db: Db,
  tenantId: string,
  list: ReadonlyArray<{ id: string; number: string; orderId: string }>,
): Promise<Map<string, ReturnRefundState>> {
  const { refunds } = schema;
  const rows = list.length
    ? await db
        .select({ orderId: refunds.orderId, reason: refunds.reason, status: refunds.status })
        .from(refunds)
        .where(and(eq(refunds.tenantId, tenantId), inArray(refunds.orderId, list.map((r) => r.orderId)), eq(refunds.reasonCategory, "return")))
    : [];
  return new Map(
    list.map((ret) => {
      // openReturnRefund writes this reason; staff cannot edit it.
      const mine = rows.filter((r) => r.orderId === ret.orderId && r.reason === `Return ${ret.number}`).map((r) => r.status);
      if (!mine.length || mine.includes("succeeded")) return [ret.id, null];
      return [ret.id, mine.some((s) => s === "pending" || s === "processing") ? "in_progress" : "not_sent"];
    }),
  );
}
