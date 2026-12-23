import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { schema } from "@bs/db";
import { THEME_SYSTEM_PAGES, THEME_SYSTEM_PAGE_KEYS, isThemeSystemPageKey, validateBlockDocument, type BlockInstance } from "@bs/blocks";
import { clearDocumentMediaUsages, syncDocumentMediaUsages } from "../media/document-usages.ts";
import { THEME_TOKENS_SOURCE } from "./system-pages.ts";
import { stripDemoMedia } from "./demo-media.ts";

/**
 * Reading and writing one store's theme inside a transaction. Every query filters by tenant: store creation runs
 * this on the platform role, which row level security does not restrain.
 */

type Tx = Parameters<typeof syncDocumentMediaUsages>[0];
type UsageCtx = Parameters<typeof syncDocumentMediaUsages>[1];

/** Pages by theme page key ("home", "header", ... or a landing page's slug). */
export interface ThemeSnapshot {
  tokens: Record<string, unknown>;
  pages: Record<string, BlockInstance[]>;
}

/**
 * How the installed theme is stored. Its colours and fonts are kept as `look`: the store export refuses any key that
 * reads like a credential, and "tokens" does.
 */
interface StoredBase {
  look: Record<string, unknown>;
  pages: ThemeSnapshot["pages"];
}

const toStored = (base: unknown): unknown => {
  const b = base as Partial<ThemeSnapshot> | null | undefined;
  return b?.tokens ? ({ look: b.tokens, pages: b.pages ?? {} } satisfies StoredBase) : (base ?? null);
};

/** Installed (unpublished) themes a store can keep. Nothing is ever removed to make room: the merchant deletes. */
export const MAX_COPIES = 20;

export function validBlocks(value: unknown): BlockInstance[] | null {
  if (!Array.isArray(value)) return null;
  const r = validateBlockDocument({ version: 1, blocks: value });
  return r.success ? r.data.blocks : null;
}

/** A library theme as a store receives it: validated pages, no demonstration pictures, theme colours switched on. */
export function templateSnapshot(tpl: { defaultTokens: unknown; defaultPages: unknown }): ThemeSnapshot {
  const source = (tpl.defaultPages ?? {}) as Record<string, unknown>;
  const pages: Record<string, BlockInstance[]> = {};
  for (const key of Object.keys(source)) {
    if (!Array.isArray(source[key])) continue;
    const blocks = validBlocks(stripDemoMedia(source[key]));
    if (!blocks) throw new Error(`Theme page "${key}" is invalid`);
    pages[key] = blocks;
  }
  if (!pages["home"]) throw new Error("Theme has no home page");
  return { pages, tokens: { ...stripDemoMedia((tpl.defaultTokens ?? {}) as Record<string, unknown>), source: THEME_TOKENS_SOURCE } };
}

const pageWhere = (tenantId: string, key: string) => {
  const system = isThemeSystemPageKey(key) ? THEME_SYSTEM_PAGES[key] : null;
  const match =
    key === "home"
      ? or(eq(schema.pages.type, "home"), eq(schema.pages.slug, "home"))
      : system
        ? or(eq(schema.pages.type, system.type), eq(schema.pages.slug, system.slug))
        : eq(schema.pages.slug, key);
  return and(eq(schema.pages.tenantId, tenantId), match);
};

async function versionBlocks(tx: Tx, tenantId: string, versionId: string): Promise<BlockInstance[] | null> {
  const [v] = await tx.select({ document: schema.pageVersions.document }).from(schema.pageVersions).where(and(eq(schema.pageVersions.tenantId, tenantId), eq(schema.pageVersions.id, versionId))).limit(1);
  const blocks = (v?.document as { blocks?: unknown } | undefined)?.blocks;
  return validBlocks(blocks);
}

