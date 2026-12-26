/** The worker's supplier sweep (every minute). One store's bad key must not stop the others. */
import { schema, type Db } from "@bs/db";
import { syncIsDue, syncSupplierCatalog } from "./catalog.ts";
import { processSupplierStore, storeSuppliers, type OrderDeps } from "./orders.ts";
import { SUPPLIER_IDS } from "./types.ts";

export async function sweepSuppliers(db: Db, log: { warn(obj: object, msg: string): void }, deps: OrderDeps = {}, tenantId?: string) {
  const tenants = tenantId ? [{ id: tenantId }] : await db.select({ id: schema.tenants.id }).from(schema.tenants);
  const total = { routed: 0, sent: 0, checked: 0 };
  for (const t of tenants) {
    for (const provider of await storeSuppliers(db, t.id, SUPPLIER_IDS)) {
      try {
        const r = await processSupplierStore(db, t.id, provider, deps);
        total.routed += r.routed;
        total.sent += r.sent;
        total.checked += r.checked;
        if (await syncIsDue(db, t.id, provider)) await syncSupplierCatalog(db, t.id, provider, deps);
      } catch (err) {
        log.warn({ err, tenant_id: t.id, provider }, "supplier sweep failed for a store");
      }
    }
  }
  return total;
}
