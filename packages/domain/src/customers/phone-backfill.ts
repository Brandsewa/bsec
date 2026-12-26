/**
 * Adds the store's country code to phone numbers saved before numbers carried one (ADR-072). A one-off operator step, run
 * by hand for one store at a time (`apps/worker/src/normalise-phones.ts`), never by a migration or a job.
 *
 * Safe by design: only a number that clearly matches the store's country is changed, a number that already starts with "+"
 * is never touched (so a second run changes nothing), a customer number that would collide with another customer's is left
 * alone, and without `apply` nothing is written.
 */
import { and, asc, eq, gt, inArray, ne, notLike } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { clearE164, phoneVariants } from "../markets/addresses.ts";

export interface PhoneBackfillCounts {
  /** Changed, or in a dry run would be. */
  changed: number;
  /** Not clearly a number of the store's country. */
  left: number;
  /** Customers only: another customer already has the same number, in this or another spelling. */
  conflicts: number;
}

export interface PhoneBackfillResult {
  country: string;
  applied: boolean;
  customers: PhoneBackfillCounts;
  addresses: PhoneBackfillCounts;
  orders: PhoneBackfillCounts;
}

const BATCH = 500;
const empty = (): PhoneBackfillCounts => ({ changed: 0, left: 0, conflicts: 0 });

export async function normaliseStorePhones(db: Db, input: { tenantSlug: string; apply?: boolean | undefined }): Promise<PhoneBackfillResult> {
  const apply = input.apply === true;
  const [store] = await db.select({ id: schema.tenants.id, country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.slug, input.tenantSlug)).limit(1);
  if (!store) throw new Error(`Store not found: ${input.tenantSlug}`);
  const tenantId = store.id;
  const country = store.country.toUpperCase();
  const result: PhoneBackfillResult = { country, applied: apply, customers: empty(), addresses: empty(), orders: empty() };

  for (const [name, table] of [["customers", schema.customers], ["addresses", schema.customerAddresses], ["orders", schema.orders]] as const) {
    const counts = result[name];
    let after = "00000000-0000-0000-0000-000000000000";
    for (;;) {
      const rows = await withTenant(db, tenantId, async (tx) => {
        const page = await tx
          .select({ id: table.id, phone: table.phone })
          .from(table)
          .where(and(eq(table.tenantId, tenantId), gt(table.id, after), ne(table.phone, ""), notLike(table.phone, "+%")))
          .orderBy(asc(table.id))
          .limit(BATCH);
        for (const row of page) {
          const next = clearE164(row.phone, country);
          if (!next) {
            counts.left++;
            continue;
          }
          if (name === "customers") {
            const [other] = await tx
              .select({ id: schema.customers.id })
              .from(schema.customers)
              .where(and(eq(schema.customers.tenantId, tenantId), ne(schema.customers.id, row.id), inArray(schema.customers.phone, phoneVariants(next, country))))
              .limit(1);
            // Two records with one number is ambiguous (which one is the shopper?), so both are left as they are.
            if (other) {
              counts.conflicts++;
              continue;
            }
          }
          counts.changed++;
          // Only the number changes: updated_at and everything else stay as they were.
          if (apply) await tx.update(table).set({ phone: next }).where(and(eq(table.tenantId, tenantId), eq(table.id, row.id)));
        }
        return page;
      });
      const last = rows.at(-1);
      if (!last || rows.length < BATCH) break;
      after = last.id;
    }
  }

  const total = result.customers.changed + result.addresses.changed + result.orders.changed;
  if (apply && total > 0) {
    await withTenant(db, tenantId, (tx) =>
      tx.insert(schema.auditLogs).values({
        tenantId,
        actorType: "system",
        action: "phones.country_code_added",
        targetType: "tenant",
        targetId: tenantId,
        diff: { country, customers: result.customers, addresses: result.addresses, orders: result.orders },
      }),
    );
  }
  return result;
}