/** The store's theme as it stands, including unpublished edits, with the theme pages it actually uses. */
export async function readLiveTheme(tx: Tx, tenantId: string): Promise<ThemeSnapshot> {
  const [theme] = await tx.select({ tokens: schema.themes.tokens }).from(schema.themes).where(eq(schema.themes.tenantId, tenantId)).limit(1);
  const pages: Record<string, BlockInstance[]> = {};
  for (const key of ["home", ...THEME_SYSTEM_PAGE_KEYS]) {
    const [page] = await tx.select().from(schema.pages).where(pageWhere(tenantId, key)).orderBy(asc(schema.pages.createdAt)).limit(1);
    const versionId = page && (key === "home" || page.status === "published") ? (page.draftVersionId ?? page.publishedVersionId) : null;
    const blocks = versionId ? await versionBlocks(tx, tenantId, versionId) : null;
    if (blocks) pages[key] = blocks;
  }
  return { tokens: (theme?.tokens ?? {}) as Record<string, unknown>, pages };
}

/**
 * The theme as the store received it. Stores themed before this was recorded are read back from page history, where
 * activation left the theme's own pages; their original colours are not recoverable.
 */
export async function readInstalledTheme(tx: Tx, tenantId: string): Promise<{ tokens: Record<string, unknown> | null; pages: Record<string, BlockInstance[]> }> {
  const [theme] = await tx.select({ base: schema.themes.base }).from(schema.themes).where(eq(schema.themes.tenantId, tenantId)).limit(1);
  const stored = theme?.base as StoredBase | null | undefined;
  if (stored) return { tokens: stored.look, pages: stored.pages };
  const pages: Record<string, BlockInstance[]> = {};
  for (const key of ["home", ...THEME_SYSTEM_PAGE_KEYS]) {
    const [page] = await tx.select({ id: schema.pages.id }).from(schema.pages).where(pageWhere(tenantId, key)).orderBy(asc(schema.pages.createdAt)).limit(1);
    if (!page) continue;
    const versions = await tx.select({ id: schema.pageVersions.id, note: schema.pageVersions.note }).from(schema.pageVersions).where(and(eq(schema.pageVersions.tenantId, tenantId), eq(schema.pageVersions.pageId, page.id))).orderBy(desc(schema.pageVersions.createdAt), desc(schema.pageVersions.id));
    const installed = versions.find((v) => v.note?.startsWith("Activated theme ") || v.note === "Initial template setup");
    const blocks = installed ? await versionBlocks(tx, tenantId, installed.id) : null;
    if (blocks) pages[key] = blocks;
  }
  return { tokens: null, pages };
}

/** Refuses to add another installed theme when the store is at its limit. */
export async function assertRoomForCopy(tx: Tx, tenantId: string): Promise<void> {
  const rows = await tx.select({ id: schema.themeCopies.id }).from(schema.themeCopies).where(eq(schema.themeCopies.tenantId, tenantId));
  if (rows.length >= MAX_COPIES) throw new Error(`Bad Request: You can keep up to ${MAX_COPIES} unpublished themes. Delete one you no longer need.`);
}

export interface NewCopy extends ThemeSnapshot {
  name: string;
  templateCode: string;
  templateVersion: number;
  /** As stored or as a template snapshot; see `toStored`. */
  base: unknown;
  createdBy: string | null;
}

export async function insertThemeCopy(tx: Tx, tenantId: string, copy: NewCopy): Promise<string> {
  const [row] = await tx.insert(schema.themeCopies).values({ tenantId, ...copy, base: toStored(copy.base) }).returning({ id: schema.themeCopies.id });
  if (!row) throw new Error("Failed to save the theme");
  return row.id;
}

/** Keeps the store's live theme as an installed one, so it can be published again. */
export async function saveThemeCopy(tx: Tx, tenantId: string, createdBy: string | null): Promise<void> {
  const [theme] = await tx.select().from(schema.themes).where(eq(schema.themes.tenantId, tenantId)).limit(1);
  if (!theme) return;
  const live = await readLiveTheme(tx, tenantId);
  if (!live.pages["home"]) return;
  await insertThemeCopy(tx, tenantId, { ...live, name: `${theme.name} v${theme.templateVersion}`, templateCode: theme.templateCode, templateVersion: theme.templateVersion, base: theme.base, createdBy });
}

