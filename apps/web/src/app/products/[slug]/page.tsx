import { getMarketContext } from "@/server/market.ts";
import { JsonLd } from "@/components/blog/JsonLd.tsx";
import { ProductCustomField, customFieldBody } from "@/components/product/ProductCustomField.tsx";
import { ProductReviewsSection } from "@/components/product/ProductReviewsSection.tsx";
import { ProductShowcaseSchema, filterVisibleBlocks, walkBlocks, type ProductCouponsOptions } from "@bs/blocks";
import { CouponCards } from "@/components/product/CouponCards.tsx";
import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { cacheTag } from "next/cache";
import {
  evaluateStorefrontAccess,
  getStorefrontProduct,
  getStoreSettings,
  getStorefrontSeoSettings,
  generateProductJsonLd,
  generateBreadcrumbJsonLd,
  buildProductSeoMetadata,
  tenantTag,
  buildViewItemEvent,
} from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { getCachedStoreName, getCachedOfferExtras, getCachedProductCustomFields,getCachedStorefrontCoupons, getCachedProductOffers, getCachedRelatedShowcaseData, getCachedStorefrontHomePage, getCachedStorefrontProduct, getCachedThemePage } from "@/server/cached-storefront.ts";
import { BlockRenderer } from "@/components/blocks/BlockRenderer.tsx";
import { DEFAULT_PRODUCT_DETAIL_OPTIONS, ProductDetailSection } from "@/components/product/ProductDetailSection.tsx";
import { LONG_DESCRIPTION_KEY, longDescriptionBody } from "@/components/product/long-description.tsx";
import { ShopEvent } from "@/components/analytics/ShopEvent.tsx";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;

  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: h });

    if (access.tenantId) {
      const tenantCtx = {
        tenantId: access.tenantId,
        storeStatus: access.mode ?? "live",
        actor: { type: "system" as const },
        roles: ["store_admin"],
        permissions: ["products.read", "settings.write"],
        requestId: crypto.randomUUID(),
      };

      const [product, seoSettings, storeSettings, marketCtx] = await Promise.all([
        getStorefrontProduct(rt, tenantCtx, slug),
        getStorefrontSeoSettings(rt, tenantCtx).catch(() => null),
        getStoreSettings(rt, tenantCtx).catch(() => null),
        getMarketContext(access.tenantId).catch(() => null),
      ]);

      if (product) {
        const seoMeta = buildProductSeoMetadata({
          product,
          seoSettings,
          storeSettings,
          storeStatusMode: access.mode,
          noindex: access.noindex,
          host,
          prefix: marketCtx?.prefix,
        });

        return {
          title: seoMeta.title,
          description: seoMeta.description,
          robots: seoMeta.robots,
          openGraph: seoMeta.openGraph,
          twitter: {
            card: seoMeta.openGraph.images ? "summary_large_image" : "summary",
            title: seoMeta.openGraph.title,
            description: seoMeta.openGraph.description,
            ...(seoMeta.openGraph.images ? { images: seoMeta.openGraph.images.map((i) => i.url) } : {}),
          },
          alternates: seoMeta.alternates,
        };
      }
    }
  } catch {
    // Non-fatal fallback
  }

  return {
    title: "Product Not Found",
  };
}

/** The settings of the first Product showcase on a page (looked for through nested blocks), or null. */
function findShowcaseProps(node: unknown): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findShowcaseProps(item);
      if (hit) return hit;
    }
    return null;
  }
  if (node && typeof node === "object") {
    const o = node as { type?: unknown; props?: unknown };
    if (o.type === "ProductShowcase" && o.props && typeof o.props === "object") return { ...(o.props as Record<string, unknown>) };
    for (const value of Object.values(node)) {
      const hit = findShowcaseProps(value);
      if (hit) return hit;
    }
  }
  return null;
}

