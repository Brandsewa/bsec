import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { themeChromeIdentity, withThemeLogoFallback } from "@/lib/theme-brand.ts";
import {
  tenantTag,
  getStorefrontProduct,
  getWishlistSettings,
  getStatePricingScope,
  type StatePricingScope,
  getStorefrontCollection,
  getStorefrontAllProducts,
  getStorefrontCategory,
  listStorefrontCategories,
  getStorefrontCustomFields,
  getStorefrontCoupons,
  getStorefrontProductOffers,
  type StorefrontProductOffer,
  getBlogMagazine,
  getBlogSidebar,
  type StorefrontCoupon,
  type StorefrontCustomField,
  getStorefrontHomePage,
  getStorefrontPage,
  getStorefrontPageByPath,
  getBrandSettings,
  getStorefrontBrandAssets,
  getStorefrontOfferExtras,
  getStorefrontThemePage,
  getStorefrontThemeTokens,
  THEME_SYSTEM_PAGES,
  type ThemeSystemPageKey,
  resolvePageRenderData,
  resolveRelatedBlockData,
  getStorefrontFssaiNumber,
  getStoreSettings,
  listPublicBlogPosts,
  listPublicBlogCategories,
  getPublicBlogPost,
  listBlogForFeed,
  type PublicBlogListQuery,
  type CatalogListingOptions,
  type StorefrontProductDetail,
  type StorefrontCollectionDetail,
  type StorefrontCategoryDetail,
  type StorefrontCategoryCard,
  type TenantContext,
  listStorefrontMarkets,
  type StorefrontMarket,
  getStorefrontConsentConfig,
  getStorefrontSiteVerification,
  getProductFeedItems,
  getUnpublishedPolicyPaths,
  isStorefrontPathMissing,
  type FeedItem,
} from "@bs/domain";
import type { PublicConsentConfig } from "@bs/contracts";
import { renderBlockDocument, resolveDefaultPages, walkBlocks, type BlockInstance } from "@bs/blocks";
import { server } from "./runtime.ts";

/**
 * These loaders rely entirely on Next.js Cache Components ("use cache" + cacheTag()):
 * Next itself memoizes the function's return value keyed by its arguments and invalidates it
 * when revalidateTag() is called with a matching tag (see packages/domain/src/cache-invalidation.ts
 * for the write side). There must be no second, hand-rolled cache layer here — a manual Map on
 * top of "use cache" creates two independently-invalidated caches that can silently disagree, and
 * (being process-local, unbounded, in-memory) is wrong for anything beyond a single dev process.
 * cacheTag() is called unconditionally: outside a real Next cache scope (e.g. a plain unit test
 * importing this module directly) it throws, which is the correct signal that the caller isn't
 * exercising a real "use cache" context — don't swallow it silently.
 */

/**
 * Helper to build standard tenant context for cached storefront reads.
 */
function createStorefrontTenantContext(tenantId: string, marketId?: string | null): TenantContext {
  // The scope is a market id, optionally followed by "@XX", the State Pricing app's state (base market only, ADR-044),
  // or "#<id>", a trade buyer's price list (ADR-062).
  // It is an argument of every cached loader below, so two markets or two states never share a cache entry.
  const hash = marketId?.indexOf("#") ?? -1;
  const tradePriceList = hash >= 0 ? (marketId as string).slice(hash + 1) : null;
  const rest = hash >= 0 ? (marketId as string).slice(0, hash) || null : marketId;
  const at = rest?.indexOf("@") ?? -1;
  const region = at >= 0 ? (rest as string).slice(at + 1) : null;
  const realMarketId = at >= 0 ? (rest as string).slice(0, at) || null : rest;
  return {
    tenantId,
    storeStatus: "live",
    actor: { type: "system" as const },
    roles: ["store_admin"],
    permissions: ["products.read", "settings.write", "content.write", "theme.publish"],
    requestId: crypto.randomUUID(),
    // The market is an argument of every cached loader below, so it is part of the cache key: two markets never share a price (ADR-040).
    marketId: realMarketId ?? null,
    priceRegion: region,
    tradePriceList,
  };
}

/** The markets a shopper can pick (base + active). Tagged like the rest of the shell, so a market edit refreshes it. */
export async function getCachedStorefrontMarkets(tenantId: string): Promise<StorefrontMarket[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return listStorefrontMarkets(rt, tenantId);
}

