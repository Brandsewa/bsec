import { isDeepStrictEqual } from "node:util";
import { and, desc, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { BlockInstance } from "@bs/blocks";
import type { Runtime } from "../runtime.ts";
import type { syncDocumentMediaUsages } from "../media/document-usages.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { THEME_TOKENS_SOURCE } from "./system-pages.ts";
import { readInstalledTheme, readLiveTheme, saveThemeCopy, templateSnapshot, validBlocks, writeTheme, type ThemeSnapshot } from "./apply.ts";
import { mergeBlocks, mergeSettings } from "./merge.ts";
import { resolvePlatformSiteMedia } from "./block-data.ts";

/**
 * Store-side theme library (M10). The store sees only published platform templates and, when it
 * activates one, receives its own copy: tokens into `themes`, page blocks into `pages` /
 * `page_versions`. After that the store edits only its own rows. Updating to a newer template
 * version carries the store's changes over (`merge.ts`), and the theme as it was is saved as a
 * copy first, so it can be published again.
 */

type Tx = Parameters<typeof syncDocumentMediaUsages>[0];

export interface ThemeLibraryItem {
  code: string;
  name: string;
  description: string | null;
  industry: string;
  features: string[];
  previewImageKey: string | null;
  version: number;
  isCurrent: boolean;
  /** Template version this store last copied, when this is the current theme. */
  installedVersion: number | null;
  updateAvailable: boolean;
}

export async function listThemeLibrary(rt: Runtime, ctx: TenantContext): Promise<ThemeLibraryItem[]> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [current] = await tx.select().from(schema.themes).where(eq(schema.themes.tenantId, ctx.tenantId)).limit(1);
    const templates = await tx.select().from(schema.themeTemplates).where(eq(schema.themeTemplates.isActive, true));
    return templates.map((t) => {
      const isCurrent = current?.templateCode === t.code;
      return {
        code: t.code,
        name: t.name,
        description: t.description,
        industry: t.industry,
        features: t.features ?? [],
        previewImageKey: t.previewImageKey,
        version: t.version,
        isCurrent,
        installedVersion: isCurrent ? current.templateVersion : null,
        updateAvailable: isCurrent && current.templateVersion < t.version,
      };
    });
  });
}

const actorId = (ctx: TenantContext) => (ctx.actor.type === "staff" ? ctx.actor.userId : null);

async function publishedTemplate(tx: Tx, code: string) {
  const [tpl] = await tx.select().from(schema.themeTemplates).where(and(eq(schema.themeTemplates.code, code), eq(schema.themeTemplates.isActive, true))).limit(1);
  if (!tpl) throw new Error(`Theme not available: "${code}"`);
  return tpl;
}

async function invalidate(rt: Runtime, ctx: TenantContext, touched: Array<{ slug: string; isHome: boolean }>) {
  await invalidateCache(rt, ctx, { type: "theme_or_brand_published" });
  for (const p of touched) {
    await invalidateCache(rt, ctx, p.isHome ? { type: "home_page_published" } : { type: "page_published", slug: p.slug });
  }
}

/**
 * Activates a template for the store: copies tokens and page content, publishes it, and
 * invalidates caches. The theme in use until now is saved as a copy.
 */
export async function activateTheme(
  rt: Runtime,
  ctx: TenantContext,
  input: { code: string },
): Promise<{ code: string; name: string; version: number; pages: string[] }> {
  assertPermission(ctx, "theme.publish");
  const createdBy = actorId(ctx);

  const result = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const tpl = await publishedTemplate(tx, input.code);
    // Validate everything before writing anything.
    const next = templateSnapshot(tpl);
    const [current] = await tx.select({ name: schema.themes.name }).from(schema.themes).where(eq(schema.themes.tenantId, ctx.tenantId)).limit(1);
    if (current) await saveThemeCopy(tx, ctx.tenantId, `${current.name} before activating ${tpl.name}`, createdBy);
    const touched = await writeTheme(tx, ctx, { ...next, code: tpl.code, name: tpl.name, templateVersion: tpl.version, base: next, createdBy, note: `Activated theme "${tpl.name}" v${tpl.version}` });
    return { code: tpl.code, name: tpl.name, version: tpl.version, touched };
  });

  await invalidate(rt, ctx, result.touched);
  return { code: result.code, name: result.name, version: result.version, pages: result.touched.map((p) => p.slug) };
}

