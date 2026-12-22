import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { BlockInstance } from "@bs/blocks";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { readLiveTheme, validBlocks, type ThemeSnapshot } from "./apply.ts";
import { resolvePageRenderData, resolvePlatformSiteMedia, type PageRenderData } from "./block-data.ts";

/**
 * The link a merchant opens to see a theme as a storefront, on the platform's preview page. The link holds what to show
 * and for whom, signed so it cannot be altered, and stops working after two hours. Nothing is stored for it.
 */

export type ThemePreviewKind = "template" | "copy" | "live";

interface Claim {
  t: string;
  k: ThemePreviewKind;
  r: string;
  /** The admin the link was made from, for the preview's Install and Publish links. */
  o: string;
  e: number;
}

const TTL_MS = 2 * 3600_000;
const sign = (body: string, secret: string) => createHmac("sha256", `theme-preview:${secret}`).update(body).digest("base64url");

export function createThemePreviewToken(ctx: TenantContext, input: { kind: ThemePreviewKind; ref: string; adminOrigin: string }, secret: string, now = Date.now()): string {
  assertPermission(ctx, "content.write");
  const body = Buffer.from(JSON.stringify({ t: ctx.tenantId, k: input.kind, r: input.ref, o: input.adminOrigin, e: now + TTL_MS } satisfies Claim)).toString("base64url");
  return `m.${body}.${sign(body, secret)}`;
}

function readToken(token: string, secret: string, now: number): Claim | null {
  const [prefix, body, mac] = token.split(".");
  if (prefix !== "m" || !body || !mac) return null;
  const want = Buffer.from(sign(body, secret));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const claim = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Claim;
  return claim.e > now ? claim : null;
}

export interface MerchantThemePreview {
  name: string;
  storeName: string;
  tenantId: string;
  kind: ThemePreviewKind;
  ref: string;
  adminOrigin: string;
  tokens: Record<string, unknown>;
  pages: Record<string, BlockInstance[]>;
  /** The store's own products and pictures for one page's blocks, plus the theme's demonstration pictures. */
  renderData: (pageKey: string) => Promise<PageRenderData>;
}

export async function getMerchantThemePreview(rt: Runtime, token: string, secret: string, now = Date.now()): Promise<MerchantThemePreview | null> {
  const claim = readToken(token, secret, now);
  if (!claim) return null;
  const found = await withTenant(rt._db.db, claim.t, async (tx) => {
    const [settings] = await tx.select({ storeName: schema.storeSettings.storeName }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, claim.t)).limit(1);
    const storeName = settings?.storeName ?? "Your store";
    if (claim.k === "live") {
      const live = await readLiveTheme(tx, claim.t);
      return { storeName, name: "Your live theme", snapshot: live };
    }
    if (claim.k === "copy") {
      const [row] = await tx.select().from(schema.themeCopies).where(and(eq(schema.themeCopies.tenantId, claim.t), eq(schema.themeCopies.id, claim.r))).limit(1);
      return row ? { storeName, name: row.name, snapshot: { tokens: row.tokens as Record<string, unknown>, pages: row.pages as ThemeSnapshot["pages"] } } : null;
    }
    const [tpl] = await tx.select().from(schema.themeTemplates).where(and(eq(schema.themeTemplates.code, claim.r), eq(schema.themeTemplates.isActive, true))).limit(1);
    if (!tpl) return null;
    const pages: ThemeSnapshot["pages"] = {};
    for (const [key, blocks] of Object.entries((tpl.defaultPages ?? {}) as Record<string, unknown>)) {
      const valid = validBlocks(blocks);
      if (valid) pages[key] = valid;
    }
    return { storeName, name: tpl.name, snapshot: { tokens: (tpl.defaultTokens ?? {}) as Record<string, unknown>, pages } };
  });
  if (!found?.snapshot.pages["home"]) return null;

  const { pages, tokens } = found.snapshot;
  const demo = await resolvePlatformSiteMedia(rt, { pages, tokens });
  const ctx: TenantContext = { tenantId: claim.t, storeStatus: "live", actor: { type: "system" }, roles: [], permissions: [], requestId: "theme-preview" };
  return {
    name: found.name,
    storeName: found.storeName,
    tenantId: claim.t,
    kind: claim.k,
    ref: claim.r,
    adminOrigin: claim.o,
    tokens,
    pages,
    renderData: async (pageKey) => {
      const data = await resolvePageRenderData(rt, ctx, [...(pages["header"] ?? []), ...(pages[pageKey] ?? []), ...(pages["footer"] ?? [])]);
      return { ...data, media: { ...data.media, ...demo } };
    },
  };
}
