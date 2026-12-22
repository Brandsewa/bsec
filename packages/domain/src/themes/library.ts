import { and, desc, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { BlockInstance } from "@bs/blocks";
import type { Runtime } from "../runtime.ts";
import { audit } from "../b2b/common.ts";
import { validateDefaultPages } from "@bs/blocks";
import type { syncDocumentMediaUsages } from "../media/document-usages.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { THEME_TOKENS_SOURCE } from "./system-pages.ts";
import { assertRoomForCopy, insertThemeCopy, readInstalledTheme, readLiveTheme, saveThemeCopy, templateSnapshot, validBlocks, writeTheme, type ThemeSnapshot } from "./apply.ts";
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
    if (current) {
      await assertRoomForCopy(tx, ctx.tenantId);
      await saveThemeCopy(tx, ctx.tenantId, createdBy);
    }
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

export interface ThemeCopyItem {
  id: string;
  name: string;
  templateCode: string;
  templateVersion: number;
  createdAt: string;
}

export async function listThemeCopies(rt: Runtime, ctx: TenantContext): Promise<ThemeCopyItem[]> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const c = schema.themeCopies;
    const rows = await tx
      .select({ id: c.id, name: c.name, templateCode: c.templateCode, templateVersion: c.templateVersion, createdAt: c.createdAt })
      .from(c)
      .where(eq(c.tenantId, ctx.tenantId))
      .orderBy(desc(c.createdAt), desc(c.id));
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  });
}

/** Adds a library theme to the store's installed themes without publishing it. */
export async function installTheme(rt: Runtime, ctx: TenantContext, input: { code: string }): Promise<{ id: string; name: string }> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const tpl = await publishedTemplate(tx, input.code);
    const snapshot = templateSnapshot(tpl);
    await assertRoomForCopy(tx, ctx.tenantId);
    const id = await insertThemeCopy(tx, ctx.tenantId, { ...snapshot, name: tpl.name, templateCode: tpl.code, templateVersion: tpl.version, base: snapshot, createdBy: actorId(ctx) });
    await audit(tx, ctx, "theme.installed", "theme", id, { name: tpl.name, code: tpl.code });
    return { id, name: tpl.name };
  });
}

/**
 * Installs the newest version of the live theme with the store's changes carried over. The live theme is not touched.
 * Asking twice returns the same installed theme, with whatever has been changed in it since.
 */
export async function installThemeUpdate(rt: Runtime, ctx: TenantContext): Promise<{ id: string; name: string; existed: boolean }> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const update = await mergedUpdate(tx, ctx.tenantId);
    const name = `${update.name} v${update.version} (your changes)`;
    const c = schema.themeCopies;
    const [existing] = await tx.select({ id: c.id }).from(c).where(and(eq(c.tenantId, ctx.tenantId), eq(c.templateCode, update.code), eq(c.templateVersion, update.version), eq(c.name, name))).limit(1);
    if (existing) return { id: existing.id, name, existed: true };
    await assertRoomForCopy(tx, ctx.tenantId);
    const id = await insertThemeCopy(tx, ctx.tenantId, { ...update.next, name, templateCode: update.code, templateVersion: update.version, base: update.base, createdBy: actorId(ctx) });
    await audit(tx, ctx, "theme.update_installed", "theme", id, { name, version: update.version });
    return { id, name, existed: false };
  });
}

async function copyRow(tx: Tx, tenantId: string, id: string) {
  const [row] = await tx.select().from(schema.themeCopies).where(and(eq(schema.themeCopies.tenantId, tenantId), eq(schema.themeCopies.id, id))).limit(1);
  if (!row) throw new Error("Not Found: Theme not found");
  return row;
}

/** An installed theme, for the builder. */
export async function getThemeCopy(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<ThemeView> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await copyRow(tx, ctx.tenantId, input.id);
    return view(row.name, row.templateVersion, { pages: row.pages as ThemeSnapshot["pages"], tokens: row.tokens as Record<string, unknown> });
  });
}

/** Saves the builder's work on an installed theme. Nothing on the storefront changes until it is published. */
export async function saveThemeCopyDesign(rt: Runtime, ctx: TenantContext, input: { id: string; pages: Record<string, unknown[]>; tokens?: Record<string, unknown> | undefined }): Promise<{ ok: true }> {
  assertPermission(ctx, "content.write");
  const pages: Record<string, BlockInstance[]> = {};
  for (const [key, blocks] of Object.entries(input.pages)) {
    if (!/^[a-z0-9-]{1,40}$/.test(key)) throw new Error("Bad Request: Unknown page");
    const valid = validBlocks(blocks);
    if (!valid) throw new Error(`Bad Request: The ${key} page has a block that is not valid`);
    pages[key] = valid;
  }
  if (!pages["home"]) throw new Error("Bad Request: A theme needs a home page");
  if (input.tokens?.["defaultPages"] !== undefined) validateDefaultPages(input.tokens["defaultPages"]);
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await copyRow(tx, ctx.tenantId, input.id);
    const tokens = input.tokens ? { ...input.tokens, source: THEME_TOKENS_SOURCE } : row.tokens;
    await tx.update(schema.themeCopies).set({ pages, tokens }).where(and(eq(schema.themeCopies.tenantId, ctx.tenantId), eq(schema.themeCopies.id, row.id)));
    return { ok: true as const };
  });
}

/** Makes an installed theme the live one. The theme that was live moves to the installed list. */
export async function publishThemeCopy(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ name: string }> {
  assertPermission(ctx, "theme.publish");
  const createdBy = actorId(ctx);
  const result = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await copyRow(tx, ctx.tenantId, input.id);
    const [tpl] = await tx.select({ name: schema.themeTemplates.name }).from(schema.themeTemplates).where(eq(schema.themeTemplates.code, row.templateCode)).limit(1);
    await tx.delete(schema.themeCopies).where(and(eq(schema.themeCopies.tenantId, ctx.tenantId), eq(schema.themeCopies.id, row.id)));
    await saveThemeCopy(tx, ctx.tenantId, createdBy);
    const touched = await writeTheme(tx, ctx, {
      code: row.templateCode,
      name: tpl?.name ?? row.name,
      templateVersion: row.templateVersion,
      tokens: row.tokens as Record<string, unknown>,
      pages: row.pages as ThemeSnapshot["pages"],
      base: row.base,
      createdBy,
      note: `Published theme "${row.name}"`,
    });
    await audit(tx, ctx, "theme.published", "theme", row.id, { name: row.name });
    return { name: row.name, touched };
  });
  await invalidate(rt, ctx, result.touched);
  return { name: result.name };
}

export async function deleteThemeCopy(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "theme.publish");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await copyRow(tx, ctx.tenantId, input.id);
    await tx.delete(schema.themeCopies).where(and(eq(schema.themeCopies.tenantId, ctx.tenantId), eq(schema.themeCopies.id, row.id)));
    await audit(tx, ctx, "theme.deleted", "theme", row.id, { name: row.name });
    return { ok: true as const };
  });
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
