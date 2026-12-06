import { and, eq, inArray } from "drizzle-orm";
import { schema, type Db } from "@bs/db";

/**
 * A digital product has no stock to count: what limits it is its licence-key pool (ADR-060). Its variants must never track inventory,
 * otherwise a new variant (tracked by default, with no stock row) shows "Out of stock" and cannot be bought.
 * Called inside the transaction of every place that writes variants. Cheap: one statement, and it touches nothing for physical products.
 */
export async function untrackDigitalVariants(
  tx: Db,
  tenantId: string,
  productId: string,
): Promise<void> {
  const [p] = await tx.select({ kind: schema.products.kind }).from(schema.products).where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.id, productId))).limit(1);
  if (!p || p.kind !== "digital") return;
  await tx
    .update(schema.variants)
    .set({ trackInventory: false })
    .where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.productId, productId), inArray(schema.variants.trackInventory, [true])));
}