/** Whether the State Pricing app is active for the store, and its mode. Tagged like the shell, so install and settings changes refresh it. */
export async function getCachedWishlistSettings(tenantId: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return getWishlistSettings(rt._db.db, tenantId);
}

/** Whether the State Pricing app is active for the store, and its mode. */
export async function getCachedStatePricingScope(tenantId: string): Promise<StatePricingScope> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return getStatePricingScope(rt, tenantId);
}

export async function getCachedStorefrontProduct(
  tenantId: string,
  slug: string,
  marketId?: string | null,
): Promise<StorefrontProductDetail | null> {
  "use cache";
  // Tag before the lookup: a "not found" (e.g. a draft that is published later) must be invalidated too.
  cacheTag(tenantTag(tenantId, "product"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const product = await getStorefrontProduct(rt, tenantCtx, slug);

  if (product) {
    cacheTag(tenantTag(tenantId, "product", product.id));
  }

  return product;
}

export async function getCachedStorefrontCollection(
  tenantId: string,
  slug: string,
  options?: CatalogListingOptions,
  marketId?: string | null,
): Promise<StorefrontCollectionDetail | null> {
  "use cache";
  cacheTag(tenantTag(tenantId, "collection"));
  // A collection page lists products, so product changes must refresh it too.
  cacheTag(tenantTag(tenantId, "product"));
  // Filter menu changes also invalidate collection listings.
  cacheTag(tenantTag(tenantId, "nav"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const res = await getStorefrontCollection(rt, tenantCtx, slug, options);

  if (res?.collection) {
    cacheTag(tenantTag(tenantId, "collection", res.collection.id));
  }

  return res;
}

/** The all-products listing (`/products/all`): every listed product, filtered, sorted and paged like a collection. */
export async function getCachedStorefrontAllProducts(
  tenantId: string,
  options?: CatalogListingOptions,
  marketId?: string | null,
): Promise<StorefrontCollectionDetail | null> {
  "use cache";
  cacheTag(tenantTag(tenantId, "product"));
  // Filter menu changes also invalidate listings.
  cacheTag(tenantTag(tenantId, "nav"));
  const { rt } = server();
  return getStorefrontAllProducts(rt, createStorefrontTenantContext(tenantId, marketId), options);
}

/** The coupons the store shows on product pages. Short-lived: a discount edit shows within a minute. */
export async function getCachedStorefrontCoupons(tenantId: string, productId?: string): Promise<StorefrontCoupon[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "product"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  return getStorefrontCoupons(rt, createStorefrontTenantContext(tenantId), "INR", productId);
}

/** The automatic buy-x-get-y offers a shopper can earn on this product, for the promotion bar. Short-lived like the coupons. */
export async function getCachedProductOffers(tenantId: string, productId: string): Promise<StorefrontProductOffer[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "product"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  return getStorefrontProductOffers(rt, createStorefrontTenantContext(tenantId), "INR", productId);
}

/** The custom fields to show for one product (ADR-034), refreshed with the product and with field changes. */
export async function getCachedProductCustomFields(tenantId: string, productId: string): Promise<StorefrontCustomField[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "product", productId));
  cacheTag(tenantTag(tenantId, "product"));
  const { rt } = server();
  return getStorefrontCustomFields(rt, createStorefrontTenantContext(tenantId), { resourceType: "product", resourceId: productId });
}

/** All visible categories for the /categories page, cached under the category and product tags (PLAN §11.6). */
export async function getCachedStorefrontCategories(tenantId: string): Promise<StorefrontCategoryCard[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "category"));
  cacheTag(tenantTag(tenantId, "product"));
  const { rt } = server();
  return listStorefrontCategories(rt, createStorefrontTenantContext(tenantId));
}

