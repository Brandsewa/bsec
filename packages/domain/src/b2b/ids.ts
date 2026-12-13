import { sql } from "drizzle-orm";
import { allocateSequenceNumber } from "../orders/sequences.ts";
import { must, type Tx } from "./common.ts";

/** Readable ids: numbered per store from the sequence table, so a deleted record's number is never issued again. */
export const B2B_IDS = {
  company: { table: "b2b_companies", column: "code", kind: "b2b_company", prefix: "BCCID-", padding: 4 },
  priceList: { table: "price_lists", column: "code", kind: "price_list", prefix: "BCPL-", padding: 4 },
  orderEntry: { table: "b2b_orders", column: "entry_no", kind: "b2b_entry", prefix: "BCTX-", padding: 6 },
  paymentEntry: { table: "b2b_payments", column: "entry_no", kind: "b2b_entry", prefix: "BCTX-", padding: 6 },
  claimEntry: { table: "b2b_claims", column: "entry_no", kind: "b2b_entry", prefix: "BCTX-", padding: 6 },
} as const;

/** Gives one row its id, once. If another request got there first, returns the id it has. */
export async function assignId(tx: Tx, tenantId: string, which: keyof typeof B2B_IDS, rowId: string): Promise<string> {
  const d = B2B_IDS[which];
  const table = sql.identifier(d.table);
  const column = sql.identifier(d.column);
  const next = await allocateSequenceNumber(tx, tenantId, d.kind, "", { defaultPrefix: d.prefix, defaultPadding: d.padding });
  const set = await tx.execute<{ v: string }>(sql`update ${table} set ${column} = ${next.formatted} where tenant_id = ${tenantId} and id = ${rowId} and ${column} is null returning ${column} as v`);
  if (set.rows[0]) return set.rows[0].v;
  const kept = await tx.execute<{ v: string }>(sql`select ${column} as v from ${table} where tenant_id = ${tenantId} and id = ${rowId}`);
  return must(kept.rows[0]).v;
}

/** Numbers companies or price lists that have no id yet (those made before ids existed), oldest first. */
export async function ensureIds(tx: Tx, tenantId: string, which: "company" | "priceList"): Promise<void> {
  const d = B2B_IDS[which];
  const missing = await tx.execute<{ id: string }>(
    sql`select id from ${sql.identifier(d.table)} where tenant_id = ${tenantId} and ${sql.identifier(d.column)} is null order by created_at, name, id for update`,
  );
  for (const row of missing.rows) await assignId(tx, tenantId, which, row.id);
}
