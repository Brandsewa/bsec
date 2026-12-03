/** Super Admin search on real Postgres, as app_platform: roles, the store-only boundary, escaping and list filters. */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { PLATFORM_SEARCH_TYPES, type PlatformSearchType } from "@bs/contracts";
import { createRuntime, listPlatformDomains, listPlatformSignups, provisionTenant, searchPlatformRecords, RateLimitExceededError, type Runtime } from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let support: string;
let admin: string;
let tenantId: string;
let slug: string;
const rand = Math.random().toString(36).slice(2, 8);
const ALL: PlatformSearchType[] = [...PLATFORM_SEARCH_TYPES];

async function staff(role: string, name: string): Promise<string> {
  const [user] = await rt._db.db.insert(schema.users).values({ email: `${role}-${rand}@platform.test`, name }).returning({ id: schema.users.id });
  await rt._db.db.insert(schema.platformStaff).values({ userId: user!.id, role });
  return user!.id;
}

const find = async (userId: string, q: string, types = ALL) => (await searchPlatformRecords(rt, userId, { q, types, limit: 10 })).groups;
const group = async (userId: string, q: string, type: PlatformSearchType) => (await find(userId, q, [type]))[0]?.items ?? [];

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  slug = `quartz-${rand}`;
  const t = await provisionTenant(rt, { storeName: `Quartz Traders ${rand}`, slug, owner: { email: `owner-${rand}@quartz.test`, name: "Quartz Owner" }, planCode: "starter", source: "platform_admin" });
  tenantId = t.tenantId;
  support = await staff("platform_support", "Sam Support");
  admin = await staff("platform_admin", "Ada Admin");
  await rt._db.db.insert(schema.signupLeads).values({ email: `lead-${rand}@x.test`, name: "Lead Person", businessName: "100% Pure" });
  await rt._db.db.insert(schema.signupLeads).values({ email: `lead2-${rand}@x.test`, name: "Other", businessName: "100X Pure" });
}, 300_000);

describe("searchPlatformRecords", () => {
  it("runs every type's query against the real schema", async () => {
    await expect(find(admin, "zz-no-such-thing")).resolves.toEqual([]);
  });

  it("finds a store by name, slug, id, owner and hostname", async () => {
    const [host] = (await listPlatformDomains(rt, { search: slug })).map((d) => d.hostname);
    for (const q of [`Quartz Traders ${rand}`, slug, tenantId, `owner-${rand}@quartz.test`, host!]) {
      expect((await group(support, q, "tenant")).map((i) => i.id)).toContain(tenantId);
    }
    expect(await group(support, host!, "domain")).toMatchObject([{ tenantId, exact: true }]);
  });

  it("lists stores only, never the platform's own site tenant", async () => {
    const rows = await rt._db.db.execute<{ id: string }>(sql`SELECT id::text FROM tenants WHERE kind <> 'store'`);
    for (const row of rows.rows) expect(await group(admin, row.id, "tenant")).toEqual([]);
  });

  it("hides staff from support and refuses anyone who is not staff", async () => {
    expect(await group(admin, "Sam Support", "staff")).toHaveLength(1);
    await expect(find(support, "Sam Support", ["staff"])).rejects.toThrow(/Forbidden/);
    expect((await find(support, "Sam Support")).map((g) => g.type)).not.toContain("staff");
    // A store owner is a user but not platform staff.
    expect(await group(admin, "Quartz Owner", "staff")).toEqual([]);
    await expect(find("00000000-0000-7000-8000-000000000000", "quartz")).rejects.toThrow(/Forbidden/);
  });

  it("treats % literally, in the palette and in the list it links to", async () => {
    expect((await group(support, "100%", "signup")).map((i) => i.title)).toEqual(["100% Pure"]);
    expect((await listPlatformSignups(rt, { search: "100%" })).map((s) => s.businessName)).toEqual(["100% Pure"]);
    expect(await listPlatformSignups(rt, { search: `lead-${rand}`, limit: 1 })).toHaveLength(1);
  });

  it("reads no shopper, catalog or content table", () => {
    const source = readFileSync(new URL("../src/platform/search.ts", import.meta.url), "utf8");
    for (const table of ["orders", "customers", "products", "variants", "carts", "pages", "blog_posts", "media", "reviews", "payment_intents", "tenant_notes", "platform_audit_logs"]) {
      expect(source).not.toMatch(new RegExp(`(FROM|JOIN|sql\`)\\s*${table}\\b`, "i"));
    }
  });

  it("limits one staff member's searches per minute", async () => {
    await rt._db.db.execute(sql`UPDATE rate_limit_counters SET count = 240 WHERE key = ${`search:platform:${support}`}`);
    await expect(find(support, "quartz")).rejects.toBeInstanceOf(RateLimitExceededError);
    await expect(find(admin, "quartz")).resolves.toBeDefined();
  });
});
