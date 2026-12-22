import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getMerchantThemePreview, getPublishedPolicy, getStorefrontPageByPath, getThemePreview, resolvePageRenderData } from "@bs/domain";
import { buildSampleRenderData, computeThemeTokens, renderBlockDocument, googleFontsHref, THEME_PAGE_LABELS, type BlockInstance } from "@bs/blocks";
import { server } from "@/server/runtime.ts";
import { RichBlocks } from "@/components/storefront/RichBlocks.tsx";
import { PreviewLinks } from "./PreviewLinks.tsx";
import { isPlatformMarketingHost } from "@/server/hosts.ts";
import { sampleBlogCategories, sampleBlogList, sampleBlogPost, sampleCart, sampleCollection, sampleProductDetail } from "@/server/preview-samples.ts";
import { BlogListingSection } from "@/components/blog/BlogListingSection.tsx";
import { BlogPostSection } from "@/components/blog/BlogPostSection.tsx";
import { BlockRenderer } from "@/components/blocks/BlockRenderer.tsx";
import { ThemeChrome } from "@/components/storefront/ThemeChrome.tsx";
import { CollectionListingSection } from "@/components/catalog/CollectionListingSection.tsx";
import { ProductDetailSection } from "@/components/product/ProductDetailSection.tsx";
import { CartView } from "@/components/cart/CartView.tsx";

/**
 * A theme preview: a snapshot of a theme's draft (from Super Admin) drawn like a storefront, with sample
 * products, a sample collection and a sample cart. It is served on the platform's marketing host only, is
 * never indexed, and the link expires. A code starting "m." is a merchant's signed link: the same page with their store's
 * own products, and Install and Publish links back to their admin. Nothing on it changes anything.
 */
export const metadata: Metadata = { title: "Theme preview", robots: { index: false, follow: false } };

const ORDER = ["home", "collection", "product", "cart", "blog", "blog-post"];

/** Whole hours until the link expires (at least 1). */
function hoursUntil(iso: string): number {
  return Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 3600_000));
}

/** Where the preview's buttons lead: the admin's Themes page, which asks before doing anything. */
function merchantAction(p: { kind: "template" | "copy" | "live"; ref: string; adminOrigin: string }) {
  if (!p.adminOrigin || p.kind === "live") return null;
  const to = (act: string) => `${p.adminOrigin}/online-store/theme-library?act=${act}&ref=${encodeURIComponent(p.ref)}`;
  return p.kind === "template"
    ? [{ label: "Install", href: to("install"), primary: false }, { label: "Activate", href: to("activate"), primary: true }]
    : [{ label: "Publish", href: to("publish"), primary: true }];
}

/** A store's own content or policy page, drawn inside the preview. */
async function otherPage(rt: ReturnType<typeof server>["rt"], tenantId: string | null, path: string) {
  const [, section, ...rest] = path.split("/");
  if (tenantId && section === "pages" && rest.length > 0) {
    const ctx = { tenantId, storeStatus: "live" as const, actor: { type: "system" as const }, roles: [], permissions: [], requestId: "theme-preview" };
    const found = await getStorefrontPageByPath(rt, ctx, rest).catch(() => null);
    const rendered = found ? renderBlockDocument(found.page.document) : null;
    if (rendered?.success) return <BlockRenderer blocks={rendered.blocks} renderData={await resolvePageRenderData(rt, ctx, rendered.blocks)} />;
  }
  if (tenantId && section === "policies" && rest[0]) {
    const policy = await getPublishedPolicy(rt._db.db, tenantId, rest[0] as Parameters<typeof getPublishedPolicy>[2]).catch(() => null);
    if (policy)
      return (
        <article className="mx-auto max-w-4xl px-4 py-12">
          <h1 className="mb-6 text-3xl font-bold">{policy.title}</h1>
          <RichBlocks blocks={policy.content.blocks} />
        </article>
      );
  }
  return (
    <p role="status" style={{ padding: "64px 16px", textAlign: "center" }}>
      {section === "pages" || section === "policies" ? "Your store has not published this page yet." : "This page is not part of a theme preview."}
    </p>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
      <div>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{title}</h1>
        <p style={{ color: "#52525b", margin: 0 }}>{text}</p>
      </div>
    </main>
  );
}