/** The store's theme carried onto the newest version of its template. Nothing is written. */
async function mergedUpdate(tx: Tx, tenantId: string): Promise<{ code: string; name: string; version: number; next: ThemeSnapshot; base: ThemeSnapshot }> {
  const [theme] = await tx.select().from(schema.themes).where(eq(schema.themes.tenantId, tenantId)).limit(1);
  if (!theme) throw new Error("Bad Request: This store has no theme yet");
  const tpl = await publishedTemplate(tx, theme.templateCode);
  const theirs = templateSnapshot(tpl);
  const mine = await readLiveTheme(tx, tenantId);
  const base = await readInstalledTheme(tx, tenantId);
  const pages: ThemeSnapshot["pages"] = {};
  for (const [key, blocks] of Object.entries(theirs.pages)) {
    const own = mine.pages[key];
    if (!own) {
      pages[key] = blocks;
      continue;
    }
    const merged = mergeBlocks(base.pages[key], own, blocks);
    // A combination the block schemas refuse keeps the store's own page.
    pages[key] = validBlocks(merged) ?? own;
  }
  // A page the store has and the new version dropped stays.
  for (const [key, blocks] of Object.entries(mine.pages)) pages[key] ??= blocks;
  const tokens = { ...mergeSettings(base.tokens, mine.tokens, theirs.tokens), source: THEME_TOKENS_SOURCE };
  return { code: tpl.code, name: tpl.name, version: tpl.version, next: { pages, tokens }, base: theirs };
}

export interface ThemeView {
  name: string;
  version: number;
  blocks: BlockInstance[];
  pages: Record<string, BlockInstance[]>;
  tokens: Record<string, unknown>;
  /** Public URLs of the theme's demonstration pictures. */
  media: Record<string, string>;
}

const view = (name: string, version: number, snapshot: ThemeSnapshot, media: Record<string, string> = {}): ThemeView => ({ name, version, blocks: snapshot.pages["home"] ?? [], pages: snapshot.pages, tokens: snapshot.tokens, media });

/** Saves a copy of the theme in use, then shows the update with the store's changes carried over. */
export async function prepareThemeUpdate(rt: Runtime, ctx: TenantContext): Promise<ThemeView> {
  assertPermission(ctx, "theme.publish");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const update = await mergedUpdate(tx, ctx.tenantId);
    const [current] = await tx.select().from(schema.themes).where(eq(schema.themes.tenantId, ctx.tenantId)).limit(1);
    const name = `${current?.name ?? update.name} v${current?.templateVersion ?? 1} before update`;
    const [last] = await tx.select({ name: schema.themeCopies.name, tokens: schema.themeCopies.tokens, pages: schema.themeCopies.pages }).from(schema.themeCopies).where(eq(schema.themeCopies.tenantId, ctx.tenantId)).orderBy(desc(schema.themeCopies.createdAt), desc(schema.themeCopies.id)).limit(1);
    const live = await readLiveTheme(tx, ctx.tenantId);
    // Opening the preview twice must not fill the list with identical copies.
    if (!last || last.name !== name || !isDeepStrictEqual([last.tokens, last.pages], [live.tokens, live.pages])) {
      await saveThemeCopy(tx, ctx.tenantId, name, actorId(ctx));
    }
    return view(update.name, update.version, update.next);
  });
}

