/**
 * A courier rate used as a manual order's shipping charge (ADR-067). The amount comes from the stored quote, and the
 * customer pays exactly that: it already includes GST, so a store that adds tax on top stores the amount before tax.
 */
import { and, eq, isNull } from "drizzle-orm";
import { schema, type Db } from "@bs/db";

const MAX_AGE_MS = 24 * 3_600_000;

export async function loadCourierQuote(tx: Db, tenantId: string, id: string, pincode: string | undefined) {
  const q = schema.courierQuotes;
  const [quote] = await tx
    .select()
    .from(q)
    .where(and(eq(q.tenantId, tenantId), eq(q.id, id), isNull(q.orderId)));
  if (!quote || Date.now() - quote.createdAt.getTime() > MAX_AGE_MS) throw new Error("Precondition: Calculate the courier rate again");
  if (quote.destinationPincode !== (pincode ?? "").trim()) throw new Error("Precondition: The pincode changed. Calculate the courier rate again");
  return quote;
}

/** Ties the quote to its order, once. */
export async function claimCourierQuote(tx: Db, tenantId: string, id: string, orderId: string): Promise<void> {
  const q = schema.courierQuotes;
  const claimed = await tx
    .update(q)
    .set({ orderId })
    .where(and(eq(q.tenantId, tenantId), eq(q.id, id), isNull(q.orderId)))
    .returning({ id: q.id });
  if (claimed.length === 0) throw new Error("Precondition: Calculate the courier rate again");
}

/**
 * The stored shipping figure for a GST-inclusive quote. When the store's prices include tax it is the quote itself;
 * when tax is added on top it is the amount that, with `rateBps` added, comes back to the quote.
 */
export function courierShippingAmount(quotePaise: number, rateBps: number, pricesIncludeTax: boolean): number {
  if (pricesIncludeTax || rateBps <= 0) return quotePaise;
  const base = Math.round((quotePaise * 10000) / (10000 + rateBps));
  // Rounding can leave a paisa over or under; take the neighbour that lands exactly when one does.
  const lands = (b: number) => b + Math.round((b * rateBps) / 10000) === quotePaise;
  return [base, base - 1, base + 1].find(lands) ?? base;
}