export default async function ProductDetailPage({ params }: ProductPageProps) {
  const { slug } = await params;

  let host = "localhost";
  let tenantId = "";
  let marketId: string | null = null;
  let marketCurrency = "INR";
  let marketLocale = "en-IN";
  let product: Awaited<ReturnType<typeof getCachedStorefrontProduct>> = null;

  let marketCtx: Awaited<ReturnType<typeof getMarketContext>> | null = null;

  try {
    const h = await headers();
    host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: h });

    if (!access.tenantId) {
      notFound();
    }

    tenantId = access.tenantId;
    marketCtx = await getMarketContext(tenantId);
    marketId = marketCtx.scope;
    marketCurrency = marketCtx.currency;
    marketLocale = marketCtx.locale;
    product = await getCachedStorefrontProduct(tenantId, slug, marketId);
  } catch {
    notFound();
  }

  if (!product) {
    notFound();
  }

  // Set tenant product cache tags for Next.js Cache Components (PLAN §11.6)
  try {
    cacheTag(tenantTag(tenantId, "product", product.id));
    cacheTag(tenantTag(tenantId, "product"));
  } catch {
    // Ignore outside Next.js request context
  }

  const productCacheTag = tenantTag(tenantId, "product", product.id);

  // A trade buyer orders physical goods by purchase order: no retail coupons, offers or "Buy it now" for them (ADR-062).
  const tradeGoods = Boolean(marketCtx?.trade) && product.kind !== "digital";

  const storeUrl = `https://${host}`;
  const storeName = await getCachedStoreName(tenantId).catch(() => undefined);
  // Return policy, shipping options and reviews from the store's own settings; a failure only drops these extras.
  const offerExtras = await getCachedOfferExtras(tenantId, product.id, marketCtx?.market ? { id: marketCtx.market.id, isBase: marketCtx.market.isBase } : null).catch(() => undefined);
  // Structured data and analytics always carry the public price, also on a page a trade buyer is reading (ADR-062).
  const publicProduct = tradeGoods ? ((await getCachedStorefrontProduct(tenantId, slug, marketCtx?.marketId).catch(() => null)) ?? null) : product;
  const productJsonLd = publicProduct ? generateProductJsonLd(publicProduct, storeUrl, marketCtx?.currency, { storeName, urlPrefix: marketCtx?.prefix, extras: offerExtras }) : null;
  // There is no /products index page (it is a 404), so a "Products" crumb would point crawlers at a dead URL.
  // With a main category the trail is Home, category, product (the category page exists, so the crumb resolves); without one it stays two levels.
  const crumbPrefix = marketCtx?.prefix ? (marketCtx.prefix.startsWith("/") ? marketCtx.prefix : `/${marketCtx.prefix}`) : "";
  const breadcrumbsJsonLd = generateBreadcrumbJsonLd([
    { name: "Home", url: storeUrl },
    ...(product.category ? [{ name: product.category.name, url: `${storeUrl}${crumbPrefix}/categories/${product.category.slug}` }] : []),
    { name: product.title, url: `${storeUrl}${crumbPrefix}/products/${product.slug}` },
  ]);

  // The theme's own product page layout, when the store has one; the built-in layout otherwise.
  const template = await getCachedThemePage(tenantId, "product", marketId).catch(() => null);
  const media = template?.renderData?.media ?? {};
  // "Related" product carousels are resolved for this product and laid over the theme page's data.
  // "You may also like" always looks like the home page's product carousel and lists products related to this one: the home
  // carousel's card, arrows and dots settings are copied onto it. The product page keeps its own heading, subtitle and count. The theme's "Reviews"
  // block is only a heading placeholder (the real reviews are drawn below the product's own blocks), so it is left out.
  const homeDesign = template ? await getCachedStorefrontHomePage(tenantId, marketId).then((h) => findShowcaseProps(h.document.blocks)).catch(() => null) : null;
  // The theme's "Reviews" block is where the real reviews are drawn, so the merchant can move them anywhere in the page
  // (inside a section, below other blocks). A theme without one keeps the old place: right after the product's own blocks.
  let hasReviewsBlock = false;
  walkBlocks(filterVisibleBlocks(template?.blocks ?? []), (b) => {
    if (b.type === "Reviews") hasReviewsBlock = true;
  });
  const adaptedBlocks = (template?.blocks ?? [])
    .map((b) => {
      const tabs = Array.isArray(b.props["tabs"]) ? (b.props["tabs"] as Array<{ source?: string }>) : [];
      if (b.type !== "ProductShowcase" || !homeDesign || !tabs.some((t) => t.source === "related")) return b;
      const keep = { title: b.props["title"], subtitle: b.props["subtitle"], tabs: b.props["tabs"], limit: b.props["limit"] };
      return { ...b, props: ProductShowcaseSchema.parse({ ...homeDesign, ...keep }) as Record<string, unknown> };
    });
  const relatedData = template ? await getCachedRelatedShowcaseData(tenantId, product.id, adaptedBlocks, marketId).catch(() => ({})) : {};
  const renderData = template ? { ...template.renderData, data: { ...template.renderData.data, ...relatedData } } : undefined;
  const detail = (options?: Parameters<typeof ProductDetailSection>[0]["options"]) => (
    <ProductDetailSection product={product} options={tradeGoods ? { ...DEFAULT_PRODUCT_DETAIL_OPTIONS, ...options, showBuyNow: false } : options} customFields={customFields} coupons={coupons} offers={offers} paymentImageUrl={options?.paymentImageMediaId ? media[options.paymentImageMediaId] : undefined} currency={marketCurrency} locale={marketLocale} />
  );
  // Custom fields (ADR-034): loaded once for the product and handed to the theme's "Custom field" blocks.
  const customFields = await getCachedProductCustomFields(tenantId, product.id).catch(() => []);
  const customField = (o: { fieldKey: string; showLabel: boolean; label: string }) => {
    const field = customFields.find((f) => f.key === o.fieldKey);
    const body = !field && o.fieldKey === LONG_DESCRIPTION_KEY ? longDescriptionBody(product) : null;
    if (body) {
      return (
        <section className="bs-site-w mx-auto px-4 py-4" data-custom-field={LONG_DESCRIPTION_KEY}>
          {o.showLabel ? <h2 className="mb-2 text-lg font-semibold">{o.label.trim() || "Description"}</h2> : null}
          {body}
        </section>
      );
    }
    return <ProductCustomField field={field} showLabel={o.showLabel} label={o.label} locale={marketLocale} />;
  };
  // Coupon cards: the discounts the store chose to show (Discount > Show on the storefront).
  const coupons = tradeGoods ? [] : await getCachedStorefrontCoupons(tenantId, product.id).catch(() => []);
  // The promotion bar under Add to cart ("Buy 2 Get 1 Free").
  const offers = tradeGoods ? [] : await getCachedProductOffers(tenantId, product.id).catch(() => []);
  const couponCards = (o: ProductCouponsOptions) => (
    <CouponCards coupons={coupons} title={o.title} showCount={o.showCount} showViewAll={o.showViewAll} viewAllLabel={o.viewAllLabel} />
  );