export async function getCachedStorefrontCategory(
  tenantId: string,
  slug: string,
  options?: CatalogListingOptions,
  marketId?: string | null,
): Promise<StorefrontCategoryDetail | null> {
  "use cache";
  cacheTag(tenantTag(tenantId, "category"));
  cacheTag(tenantTag(tenantId, "product"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const res = await getStorefrontCategory(rt, tenantCtx, slug, options);

  if (res?.category) {
    cacheTag(tenantTag(tenantId, "category", res.category.id));
  }

  return res;
}

/**
 * Resolves store data + media URLs for a page's data-driven blocks inside the same cached
 * scope as the page, and tags it so product/collection edits refresh the page. Pages without
 * data blocks get no extra tags.
 */
async function loadRenderData(tenantId: string, tenantCtx: TenantContext, document: unknown) {
  const rendered = renderBlockDocument(document);
  if (!rendered.success) return { data: {}, media: {} };
  let needsCatalog = false;
  let needsNav = false;
  let needsBlog = false;
  walkBlocks(rendered.blocks as BlockInstance[], (b) => {
    if (b.type === "BlogShowcase") needsBlog = true;
    // Review changes invalidate the product tags (cache-invalidation.ts review_updated), so the widget follows them.
    if (b.type === "ReviewsMarquee") needsCatalog = true;
    if (b.type === "CollectionGrid" || b.type === "CollectionShowcase" || b.type === "ProductShowcase") needsCatalog = true;
    if (b.type === "SiteHeader" || b.type === "SiteFooter") needsNav = true;
    // Lookbook app (ADR-079): product edits refresh it, and so does editing a lookbook or switching the app (theme tag).
    if (b.type === "RunwayLookbook" || b.type === "RailSlider") {
      needsCatalog = true;
      cacheTag(tenantTag(tenantId, "theme"));
    }
  });
  if (needsCatalog) {
    cacheTag(tenantTag(tenantId, "product"));
    cacheTag(tenantTag(tenantId, "collection"));
    cacheTag(tenantTag(tenantId, "category"));
  }
  if (needsNav) {
    cacheTag(tenantTag(tenantId, "nav"));
  }
  if (needsBlog) {
    // A page with a Recent Posts widget refreshes when posts change. The worker cannot revalidate tags, so scheduled
    // posts appear through a short lifetime instead (ADR-033).
    cacheTag(tenantTag(tenantId, "blog"));
    cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  }
  const { rt } = server();
  return resolvePageRenderData(rt, tenantCtx, rendered.blocks);
}

export async function getCachedStorefrontHomePage(tenantId: string, marketId?: string | null) {
  "use cache";
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const home = await getStorefrontHomePage(rt, tenantCtx);

  cacheTag(tenantTag(tenantId, "page", "home"));
  cacheTag(tenantTag(tenantId, "store-shell"));

  const renderData = await loadRenderData(tenantId, tenantCtx, home.document);
  return { ...home, renderData };
}

export async function getCachedStorefrontPage(tenantId: string, slug: string, marketId?: string | null) {
  "use cache";
  // Tag before the lookup so a page that did not exist yet (or was unpublished) refreshes when it is published.
  cacheTag(tenantTag(tenantId, "page", slug));
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const page = await getStorefrontPage(rt, tenantCtx, slug);
  if (!page) return page;

  const renderData = await loadRenderData(tenantId, tenantCtx, page.document);
  return { ...page, renderData };
}

export async function getCachedStorefrontPageByPath(tenantId: string, pathSegments: string[], marketId?: string | null) {
  "use cache";
  const targetSlug = pathSegments[pathSegments.length - 1];
  if (targetSlug) {
    cacheTag(tenantTag(tenantId, "page", targetSlug));
  }
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const result = await getStorefrontPageByPath(rt, tenantCtx, pathSegments);
  if (!result) return null;

  const renderData = await loadRenderData(tenantId, tenantCtx, result.page.document);
  return { ...result, renderData };
}

export async function getCachedBrandSettings(tenantId: string) {
  "use cache";
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId);
  const settings = await getBrandSettings(rt, tenantCtx);

  cacheTag(tenantTag(tenantId, "theme"));
  cacheTag(tenantTag(tenantId, "store-shell"));
  cacheTag(tenantTag(tenantId, "nav"));

  return settings;
}

/**
 * Logo, favicon, apple touch icon and default share image for the page head and structured data (docs/SEO-GEO-AEO-PLAN.md
 * Phase 2). Refreshed when the brand is published or the SEO settings change.
 */
export async function getCachedBrandAssets(tenantId: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "theme"));
  cacheTag(tenantTag(tenantId, "store-shell"));
  cacheTag(tenantTag(tenantId, "seo"));
  const assets = await getStorefrontBrandAssets(server().rt, tenantId);
  if (assets.logoUrl && assets.shareImage) return assets;
  // Logo kept only in the theme header or footer: use it so the page head and the Organization schema still have one.
  const [header, footer] = await Promise.all([getCachedThemePage(tenantId, "header").catch(() => null), getCachedThemePage(tenantId, "footer").catch(() => null)]);
  return withThemeLogoFallback(assets, themeChromeIdentity(header, footer).logoUrl);
}

