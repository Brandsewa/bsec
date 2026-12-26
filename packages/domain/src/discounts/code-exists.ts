import { and, eq, inArray } from "drizzle-orm";
import { type Db, schema } from "@bs/db";

/**
 * A recovery email may name one shared discount code that is live or about to be. Single-use codes from a generated list
 * are refused: every shopper would get the same one, and only the first could use it.
 */
export async function assertDiscountCodeExists(tx: Db, tenantId: string, code: string): Promise<void> {
  const [row] = await tx
    .select({ id: schema.discounts.id })
    .from(schema.discounts)
    .where(and(eq(schema.discounts.tenantId, tenantId), eq(schema.discounts.code, code.trim()), inArray(schema.discounts.status, ["active", "scheduled"])))
    .limit(1);
  if (!row) throw new Error(`Bad Request: there is no active discount with the code "${code.trim()}"`);
}