export interface WriteThemeInput extends ThemeSnapshot {
  code: string;
  name: string;
  templateVersion: number;
  /** The theme as published by the platform, remembered for the next update. */
  base: unknown;
  createdBy: string | null;
  note: string;
}

/** Makes a snapshot the store's live theme. Existing pages gain a new version; nothing is overwritten. */
export async function writeTheme(tx: Tx, ctx: UsageCtx, input: WriteThemeInput): Promise<Array<{ slug: string; isHome: boolean }>> {
  const tenantId = ctx.tenantId;
  const [existing] = await tx.select().from(schema.themes).where(eq(schema.themes.tenantId, tenantId)).limit(1);
  const values = { templateCode: input.code, templateVersion: input.templateVersion, name: input.name, tokens: input.tokens, base: toStored(input.base), status: "published", publishedAt: new Date() };
  let themeId = existing?.id;
  if (existing) {
    await tx.update(schema.themes).set({ ...values, version: existing.version + 1, updatedAt: new Date() }).where(and(eq(schema.themes.tenantId, tenantId), eq(schema.themes.id, existing.id)));
  } else {
    const [created] = await tx.insert(schema.themes).values({ tenantId, ...values }).returning({ id: schema.themes.id });
    themeId = created?.id;
  }
  if (themeId) await syncDocumentMediaUsages(tx, ctx, { ownerType: "theme", ownerId: themeId, field: "tokens", document: input.tokens }, { tolerant: true });

  // Home and the theme's system pages always take the theme's layout. Landing pages are only created when missing,
  // so a store's own pages are never replaced.
  const touched: Array<{ slug: string; isHome: boolean }> = [];
  for (const [key, blocks] of Object.entries(input.pages)) {
    const isHome = key === "home";
    const system = isThemeSystemPageKey(key) ? THEME_SYSTEM_PAGES[key] : null;
    const slug = system ? system.slug : key;
    const [page] = await tx.select().from(schema.pages).where(pageWhere(tenantId, key)).orderBy(asc(schema.pages.createdAt)).limit(1);
    if (page && !isHome && !system) continue;

    const title = isHome ? "Home" : (system?.title ?? key.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()));
    const pageId = page?.id ?? (await tx.insert(schema.pages).values({ tenantId, type: isHome ? "home" : (system?.type ?? "landing"), title, slug, status: "published" }).returning({ id: schema.pages.id }))[0]?.id;
    if (!pageId) throw new Error("Failed to create page");
    const document = { version: 1, blocks };
    const [version] = await tx.insert(schema.pageVersions).values({ tenantId, pageId, document, createdBy: input.createdBy, note: input.note }).returning({ id: schema.pageVersions.id });
    if (!version) throw new Error("Failed to create page version");
    await tx.update(schema.pages).set({ publishedVersionId: version.id, draftVersionId: version.id, status: "published", updatedAt: new Date() }).where(and(eq(schema.pages.tenantId, tenantId), eq(schema.pages.id, pageId)));
    for (const field of ["published", "draft"] as const) await syncDocumentMediaUsages(tx, ctx, { ownerType: "page", ownerId: pageId, field, document }, { tolerant: true });
    touched.push({ slug, isHome });
  }

  // A system page the new theme does not define must not keep the previous theme's layout: unpublish it so the
  // storefront's built-in layout applies. Its history is kept.
  const gone = THEME_SYSTEM_PAGE_KEYS.filter((k) => !input.pages[k]).map((k) => THEME_SYSTEM_PAGES[k].type);
  if (gone.length > 0) {
    const rows = await tx.update(schema.pages).set({ status: "draft", updatedAt: new Date() }).where(and(eq(schema.pages.tenantId, tenantId), inArray(schema.pages.type, gone), eq(schema.pages.status, "published"))).returning({ id: schema.pages.id, slug: schema.pages.slug });
    for (const row of rows) {
      await clearDocumentMediaUsages(tx, ctx, { ownerType: "page", ownerId: row.id, field: "published" });
      touched.push({ slug: row.slug, isHome: false });
    }
  }
  return touched;
}
