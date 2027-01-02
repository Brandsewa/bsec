/**
 * Puts one store's rows back from a scratch copy of the database (a point-in-time restore), without touching any other
 * store (infra/runbooks/TENANT-RESTORE.md). The table list is read from the database, so a new store table is covered
 * without a change here.
 *
 * The whole change is one transaction on the live database. It commits only with `apply`, and only after every foreign
 * key of the store's rows holds and every restored row reads back the same as in the copy.
 */
import pg from "pg";

/** Row-level-security tables that still describe the platform's dealings with the store, so the live rows stay. */
const KEPT_RLS_TABLES = ["audit_logs", "plan_change_requests", "tenant_feature_overrides"];
const BATCH = 500;

export interface TableReport {
  table: string;
  /** Rows on the live database before the restore, and in the copy. */
  live: number;
  backup: number;
  /** Live rows the copy does not have (removed by the restore), copy rows the live database lost, and rows that differ. */
  removed: number;
  returned: number;
  changed: number;
}

export interface RestoreResult {
  applied: boolean;
  /** Tables that differ. Identical tables are left out. */
  tables: TableReport[];
  restoredTables: number;
  keptTables: string[];
  /** Foreign keys that would not hold. Only a dry run returns any: a real run refuses. */
  broken: string[];
}