export async function publishThemeUpdate(rt: Runtime, ctx: TenantContext): Promise<{ name: string; version: number }> {
  assertPermission(ctx, "theme.publish");
  const createdBy = actorId(ctx);
  const result = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    // Merged again here, so edits made since the preview are carried over too.
    const update = await mergedUpdate(tx, ctx.tenantId);
    await saveThemeCopy(tx, ctx.tenantId, `${update.name} before publishing v${update.version}`, createdBy);
    const touched = await writeTheme(tx, ctx, { ...update.next, code: update.code, name: update.name, templateVersion: update.version, base: update.base, createdBy, note: `Updated theme "${update.name}" to v${update.version}` });
    return { name: update.name, version: update.version, touched };
  });
  await invalidate(rt, ctx, result.touched);
  return { name: result.name, version: result.version };
}

export interface ThemeCopyItem {
  id: string;
  name: string;
  templateVersion: number;
  createdAt: string;
}

export async function listThemeCopies(rt: Runtime, ctx: TenantContext): Promise<ThemeCopyItem[]> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({ id: schema.themeCopies.id, name: schema.themeCopies.name, templateVersion: schema.themeCopies.templateVersion, createdAt: schema.themeCopies.createdAt })
      .from(schema.themeCopies)
      .where(eq(schema.themeCopies.tenantId, ctx.tenantId))
      .orderBy(desc(schema.themeCopies.createdAt), desc(schema.themeCopies.id));
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  });
}

async function copyRow(tx: Tx, tenantId: string, id: string) {
  const [row] = await tx.select().from(schema.themeCopies).where(and(eq(schema.themeCopies.tenantId, tenantId), eq(schema.themeCopies.id, id))).limit(1);
  if (!row) throw new Error("Not Found: Theme copy not found");
  return row;
}

export async function previewThemeCopy(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<ThemeView> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await copyRow(tx, ctx.tenantId, input.id);
    return view(row.name, row.templateVersion, { pages: row.pages as ThemeSnapshot["pages"], tokens: row.tokens as Record<string, unknown> });
  });
}

/** Switches back to a saved copy. The theme in use until now is saved first. */
export async function publishThemeCopy(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ name: string }> {
  assertPermission(ctx, "theme.publish");
  const createdBy = actorId(ctx);
  const result = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await copyRow(tx, ctx.tenantId, input.id);
    const [current] = await tx.select({ name: schema.themes.name }).from(schema.themes).where(eq(schema.themes.tenantId, ctx.tenantId)).limit(1);
    const [tpl] = await tx.select({ name: schema.themeTemplates.name }).from(schema.themeTemplates).where(eq(schema.themeTemplates.code, row.templateCode)).limit(1);
    await saveThemeCopy(tx, ctx.tenantId, `${current?.name ?? "Theme"} before restoring a copy`, createdBy);
    const touched = await writeTheme(tx, ctx, {
      code: row.templateCode,
      name: tpl?.name ?? row.name,
      templateVersion: row.templateVersion,
      tokens: row.tokens as Record<string, unknown>,
      pages: row.pages as ThemeSnapshot["pages"],
      base: row.base,
      createdBy,
      note: `Restored theme copy "${row.name}"`,
    });
    return { name: row.name, touched };
  });
  await invalidate(rt, ctx, result.touched);
  return { name: result.name };
}

/**
 * A library theme's published pages and tokens, for previewing before activation. `blocks` is
 * the home page (kept for older callers); `pages` holds every page the theme defines.
 */
export async function previewThemeTemplate(rt: Runtime, ctx: TenantContext, input: { code: string }): Promise<ThemeView> {
  assertPermission(ctx, "content.write");
  const tpl = await withTenant(rt._db.db, ctx.tenantId, (tx) => publishedTemplate(tx, input.code));
  const pages: Record<string, BlockInstance[]> = {};
  for (const [key, blocks] of Object.entries((tpl.defaultPages ?? {}) as Record<string, unknown>)) {
    const valid = validBlocks(blocks);
    if (valid) pages[key] = valid;
  }
  if (!pages["home"]) throw new Error("Theme has no valid home page");
  const tokens = (tpl.defaultTokens ?? {}) as Record<string, unknown>;
  // The preview shows the theme as the platform designed it, demonstration pictures included.
  const media = await resolvePlatformSiteMedia(rt, { pages, tokens });
  return view(tpl.name, tpl.version, { pages, tokens }, media);
}
