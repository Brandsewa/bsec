import { eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import type { Logger } from "pino";
import { syncStoreListings } from "./sync.ts";

/**
 * Refreshes every published listing so prices, stock and products follow the seller's price list. Stores are found from
 * the app installs, then each is handled as itself (RLS).
 */
export async function sweepMarketplace(db: Db, log: Logger, tenantId?: string): Promise<{ stores: number; rebuilt: number; unpublished: number }> {
  const stores = tenantId ? [{ id: tenantId }] : await db.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.status, "active"));
  let rebuilt = 0;
  let unpublished = 0;
  let done = 0;
  for (const store of stores) {
    try {
      const has = await withTenant(db, store.id, (tx) => tx.select({ id: schema.marketplaceListings.id }).from(schema.marketplaceListings).where(eq(schema.marketplaceListings.tenantId, store.id)).limit(1));
      if (has.length === 0) continue;
      const result = await syncStoreListings(db, store.id);
      done++;
      rebuilt += result.rebuilt;
      unpublished += result.unpublished;
    } catch (err) {
      log.error({ tenant_id: store.id, err }, "marketplace sync failed for a store");
    }
  }
  return { stores: done, rebuilt, unpublished };
}