const templateContext = {
    currency: marketCurrency,
    locale: marketLocale,
    renderProductDetail: (options: Parameters<typeof detail>[0]) => detail(options),
    renderProductCustomField: customField,
    // A custom field inside a Tabs block ({{field:key}}): just the value, no wrapper or padding; nothing when the product has none.
    renderCustomFieldValue: (key: string) => {
      const field = customFields.find((f) => f.key === key);
      if (field) return customFieldBody(field, marketLocale);
      return key === LONG_DESCRIPTION_KEY ? longDescriptionBody(product) : null;
    },
    renderProductCoupons: couponCards,
    renderProductReviews: () => (
      <div className="bs-site-w mx-auto w-full px-4 pb-10">
        <ProductReviewsSection productId={product.id} productTitle={product.title} />
      </div>
    ),
  };
  const templateBlocks = adaptedBlocks;
  const coreTypes = new Set(["ProductDetail", "ProductCustomField", "ProductCoupons"]);
  let lastCore = -1;
  // The product's own blocks are often wrapped in a Section or Container, so look inside each top-level block. Looking
  // only at the top level found nothing and drew the reviews above the product.
  templateBlocks.forEach((b, i) => {
    walkBlocks([b], (inner) => {
      if (coreTypes.has(inner.type)) lastCore = i;
    });
  });
  // With a Reviews block in the theme, the blocks render as one list; the old split only applies without one.
  const beforeReviews = hasReviewsBlock ? templateBlocks : templateBlocks.slice(0, lastCore + 1);
  const afterReviews = hasReviewsBlock ? [] : templateBlocks.slice(lastCore + 1);

  return (
    <div data-cache-tag={productCacheTag} className="bs-skin">
      {/* Schema.org Structured Data */}
      {productJsonLd ? <JsonLd data={productJsonLd} /> : null}
      <JsonLd data={breadcrumbsJsonLd} />
      {publicProduct ? <ShopEvent tenantId={tenantId} build={() => buildViewItemEvent(publicProduct, marketCtx?.currency ?? "INR")} /> : null}
      {template ? (
        <>
          <BlockRenderer blocks={beforeReviews} renderData={renderData} context={templateContext} />
          {hasReviewsBlock ? null : (
            <>
              {/* No Reviews block in the theme: reviews follow the product's own blocks; recommendations and anything else come after them. */}
              <div className="bs-site-w mx-auto w-full px-4 pb-10">
                <ProductReviewsSection productId={product.id} productTitle={product.title} />
              </div>
              <BlockRenderer blocks={afterReviews} renderData={renderData} context={templateContext} />
            </>
          )}
        </>
      ) : (
        <>
          {detail()}
        </>
      )}
      {template ? null : (
        <div className="bs-site-w mx-auto w-full px-4 pb-10">
          <ProductReviewsSection productId={product.id} productTitle={product.title} />
        </div>
      )}
    </div>
  );
}
