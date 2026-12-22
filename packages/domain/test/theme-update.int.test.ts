import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { renderBlockDocument } from "@bs/blocks";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createRuntime, createThemePreviewToken, deleteThemeCopy, duplicateTheme, getLiveTheme, getMerchantThemePreview, getStorefrontPageByPath, getThemeCopy, renameTheme, updateLiveTheme, listThemeCopies, listThemeLibrary, provisionTenant, publishThemeCopy, saveThemeCopyDesign, type Runtime, type TenantContext } from "../src/index.ts";

const PICTURE = "01890000-0000-7000-8000-000000000001";
const text = (id: string, value: string) => ({ id, type: "Heading", version: 1, props: { text: value } });

let env: TestDb;
let platform: Runtime;
let web: Runtime;
let ctx: TenantContext;

const template = async (pages: Record<string, unknown>, version: number) => {
  const db = platform._db.db;
  await db
    .insert(schema.themeTemplates)
    .values({ code: "update-test", name: "Update test", industry: "general", defaultTokens: { colors: { primary: "#111111", accent: "#222222" } }, defaultPages: pages, version, isActive: true, isSignupDefault: true, publishedAt: new Date() })
    .onConflictDoUpdate({ target: schema.themeTemplates.code, set: { defaultPages: pages, version, defaultTokens: { colors: { primary: "#999999", accent: "#888888" } } } });
};

const home = () =>
  withTenant(web._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select({ document: schema.pageVersions.document })
      .from(schema.pages)
      .innerJoin(schema.pageVersions, eq(schema.pageVersions.id, schema.pages.publishedVersionId))
      .where(and(eq(schema.pages.tenantId, ctx.tenantId), eq(schema.pages.type, "home")));
    return (row!.document as { blocks: Array<{ id: string; props: Record<string, unknown> }> }).blocks;
  });

beforeAll(async () => {
  env = await startTestDb();
  platform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  await template({ home: [text("h1", "Welcome"), text("h2", "Our story"), { id: "img", type: "Image", version: 1, props: { mediaId: PICTURE } }], header: [{ id: "head", type: "SiteHeader", version: 1, props: {} }] }, 4);
  const t = await provisionTenant(platform, { storeName: "Theme Store", slug: "theme-store", owner: { email: "o@theme.test", name: "O" }, planCode: "growth", source: "platform_admin" });
  ctx = { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: ["content.write", "theme.publish"], requestId: "req-theme" };
}, 180_000);

afterAll(async () => {
  await web?.close?.();
  await platform?.close?.();
  await env?.stop?.();
});

describe("theme install and update", () => {
  it("gives a new store the newest version with every page, the theme colours and no demonstration pictures", async () => {
    const [mine] = (await listThemeLibrary(web, ctx)).filter((t) => t.isCurrent);
    expect(mine).toMatchObject({ code: "update-test", installedVersion: 4, updateAvailable: false });
    const blocks = await home();
    expect(blocks.map((b) => b.id)).toEqual(["h1", "h2", "img"]);
    expect(blocks[2]!.props["mediaId"]).toBeUndefined();
    const [theme] = await withTenant(web._db.db, ctx.tenantId, (tx) => tx.select().from(schema.themes).where(eq(schema.themes.tenantId, ctx.tenantId)));
    expect((theme!.tokens as { source: string }).source).toBe("theme");
    // The starter pages are written in blocks that exist, so /pages/about and the others open.
    for (const slug of ["about", "privacy", "terms"]) {
      expect(await getStorefrontPageByPath(web, ctx, [slug])).toSatisfy((found: Awaited<ReturnType<typeof getStorefrontPageByPath>>) => {
        const rendered = renderBlockDocument(found?.page.document);
        return rendered.success && JSON.stringify(rendered.blocks).includes('"Heading"') && JSON.stringify(found?.page.document).includes('"Section"');
      });
    }
  });

  it("updates the live theme with the store's changes, keeping the old one below; copies are edited, renamed and published", async () => {
    // The store rewrites one heading.
    await withTenant(web._db.db, ctx.tenantId, async (tx) => {
      const [page] = await tx.select().from(schema.pages).where(and(eq(schema.pages.tenantId, ctx.tenantId), eq(schema.pages.type, "home")));
      const blocks = await home();
      blocks[0]!.props["text"] = "Namaste";
      await tx.update(schema.pageVersions).set({ document: { version: 1, blocks } }).where(eq(schema.pageVersions.id, page!.publishedVersionId!));
    });
    await template({ home: [text("h1", "Welcome!"), text("h2", "About us"), text("h3", "New section")] }, 5);
    expect(await getLiveTheme(web, ctx)).toMatchObject({ version: 4, updateVersion: 5 });

    await updateLiveTheme(web, ctx);
    expect(await updateLiveTheme(web, ctx)).toMatchObject({ version: 5 }); // a second press changes nothing
    expect((await home()).map((b) => b.props["text"])).toEqual(expect.arrayContaining(["Namaste", "About us", "New section"]));
    const [old] = await listThemeCopies(web, ctx);
    expect(await listThemeCopies(web, ctx)).toHaveLength(1);
    expect(old).toMatchObject({ templateVersion: 4 });

    const copy = await duplicateTheme(web, ctx, { id: null });
    const design = await getThemeCopy(web, ctx, { id: copy.id });
    (design.pages["home"] as Array<{ id: string; props: Record<string, unknown> }>).find((b) => b.id === "h3")!.props["text"] = "Edited in the copy";
    await saveThemeCopyDesign(web, ctx, { id: copy.id, pages: design.pages });
    expect((await home()).some((b) => b.props["text"] === "Edited in the copy")).toBe(false);
    await renameTheme(web, ctx, { id: copy.id, name: "Festive" });

    await publishThemeCopy(web, ctx, { id: copy.id });
    expect((await home()).map((b) => b.props["text"])).toContain("Edited in the copy");
    expect(await getLiveTheme(web, ctx)).toMatchObject({ name: "Festive", version: 5, updateVersion: null });
    await renameTheme(web, ctx, { id: null, name: "Festive 2026" });
    expect(await getLiveTheme(web, ctx)).toMatchObject({ name: "Festive 2026" });

    await publishThemeCopy(web, ctx, { id: old!.id });
    expect((await home()).map((b) => b.id)).toEqual(["h1", "h2", "img"]);
    for (const c of await listThemeCopies(web, ctx)) await deleteThemeCopy(web, ctx, { id: c.id });
    expect(await listThemeCopies(web, ctx)).toHaveLength(0);
  });

  it("signs preview links: an altered or expired one shows nothing", async () => {
    const token = createThemePreviewToken(ctx, { kind: "live", ref: "", adminOrigin: "https://admin.test" }, "secret");
    expect(await getMerchantThemePreview(web, token, "secret")).toMatchObject({ kind: "live", adminOrigin: "https://admin.test" });
    expect(await getMerchantThemePreview(web, token, "another-secret")).toBeNull();
    expect(await getMerchantThemePreview(web, `${token}x`, "secret")).toBeNull();
    expect(await getMerchantThemePreview(web, token, "secret", Date.now() + 3 * 3600_000)).toBeNull();
  });
});