/**
 * Return policy, shipping options and newest reviews for one product's structured data. Reviews refresh with the product tag;
 * return and shipping settings have no cache tag, so the entry also expires on its own within the hour.
 */
export async function getCachedOfferExtras(tenantId: string, productId: string, market: { id: string; isBase: boolean } | null) {
  "use cache";
  cacheTag(tenantTag(tenantId, "product", productId));
  cacheTag(tenantTag(tenantId, "store-shell"));
  cacheLife({ stale: 30, revalidate: 300, expire: 3600 });
  return getStorefrontOfferExtras(server().rt, tenantId, { productId, market: market ?? undefined });
}

/** The store's public name (header, footer, page title). Invalidated with the rest of the store shell. */
export async function getCachedStoreName(tenantId: string): Promise<string> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  const settings = await getStoreSettings(rt, createStorefrontTenantContext(tenantId));
  return settings.storeName;
}

/** The store's verified FSSAI number for the footer (ADR-077), or null. */
export async function getCachedFssaiNumber(tenantId: string): Promise<string | null> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return getStorefrontFssaiNumber(rt, tenantId);
}

/** The cookie banner config (null when the store has no banner). Refreshed with the store shell when privacy settings are saved. */
export async function getCachedConsentConfig(tenantId: string): Promise<PublicConsentConfig | null> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return getStorefrontConsentConfig(rt, tenantId);
}

/** The store's Search Console code for the page head, or null. Refreshed when privacy settings are saved. */
export async function getCachedSiteVerification(tenantId: string): Promise<string | null> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return getStorefrontSiteVerification(rt, tenantId);
}

/**
 * A store's header, footer, product or collection layout (published blocks plus the data its
 * widgets need), or null when the store has none and the built-in layout applies. Tagged with
 * the page's own tag so publishing it in the editor refreshes every page that uses it.
 */
/**
 * Product page: the data of the theme's Product showcase blocks that list related products, for one product. Refreshes when
 * products or collections change, like the rest of the product page.
 */
export async function getCachedRelatedShowcaseData(tenantId: string, productId: string, blocks: BlockInstance[], marketId?: string | null) {
  "use cache";
  cacheTag(tenantTag(tenantId, "product"));
  cacheTag(tenantTag(tenantId, "collection"));
  const { rt } = server();
  return resolveRelatedBlockData(rt, createStorefrontTenantContext(tenantId, marketId), { productId, blocks });
}

export async function getCachedThemePage(tenantId: string, key: ThemeSystemPageKey, marketId?: string | null) {
  "use cache";
  cacheTag(tenantTag(tenantId, "page", THEME_SYSTEM_PAGES[key].slug));
  if (key === "header" || key === "footer") {
    cacheTag(tenantTag(tenantId, "nav"));
  }
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId, marketId);
  const page = await getStorefrontThemePage(rt, tenantCtx, key);
  if (!page) return null;
  const renderData = await loadRenderData(tenantId, tenantCtx, { version: 1, blocks: page.blocks });
  return { blocks: page.blocks, renderData };
}

/**
 * The Collection Archive (/collections): the theme's archive template when the store has one, else a default
 * layout of a single "list every published collection" grid. Same cache tags as the collection pages.
 */
export async function getCachedCollectionsArchive(tenantId: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "page", THEME_SYSTEM_PAGES.collections.slug));
  cacheTag(tenantTag(tenantId, "collection"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId);
  const page = await getStorefrontThemePage(rt, tenantCtx, "collections");
  const blocks: BlockInstance[] = page?.blocks ?? [
    { id: "default-archive", type: "CollectionGrid", version: 1, props: { title: "Collections", subtitle: "Browse everything we sell.", collectionSlugs: [], showAll: true, columns: "3" } },
  ];
  const renderData = await loadRenderData(tenantId, tenantCtx, { version: 1, blocks });
  return { blocks, renderData, usesTheme: Boolean(page), seo: page?.seo ?? null };
}

/**
 * The Category Archive (/categories) uses the same theme template as the Collection Archive (one page in the theme
 * editor, "Collection and category archive"): every CollectionGrid in it lists the store's active categories instead.
 */
