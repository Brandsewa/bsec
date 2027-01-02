/**
 * One store is put back from a copy of the database; the other store and the platform's records stay as they are
 * (infra/runbooks/TENANT-RESTORE.md, docs/ISSUE-LOG.md F14).
 */
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "../test-support/test-env.ts";
import { restoreTenant } from "../src/scripts/tenant-restore.ts";

const A = "00000000-0000-7000-8000-00000000e0a1";
const B = "00000000-0000-7000-8000-00000000e0b2";
// A member of store A whose account is removed later: the copy still has the membership.
const USER = "00000000-0000-7000-8000-00000000e0c3";
const ADD_USER = "INSERT INTO users (id, email, name) VALUES ($1, 'member@restore.test', 'Member')";

let env: TestDb;
let copyName: string;
let copyUrl: string;

const withDb = (db: string) => {
  const u = new URL(env.superUrl);
  u.pathname = `/${db}`;
  return u.toString();
};

async function query<T extends pg.QueryResultRow>(url: string, text: string, values: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(text, values)).rows;
  } finally {
    await client.end();
  }
}

const live = <T extends pg.QueryResultRow>(text: string, values?: unknown[]) => query<T>(env.superUrl, text, values);
const products = (tenant: string) => live<{ slug: string; title: string }>("SELECT slug, title FROM products WHERE tenant_id = $1 ORDER BY slug", [tenant]);

beforeAll(async () => {
  env = await startTestDb({ ownDatabase: true });
  for (const [id, slug] of [
    [A, "restore-a"],
    [B, "restore-b"],
  ] as const) {
    await live("INSERT INTO tenants (id, slug, name) VALUES ($1, $2, $3)", [id, slug, slug]);
    await live("INSERT INTO products (tenant_id, slug, title) VALUES ($1, 'tea', 'Tea'), ($1, 'cup', 'Cup')", [id]);
    await live(
      "INSERT INTO variants (tenant_id, product_id, sku, title, price) SELECT tenant_id, id, slug || '-1', title, 9007199254740993 FROM products WHERE tenant_id = $1",
      [id],
    );
    await live("INSERT INTO audit_logs (tenant_id, actor_type, action, target_type, target_id) VALUES ($1, 'system', 'before.backup', 'store', 'x')", [id]);
  }
  await live(ADD_USER, [USER]);
  await live("INSERT INTO roles (tenant_id, name) VALUES ($1, 'helper')", [A]);
  await live("INSERT INTO memberships (tenant_id, user_id, role_id) SELECT tenant_id, $2, id FROM roles WHERE tenant_id = $1", [A, USER]);

  // The copy: the database as it was before the damage.
  copyName = `copy_${randomBytes(6).toString("hex")}`;
  const own = new URL(env.superUrl).pathname.slice(1);
  const server = withDb("postgres");
  await query(server, `CREATE DATABASE ${copyName} TEMPLATE ${own}`);
  copyUrl = withDb(copyName);

  // The damage to store A, and later work by store B that must survive.
  await live("DELETE FROM users WHERE id = $1", [USER]);
  await live("DELETE FROM variants WHERE tenant_id = $1", [A]);
  await live("DELETE FROM products WHERE tenant_id = $1 AND slug = 'cup'", [A]);
  await live("UPDATE products SET title = 'Broken' WHERE tenant_id = $1", [A]);
  await live("INSERT INTO products (tenant_id, slug, title) VALUES ($1, 'junk', 'Junk')", [A]);
  await live("INSERT INTO products (tenant_id, slug, title) VALUES ($1, 'new', 'New')", [B]);
  await live("INSERT INTO audit_logs (tenant_id, actor_type, action, target_type, target_id) VALUES ($1, 'system', 'after.backup', 'store', 'x')", [A]);
});

afterAll(async () => {
  if (copyName) await query(withDb("postgres"), `DROP DATABASE IF EXISTS ${copyName} WITH (FORCE)`);
  await env?.stop();
});

const run = (apply: boolean) => restoreTenant({ sourceUrl: copyUrl, targetUrl: env.superUrl, tenantId: A, apply });

describe("one-store restore", () => {
  it("a dry run reports what would change and changes nothing", async () => {
    const result = await run(false);
    expect(result.applied).toBe(false);
    expect(result.restoredTables).toBeGreaterThan(100);
    expect(result.tables.find((t) => t.table === "products")).toMatchObject({ removed: 1, returned: 1, changed: 1 });
    expect(result.tables.find((t) => t.table === "variants")).toMatchObject({ returned: 2 });
    expect(result.keptTables).toContain("audit_logs");
    expect(result.broken.join()).toMatch(/memberships -> users/);
    expect((await products(A)).map((p) => p.title)).toEqual(["Junk", "Broken"]);
  });

  it("refuses to apply while the store can still be written to", async () => {
    await expect(run(true)).rejects.toThrow(/Suspend the store/);
  });

  it("changes nothing when a restored row would point at something that no longer exists", async () => {
    await live("UPDATE tenants SET status = 'suspended' WHERE id = $1", [A]);
    await expect(run(true)).rejects.toThrow(/memberships -> users/);
    expect((await products(A)).map((p) => p.title)).toEqual(["Junk", "Broken"]);
  });

  it("puts the store back and leaves the other store and the platform's records alone", async () => {
    await live(ADD_USER, [USER]);
    await live("INSERT INTO domains (tenant_id, hostname) VALUES ($1, 'kept.example.test')", [A]);
    await expect(run(true)).resolves.toMatchObject({ applied: true });

    expect(await products(A)).toEqual([
      { slug: "cup", title: "Cup" },
      { slug: "tea", title: "Tea" },
    ]);
    const prices = await live<{ price: string }>("SELECT price::text AS price FROM variants WHERE tenant_id = $1", [A]);
    expect(prices.map((p) => p.price)).toEqual(["9007199254740993", "9007199254740993"]);
    expect((await products(B)).map((p) => p.slug)).toEqual(["cup", "new", "tea"]);
    const logs = await live("SELECT action FROM audit_logs WHERE tenant_id = $1", [A]);
    expect(logs).toHaveLength(2);
    expect(await live("SELECT 1 FROM domains WHERE tenant_id = $1", [A])).toHaveLength(1);
    expect((await run(false)).tables).toEqual([]);
  });
});