interface Table {
  name: string;
  /** Row-level security on means a store table; off means a platform record about the store. */
  rls: boolean;
  columns: string[];
  key: string[];
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function tenantTables(db: pg.Client): Promise<Table[]> {
  const { rows } = await db.query<{ name: string; rls: boolean; columns: string[]; key: string[] | null }>(`
    SELECT c.relname AS name, c.relrowsecurity AS rls,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
            AND a.attgenerated = '' ORDER BY a.attnum) AS columns,
      (SELECT ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY u(n, i)
              JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = u.n ORDER BY u.i)
         FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p') AS key
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
    ORDER BY c.relname`);
  return rows.map((r) => ({ name: r.name, rls: r.rls, columns: r.columns, key: r.key ?? [] }));
}

async function migrations(db: pg.Client): Promise<string> {
  const { rows } = await db.query<{ hash: string }>(`SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id`);
  return rows.map((r) => r.hash).join(",");
}

/** Primary key (or, without one, the whole row) to a hash of the row. */
async function fingerprint(db: pg.Client, t: Table, tenantId: string): Promise<Map<string, string>> {
  const row = `md5(ROW(${t.columns.map((c) => `t.${q(c)}`).join(",")})::text)`;
  const key = t.key.length ? `ROW(${t.key.map((c) => `t.${q(c)}`).join(",")})::text` : row;
  const { rows } = await db.query<{ k: string; h: string }>(`SELECT ${key} AS k, ${row} AS h FROM ${q(t.name)} t WHERE t.tenant_id = $1`, [tenantId]);
  return new Map(rows.map((r) => [r.k, r.h]));
}

function compare(table: string, live: Map<string, string>, backup: Map<string, string>): TableReport {
  let removed = 0;
  let changed = 0;
  let returned = 0;
  for (const [k, h] of live) {
    const other = backup.get(k);
    if (other === undefined) removed++;
    else if (other !== h) changed++;
  }
  for (const k of backup.keys()) if (!live.has(k)) returned++;
  return { table, live: live.size, backup: backup.size, removed, returned, changed };
}

/** Rows travel as JSON text, never through JavaScript values, so large numbers and timestamps keep every digit. */
async function copyRows(from: pg.Client, to: pg.Client, t: Table, tenantId: string): Promise<void> {
  const columns = t.columns.map(q).join(",");
  await from.query(`DECLARE restore_cursor NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS row FROM ${q(t.name)} t WHERE t.tenant_id = '${tenantId}'`);
  for (;;) {
    const { rows } = await from.query<{ row: string }>(`FETCH ${BATCH} FROM restore_cursor`);
    if (!rows.length) break;
    await to.query(`INSERT INTO ${q(t.name)} (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::${q(t.name)}, $1::jsonb)`, [
      `[${rows.map((r) => r.row).join(",")}]`,
    ]);
  }
  await from.query("CLOSE restore_cursor");
}

/** Foreign-key checks are off while rows are replaced, so every key from a store's row is checked here, before commit. */
async function brokenReferences(db: pg.Client, tenantId: string): Promise<string[]> {
  const { rows: keys } = await db.query<{ name: string; child: string; parent: string; child_columns: string[]; parent_columns: string[] }>(`
    SELECT k.conname AS name, c.relname AS child, p.relname AS parent,
      ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY u(n, i) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = u.n ORDER BY u.i) AS child_columns,
      ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY u(n, i) JOIN pg_attribute a ON a.attrelid = p.oid AND a.attnum = u.n ORDER BY u.i) AS parent_columns
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE k.contype = 'f' AND n.nspname = 'public'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)`);
  const broken: string[] = [];
  for (const k of keys) {
    const filled = k.child_columns.map((c) => `c.${q(c)} IS NOT NULL`).join(" AND ");
    const match = k.parent_columns.map((c, i) => `p.${q(c)} = c.${q(String(k.child_columns[i]))}`).join(" AND ");
    const { rows } = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${q(k.child)} c WHERE c.tenant_id = $1 AND ${filled} AND NOT EXISTS (SELECT 1 FROM ${q(k.parent)} p WHERE ${match})`,
      [tenantId],
    );
    const count = Number(rows[0]?.n);
    if (count) broken.push(`${k.child} -> ${k.parent} (${k.name}): ${count} row(s)`);
  }
  return broken;
}

export async function restoreTenant(opts: {
  /** The scratch copy, restored to the moment before the damage. Only read. */
  sourceUrl: string;
  /** The live database. Needs a superuser, to switch foreign-key triggers off inside the transaction. */
  targetUrl: string;
  tenantId: string;
  /** False rehearses the whole restore, checks included, and rolls it back. */
  apply: boolean;
}): Promise<RestoreResult> {
  const { tenantId, apply } = opts;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) throw new Error("The store id must be a UUID");
  const source = new pg.Client({ connectionString: opts.sourceUrl });
  const target = new pg.Client({ connectionString: opts.targetUrl });
  await source.connect();
  try {
    await target.connect();
    // The same settings on both sides, so equal rows give equal text.
    for (const db of [source, target]) await db.query("SET timezone = 'UTC'; SET datestyle = 'ISO'; SET extra_float_digits = 3");
    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await target.query("BEGIN");
    await target.query("SET LOCAL lock_timeout = '30s'");

    if ((await migrations(source)) !== (await migrations(target))) {
      throw new Error("The copy and the live database have different migrations. Migrate the copy with the live release first.");
    }
    for (const [db, side] of [
      [source, "the copy"],
      [target, "the live database"],
    ] as const) {
      const { rows } = await db.query<{ status: string }>("SELECT status FROM tenants WHERE id = $1", [tenantId]);
      if (!rows[0]) throw new Error(`Store ${tenantId} is not in ${side}`);
      if (apply && db === target && rows[0].status !== "suspended") {
        throw new Error("Suspend the store first (Super Admin), so nothing writes to it during the restore");
      }
    }

    const all = await tenantTables(target);
    const restore = all.filter((t) => t.rls && !KEPT_RLS_TABLES.includes(t.name));
    const keptTables = all.filter((t) => !restore.includes(t)).map((t) => t.name);

    const before: TableReport[] = [];
    const wanted = new Map<string, Map<string, string>>();
    for (const t of restore) {
      const backup = await fingerprint(source, t, tenantId);
      wanted.set(t.name, backup);
      before.push(compare(t.name, await fingerprint(target, t, tenantId), backup));
    }
    const differing = before.filter((r) => r.removed || r.returned || r.changed);

    // Only tables that differ are rewritten; the rest are already what the copy holds.
    const rewrite = restore.filter((t) => differing.some((r) => r.table === t.name));
    await target.query("SET LOCAL session_replication_role = 'replica'");
    for (const t of rewrite) await target.query(`DELETE FROM ${q(t.name)} WHERE tenant_id = $1`, [tenantId]);
    for (const t of rewrite) await copyRows(source, target, t, tenantId);

    for (const t of rewrite) {
      const result = compare(t.name, await fingerprint(target, t, tenantId), wanted.get(t.name) ?? new Map());
      if (result.removed || result.returned || result.changed) throw new Error(`${t.name} does not match the copy after the restore`);
    }
    const broken = await brokenReferences(target, tenantId);
    if (apply && broken.length) throw new Error(`The restore would leave broken references, nothing was changed:\n${broken.join("\n")}`);

    await target.query(apply ? "COMMIT" : "ROLLBACK");
    return { applied: apply, tables: differing, restoredTables: restore.length, keptTables, broken };
  } finally {
    // Closing a connection rolls back whatever it had not committed.
    await Promise.allSettled([source.end(), target.end()]);
  }
}