export async function getCachedCategoriesArchive(tenantId: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "page", THEME_SYSTEM_PAGES.collections.slug));
  cacheTag(tenantTag(tenantId, "category"));
  const { rt } = server();
  const tenantCtx = createStorefrontTenantContext(tenantId);
  const page = await getStorefrontThemePage(rt, tenantCtx, "collections");
  const blocks: BlockInstance[] = structuredClone(
    page?.blocks ?? [
      { id: "default-archive", type: "CollectionGrid", version: 1, props: { title: "Shop by category", subtitle: "Find exactly what you are looking for.", collectionSlugs: [], showAll: true, columns: "3" } },
    ],
  );
  walkBlocks(blocks, (b) => {
    if (b.type === "CollectionGrid" || b.type === "CollectionShowcase") b.props = { ...b.props, source: "categories", showAll: true };
  });
  const renderData = await loadRenderData(tenantId, tenantCtx, { version: 1, blocks });
  return { blocks, renderData, usesTheme: Boolean(page), seo: page?.seo ?? null };
}

/** Copy and switches for the default pages (checkout, order success, payment failed, search, 404); built-in text when the store's theme sets none. */
export async function getCachedDefaultPages(tenantId: string) {
  const tokens = await getCachedThemeTokens(tenantId).catch(() => null);
  return resolveDefaultPages(tokens?.["defaultPages"]);
}

/** Theme tokens when the store uses the theme system (see THEME_TOKENS_SOURCE), else null. */
export async function getCachedThemeTokens(tenantId: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "theme"));
  cacheTag(tenantTag(tenantId, "store-shell"));
  const { rt } = server();
  return getStorefrontThemeTokens(rt, createStorefrontTenantContext(tenantId));
}

/**
 * Blog archive data (/blog, /blog/page/n, category pages). Tagged `blog`; the lifetime is short because the
 * worker's scheduled-publish job cannot revalidate tags (ADR-033), so a scheduled post shows within about a minute.
 */
export async function getCachedBlogList(tenantId: string, query: PublicBlogListQuery) {
  "use cache";
  cacheTag(tenantTag(tenantId, "blog"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  const ctx = createStorefrontTenantContext(tenantId);
  const [list, categories] = await Promise.all([listPublicBlogPosts(rt, ctx, query), listPublicBlogCategories(rt, ctx)]);
  return { list, categories };
}

/** The magazine blog index data (latest posts and a row per category). */
export async function getCachedBlogMagazine(tenantId: string, opts: { latest: number; perCategory: number }) {
  "use cache";
  cacheTag(tenantTag(tenantId, "blog"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  return getBlogMagazine(rt, createStorefrontTenantContext(tenantId), opts);
}

/** Featured posts and categories for the post page sidebar. */
export async function getCachedBlogSidebar(tenantId: string, featured: number) {
  "use cache";
  cacheTag(tenantTag(tenantId, "blog"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  return getBlogSidebar(rt, createStorefrontTenantContext(tenantId), { featured });
}

export async function getCachedBlogPost(tenantId: string, slug: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "blog"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  const res = await getPublicBlogPost(rt, createStorefrontTenantContext(tenantId), slug);
  if (res.kind === "post") cacheTag(tenantTag(tenantId, "blog", res.post.id));
  return res;
}

export async function getCachedBlogFeed(tenantId: string) {
  "use cache";
  cacheTag(tenantTag(tenantId, "blog"));
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  return listBlogForFeed(rt, createStorefrontTenantContext(tenantId), 20);
}

/** Policy, About and Contact addresses to leave out of menus and footers. Publishing a policy refreshes the store shell, so this follows. */
export async function getCachedUnpublishedPolicyPaths(tenantId: string): Promise<string[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "store-shell"));
  // The platform can switch the policies feature without touching the store, so this is kept short.
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  const { rt } = server();
  // The built-in menus also offer About and Contact, which exist only when the store has those pages.
  const [policies, about, contact] = await Promise.all([getUnpublishedPolicyPaths(rt, tenantId), isStorefrontPathMissing(rt, tenantId, "/pages/about"), isStorefrontPathMissing(rt, tenantId, "/pages/contact")]);
  return [...policies, ...(about ? ["/about", "/pages/about"] : []), ...(contact ? ["/contact", "/pages/contact"] : [])];
}

/** The Google product feed's items (docs/AGENT-READINESS-PLAN.md B1). Stock moves without an edit, so it also expires. */
export async function getCachedProductFeedItems(tenantId: string, baseUrl: string, storeName: string): Promise<FeedItem[]> {
  "use cache";
  cacheTag(tenantTag(tenantId, "product"));
  cacheTag(tenantTag(tenantId, "store-shell"));
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  const { rt } = server();
  return getProductFeedItems(rt, tenantId, { baseUrl, storeName });
}
