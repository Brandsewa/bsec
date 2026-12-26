import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { schema } from "@bs/db";
import { CHANGELOG_AREAS, CHANGELOG_LABELS, ChangelogEntryInput, type ChangelogArea, type ChangelogEntry, type ChangelogLabel, type WhatsNew } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";
import { getPlatformSiteId } from "../platform/platform-site.ts";
import { resolveMediaUrlById } from "../media-services.ts";

/**
 * The merchant changelog (ADR-076): platform-wide entries written by staff, read by the public changelog site and the
 * "What's new" panel. One visibility rule everywhere: published, with a date that has passed. A scheduled entry appears at its
 * minute without any job.
 */

const t = schema.changelogEntries;
const visible: SQL = sql`(${t.status} = 'published' and ${t.publishedAt} <= now())`;

type Row = typeof t.$inferSelect;

const stateOf = (r: Row, now = Date.now()): ChangelogEntry["state"] => (r.status !== "published" ? "draft" : r.publishedAt && r.publishedAt.getTime() > now ? "scheduled" : "published");

/** Pictures live in the platform website's media library (ADR-042), so they are uploaded with the same screens. */
async function imageUrls(rt: Runtime, rows: Row[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const ids = [...new Set(rows.flatMap((r) => (r.imageMediaId ? [r.imageMediaId] : [])))];
  if (ids.length === 0) return urls;
  const siteId = await getPlatformSiteId(rt._db.db);
  if (!siteId) return urls;
  for (const id of ids) {
    const url = await resolveMediaUrlById(rt, siteId, id).catch(() => undefined);
    if (url) urls.set(id, url);
  }
  return urls;
}

function toEntry(r: Row, urls: Map<string, string>): ChangelogEntry {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    body: r.body,
    label: r.label as ChangelogLabel,
    area: r.area as ChangelogArea,
    tryPath: r.tryPath,
    imageMediaId: r.imageMediaId,
    imageAlt: r.imageAlt,
    imageUrl: r.imageMediaId ? (urls.get(r.imageMediaId) ?? null) : null,
    state: stateOf(r),
    publishedAt: r.publishedAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

// ---- Super Admin --------------------------------------------------------------------------------------------------------

async function editor(rt: Runtime, userId: string) {
  const staff = await assertPlatformStaff(rt, userId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_admin", "editing the changelog");
}

export async function listChangelogForStaff(rt: Runtime, userId: string): Promise<ChangelogEntry[]> {
  // Unpublished drafts are in this list, so it is for the people who write them.
  await editor(rt, userId);
  const rows = await rt._db.db.select().from(t).orderBy(sql`${t.publishedAt} DESC NULLS FIRST`, desc(t.createdAt)).limit(500);
  const urls = await imageUrls(rt, rows);
  return rows.map((r) => toEntry(r, urls));
}

const slugify = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "update";

function values(input: ChangelogEntryInput) {
  const v = ChangelogEntryInput.parse(input);
  return { title: v.title, summary: v.summary, body: v.body, label: v.label, area: v.area, tryPath: v.tryPath, imageMediaId: v.imageMediaId, imageAlt: v.imageAlt };
}

export async function createChangelogEntry(rt: Runtime, userId: string, input: ChangelogEntryInput, meta?: AuditMeta): Promise<{ id: string }> {
  await editor(rt, userId);
  const v = values(input);
  return rt._db.db.transaction(async (tx) => {
    const base = slugify(v.title);
    let slug = base;
    for (let n = 2; (await tx.select({ id: t.id }).from(t).where(eq(t.slug, slug)).limit(1)).length > 0; n++) slug = `${base}-${n}`;
    const [row] = await tx.insert(t).values({ ...v, slug, createdBy: userId }).returning({ id: t.id });
    if (!row) throw new Error("The entry could not be saved");
    await writePlatformAudit(tx, userId, "changelog.created", "changelog_entry", row.id, null, { title: v.title }, meta);
    return { id: row.id };
  });
}

async function change(rt: Runtime, userId: string, id: string, action: string, meta: AuditMeta | undefined, set: (row: Row) => Partial<typeof t.$inferInsert> | "delete"): Promise<{ ok: true }> {
  await editor(rt, userId);
  return rt._db.db.transaction(async (tx) => {
    const [row] = await tx.select().from(t).where(eq(t.id, id)).for("update").limit(1);
    if (!row) throw new Error("Not Found: changelog entry");
    const next = set(row);
    if (next === "delete") await tx.delete(t).where(eq(t.id, id));
    else await tx.update(t).set({ ...next, updatedAt: new Date() }).where(eq(t.id, id));
    await writePlatformAudit(tx, userId, `changelog.${action}`, "changelog_entry", id, null, { title: row.title, ...(next !== "delete" && next.publishedAt ? { publishedAt: next.publishedAt.toISOString() } : {}) }, meta);
    return { ok: true as const };
  });
}

export const updateChangelogEntry = (rt: Runtime, userId: string, input: ChangelogEntryInput & { id: string }, meta?: AuditMeta) => {
  const v = values(input);
  return change(rt, userId, input.id, "updated", meta, () => v);
};

export const publishChangelogEntry = (rt: Runtime, userId: string, input: { id: string; publishAt?: string | undefined }, meta?: AuditMeta) =>
  change(rt, userId, input.id, "published", meta, () => ({ status: "published", publishedAt: input.publishAt ? new Date(input.publishAt) : new Date() }));

export const unpublishChangelogEntry = (rt: Runtime, userId: string, id: string, meta?: AuditMeta) => change(rt, userId, id, "unpublished", meta, () => ({ status: "draft", publishedAt: null }));

export const deleteChangelogEntry = (rt: Runtime, userId: string, id: string, meta?: AuditMeta) => change(rt, userId, id, "deleted", meta, () => "delete");

// ---- Public site and "What's new" ----------------------------------------------------------------------------------------

export interface ChangelogFilter {
  q?: string | undefined;
  label?: string | undefined;
  area?: string | undefined;
  /** "YYYY-MM" in India time. */
  month?: string | undefined;
  page?: number | undefined;
}

export const CHANGELOG_PAGE_SIZE = 20;
const monthOf = sql<string>`to_char(${t.publishedAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')`;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function listPublicChangelog(rt: Runtime, filter: ChangelogFilter = {}) {
  const db = rt._db.db;
  const q = filter.q?.trim().slice(0, 100);
  const term = q ? `%${likeEscape(q)}%` : null;
  const where = and(
    visible,
    CHANGELOG_LABELS.includes(filter.label as ChangelogLabel) ? eq(t.label, filter.label as string) : undefined,
    CHANGELOG_AREAS.includes(filter.area as ChangelogArea) ? eq(t.area, filter.area as string) : undefined,
    filter.month && /^\d{4}-\d{2}$/.test(filter.month) ? sql`${monthOf} = ${filter.month}` : undefined,
    term ? sql`(${t.title} ILIKE ${term} OR ${t.summary} ILIKE ${term} OR ${t.body} ILIKE ${term})` : undefined,
  );
  const page = Math.max(1, Math.floor(filter.page ?? 1) || 1);
  const rows = await db.select().from(t).where(where).orderBy(desc(t.publishedAt), desc(t.id)).limit(CHANGELOG_PAGE_SIZE + 1).offset((page - 1) * CHANGELOG_PAGE_SIZE);
  const shown = rows.slice(0, CHANGELOG_PAGE_SIZE);
  const urls = await imageUrls(rt, shown);
  return { entries: shown.map((r) => toEntry(r, urls)), page, hasMore: rows.length > CHANGELOG_PAGE_SIZE };
}

/** What the side navigation offers: the months, labels and areas that have at least one visible entry. */
export async function getChangelogFacets(rt: Runtime) {
  const db = rt._db.db;
  const rows = await db.select({ month: monthOf, label: t.label, area: t.area }).from(t).where(visible);
  const uniq = <T>(list: T[]) => [...new Set(list)];
  return {
    months: uniq(rows.map((r) => r.month)).sort().reverse(),
    labels: CHANGELOG_LABELS.filter((l) => rows.some((r) => r.label === l)),
    areas: CHANGELOG_AREAS.filter((a) => rows.some((r) => r.area === a)),
  };
}

export async function getPublicChangelogEntry(rt: Runtime, slug: string): Promise<ChangelogEntry | null> {
  const [row] = await rt._db.db.select().from(t).where(and(visible, eq(t.slug, slug))).limit(1);
  return row ? toEntry(row, await imageUrls(rt, [row])) : null;
}

/** The changelog site's address: its own host once configured, otherwise the /changelog path. */
export function changelogSiteUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.CHANGELOG_URL?.trim()) return env.CHANGELOG_URL.trim().replace(/\/+$/, "");
  const root = env.PLATFORM_DOMAIN?.trim() || "bcom.si";
  if (root.includes("localhost") || root.includes("127.0.0.1")) return "http://localhost:3000/changelog";
  // Until the changelog host is set up, the path on the platform's own site always works.
  return env.CHANGELOG_HOST?.trim() ? `https://${env.CHANGELOG_HOST.trim()}` : `https://${root}/changelog`;
}

/** The latest entries and whether this person has seen them. Read state is per user, across all their stores. */
export async function getWhatsNew(rt: Runtime, userId: string): Promise<WhatsNew> {
  const db = rt._db.db;
  const rows = await db.select().from(t).where(visible).orderBy(desc(t.publishedAt), desc(t.id)).limit(5);
  const [seen] = await db.select({ seenAt: schema.changelogReads.seenAt }).from(schema.changelogReads).where(eq(schema.changelogReads.userId, userId)).limit(1);
  const site = changelogSiteUrl();
  const newest = rows[0]?.publishedAt;
  return {
    unread: Boolean(newest && (!seen || newest > seen.seenAt)),
    siteUrl: site,
    entries: rows.map((r) => ({
      slug: r.slug,
      title: r.title,
      summary: r.summary,
      label: r.label as ChangelogLabel,
      area: r.area as ChangelogArea,
      publishedAt: (r.publishedAt ?? r.createdAt).toISOString(),
      tryPath: r.tryPath,
      url: `${site}/${r.slug}`,
    })),
  };
}

export async function markWhatsNewSeen(rt: Runtime, userId: string): Promise<{ ok: true }> {
  await rt._db.db
    .insert(schema.changelogReads)
    .values({ userId })
    .onConflictDoUpdate({ target: schema.changelogReads.userId, set: { seenAt: sql`now()` } });
  return { ok: true };
}
