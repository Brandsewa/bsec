import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { parseChangelogBody, type ChangelogEntryInput } from "@bs/contracts";
import {
  createChangelogEntry,
  createRuntime,
  deleteChangelogEntry,
  getChangelogFacets,
  getPublicChangelogEntry,
  getWhatsNew,
  listChangelogForStaff,
  listPublicChangelog,
  markWhatsNewSeen,
  publishChangelogEntry,
  unpublishChangelogEntry,
  updateChangelogEntry,
  type Runtime,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime; // platform (app_platform)
let web: Runtime; // web (app_rw)
let admin: string;
let support: string;
const run = Date.now().toString(36);
const made: string[] = [];

const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error & { cause?: Error }) => e))?.message ?? "";
const input = (over: Partial<ChangelogEntryInput> = {}): ChangelogEntryInput => ({
  title: `Zebra ${run} update`,
  summary: "Something changed for stores.",
  body: "## Details\n- one\n- two\n\nA paragraph.",
  label: "new",
  area: "orders",
  tryPath: "/orders",
  imageMediaId: null,
  imageAlt: null,
  ...over,
});
const make = async (over: Partial<ChangelogEntryInput> = {}) => {
  const { id } = await createChangelogEntry(rt, admin, input(over));
  made.push(id);
  return id;
};
const entryOf = async (id: string) => (await listChangelogForStaff(rt, admin)).find((e) => e.id === id)!;
const publicTitles = async () => (await listPublicChangelog(web, { q: `zebra ${run}` })).entries.map((e) => e.title);
const user = async (name: string) => (await rt._db.db.insert(schema.users).values({ email: `${name}-${run}@cl.test`, name }).returning({ id: schema.users.id }))[0]!.id;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  admin = (await seedPlatformStaff(rt._db.db, { email: `cl-admin-${run}@platform.test`, role: "platform_admin" })).userId;
  support = (await seedPlatformStaff(rt._db.db, { email: `cl-support-${run}@platform.test`, role: "platform_support" })).userId;
}, 180_000);

afterAll(async () => {
  if (made.length) await rt._db.db.delete(schema.changelogEntries).where(inArray(schema.changelogEntries.id, made));
  await rt?.close();
  await web?.close();
  await env?.stop();
});

describe("the body is structured text", () => {
  it("parses headings, lists and paragraphs, and leaves markup as text", () => {
    expect(parseChangelogBody("## A\r\n\r\n- x\r\n- y\r\n\r\nline one\r\nline two")).toEqual([
      { type: "heading", text: "A" },
      { type: "list", items: ["x", "y"] },
      { type: "paragraph", text: "line one line two" },
    ]);
    expect(parseChangelogBody("<script>alert(1)</script>")).toEqual([{ type: "paragraph", text: "<script>alert(1)</script>" }]);
  });
});

describe("drafts, scheduling and publishing", () => {
  it("shows an entry to the public only once published and due", async () => {
    const id = await make();
    expect((await entryOf(id)).state).toBe("draft");
    expect(await publicTitles()).toEqual([]);

    await publishChangelogEntry(rt, admin, { id, publishAt: new Date(Date.now() + 3600_000).toISOString() });
    expect((await entryOf(id)).state).toBe("scheduled");
    expect(await publicTitles()).toEqual([]);
    const slug = (await entryOf(id)).slug;
    expect(await getPublicChangelogEntry(web, slug)).toBeNull();

    await publishChangelogEntry(rt, admin, { id });
    expect(await publicTitles()).toEqual([`Zebra ${run} update`]);
    expect((await getPublicChangelogEntry(web, slug))?.tryPath).toBe("/orders");
    expect((await getChangelogFacets(web)).areas).toContain("orders");

    await unpublishChangelogEntry(rt, admin, id);
    expect(await publicTitles()).toEqual([]);
  });

  it("keeps slugs unique, rejects links that leave the admin and writes the audit log", async () => {
    const a = await make({ title: `Same ${run}` });
    const b = await make({ title: `Same ${run}` });
    expect((await entryOf(b)).slug).toBe(`${(await entryOf(a)).slug}-2`);
    for (const tryPath of ["//evil.example", "https://evil.example", "orders"]) {
      expect(await errorOf(createChangelogEntry(rt, admin, input({ tryPath })))).not.toBe("");
    }
    await updateChangelogEntry(rt, admin, { id: a, ...input({ title: `Renamed ${run}` }) });
    await deleteChangelogEntry(rt, admin, b);
    const actions = (await rt._db.db.select().from(schema.platformAuditLogs).where(inArray(schema.platformAuditLogs.targetId, [a, b]))).map((l) => l.action);
    expect(actions.sort()).toEqual(["changelog.created", "changelog.created", "changelog.deleted", "changelog.updated"]);
  });

  it("lets only platform admins write, and the web app only read", async () => {
    const id = await make();
    expect(await errorOf(listChangelogForStaff(rt, support))).toMatch(/Forbidden|requires/i);
    expect(await errorOf(createChangelogEntry(rt, support, input()))).toMatch(/Forbidden|requires/i);
    expect(await errorOf(publishChangelogEntry(rt, support, { id }))).toMatch(/Forbidden|requires/i);
    await expect(web._db.db.update(schema.changelogEntries).set({ status: "published", publishedAt: new Date() }).where(eq(schema.changelogEntries.id, id))).rejects.toThrow();
    await expect(web._db.db.insert(schema.changelogEntries).values({ slug: `x-${run}`, title: "x", summary: "x", label: "new", area: "orders" })).rejects.toThrow();
  });
});

describe("what's new", () => {
  it("shows a dot until this person has opened it, per person", async () => {
    const first = await user("reader");
    const second = await user("other");
    const id = await make({ title: `Zebra ${run} news` });
    await publishChangelogEntry(rt, admin, { id });

    expect((await getWhatsNew(web, first)).unread).toBe(true);
    await markWhatsNewSeen(web, first);
    expect((await getWhatsNew(web, first)).unread).toBe(false);
    expect((await getWhatsNew(web, second)).unread).toBe(true);

    await rt._db.db.execute(sql`UPDATE changelog_reads SET seen_at = now() - interval '1 day' WHERE user_id = ${first}`);
    expect((await getWhatsNew(web, first)).unread).toBe(true);
    await markWhatsNewSeen(web, first);
    expect((await getWhatsNew(web, first)).unread).toBe(false);
  });
});

describe("the seed", () => {
  it("adds drafts only, never published", async () => {
    const rows = await rt._db.db.select().from(schema.changelogEntries);
    const seeded = rows.filter((r) => r.createdBy === null && !made.includes(r.id));
    expect(seeded.length).toBeGreaterThanOrEqual(10);
    expect(seeded.every((r) => r.status === "draft" && r.publishedAt === null)).toBe(true);
  });
});