export default async function ThemePreviewPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ page?: string; path?: string }> }) {
  const h = await headers();
  if (!isPlatformMarketingHost(h.get("x-forwarded-host") ?? h.get("host"))) notFound();

  const { code } = await params;
  const { page, path } = await searchParams;
  const { rt } = server();
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  const merchant = code.startsWith("m.") && secret ? await getMerchantThemePreview(rt, code, secret).catch(() => null) : null;
  const preview = merchant ?? (code.startsWith("m.") ? null : await getThemePreview(rt, code).catch(() => null));
  if (!preview) return <Notice title="This preview link has expired" text="Open the preview again from Themes." />;

  const keys = [...ORDER.filter((k) => preview.pages[k]), ...Object.keys(preview.pages).filter((k) => !ORDER.includes(k) && k !== "header" && k !== "footer")];
  const current = page && keys.includes(page) ? page : (keys[0] ?? "home");
  // A content or policy page, or an address the theme has no page for: the theme's header and footer around it.
  const other = page === "content" || page === "none" ? await otherPage(rt, merchant?.tenantId ?? null, page === "content" ? (path ?? "") : "") : null;
  const blocks = other ? [] : (preview.pages[current] ?? []);
  const header = preview.pages["header"] ?? [];
  const footer = preview.pages["footer"] ?? [];

  const themeVars = computeThemeTokens(null, preview.tokens);
  const fontsHref = googleFontsHref(preview.tokens);
  const sample = buildSampleRenderData([...header, ...blocks, ...footer] as BlockInstance[]);
  // A merchant sees their own products; sample ones stand in wherever their store has none yet.
  const own = merchant ? await merchant.renderData(current).catch(() => null) : null;
  const data = { ...sample.data, ...own?.data };
  for (const [id, fallback] of Object.entries(sample.data)) {
    const d = data[id];
    const empty =
      !d ||
      (d.kind === "products" && d.products.length === 0) ||
      (d.kind === "product-tabs" && d.tabs.every((t) => t.products.length === 0)) ||
      (d.kind === "collections" && d.collections.length === 0);
    if (empty) data[id] = fallback;
  }
  const renderData = { data, media: own?.media ?? ("media" in preview ? preview.media : {}) };
  const storeName = merchant ? merchant.storeName : preview.name;
  const hoursLeft = "expiresAt" in preview ? hoursUntil(preview.expiresAt) : null;
  const action = merchant ? merchantAction(merchant) : null;
  const label = (k: string) => (k in THEME_PAGE_LABELS ? THEME_PAGE_LABELS[k as keyof typeof THEME_PAGE_LABELS] : k);

  return (
    // The theme's own colours, whatever light or dark setting the visitor's device has.
    <div style={{ ...themeVars, background: "var(--bs-bg)", color: "var(--bs-text)", colorScheme: "light", minHeight: "100dvh" } as React.CSSProperties} className="bs-skin" data-theme-preview="">
      {fontsHref ? <link rel="stylesheet" href={fontsHref} precedence="default" /> : null}
      <div style={{ background: "#18181b", color: "#fafafa", fontFamily: "system-ui, sans-serif", fontSize: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 16px", padding: "8px 16px", maxWidth: 1280, margin: "0 auto" }}>
          <strong>Theme preview</strong>
          <span style={{ opacity: 0.75 }}>
            {preview.name} · {hoursLeft === null ? "not live for shoppers until you publish it" : `sample data · link expires in about ${hoursLeft} h`}
          </span>
          <nav aria-label="Preview pages" style={{ display: "flex", gap: 4, marginLeft: "auto", flexWrap: "wrap" }}>
            {keys.map((k) => (
              <a
                key={k}
                href={`?page=${k}`}
                aria-current={k === current ? "page" : undefined}
                style={{ padding: "3px 10px", borderRadius: 999, textDecoration: "none", color: k === current ? "#18181b" : "#fafafa", background: k === current ? "#fafafa" : "transparent", border: "1px solid #52525b" }}
              >
                {label(k)}
              </a>
            ))}
          </nav>
          {action ? (
            <span style={{ display: "flex", gap: 6 }}>
              {action.map((a) => (
                <a key={a.label} href={a.href} data-preview-own="" style={{ padding: "4px 14px", borderRadius: 999, textDecoration: "none", fontWeight: 600, color: a.primary ? "#18181b" : "#fafafa", background: a.primary ? "#fafafa" : "transparent", border: "1px solid #fafafa" }}>
                  {a.label}
                </a>
              ))}
            </span>
          ) : null}
        </div>
      </div>

      <ThemeChrome blocks={header} renderData={renderData} storeName={storeName} />
      <PreviewLinks />
      <main>
        {other}
        <BlockRenderer
          blocks={blocks}
          renderData={renderData}
          context={{
            storeName,
            renderCollectionListing: (options) => (
              <CollectionListingSection collection={sampleCollection().collection} products={sampleCollection().products} page={1} limit={24} rawSort="created_desc" inStockOnly={false} options={options} />
            ),
            renderProductDetail: (options) => <ProductDetailSection product={sampleProductDetail()} options={options} />,
            renderBlogListing: (options) => <BlogListingSection list={sampleBlogList()} categories={sampleBlogCategories()} options={options} />,
            renderBlogPost: (options) => <BlogPostSection post={sampleBlogPost()} options={options} postUrl="https://example.com/blog/sample-post-1" blogTitle="Blog" />,
            renderCartContents: (options) => <CartView cart={sampleCart()} options={options} freeShippingThresholdPaise={299900} />,
          }}
        />
      </main>
      <ThemeChrome blocks={footer} renderData={renderData} storeName={storeName} />
    </div>
  );
}
