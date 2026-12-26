import type { Metadata } from "next";
import type { ReactNode } from "react";
import { storefrontSpeculationRulesJson } from "@/lib/speculation-rules.ts";
import { getNonce } from "@/lib/nonce.ts";
import { RuttlWidget } from "@/components/RuttlWidget.tsx";
import { PreviewListener } from "@/components/PreviewListener.tsx";
import { cookies, headers } from "next/headers";
import { cacheTag } from "next/cache";
import { withoutLinksTo, evaluateStorefrontAccess, brandLogoPair, getPublicPlatformBrand, platformSiteHeaderLinks, tenantTag, type getBrandSettings } from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { SiteNavProvider } from "@/components/marketing/home/site-nav.tsx";
import { isChangelogHost, isPlatformMarketingHost } from "@/server/hosts.ts";
import { siteChrome, siteStatus } from "@/server/site-settings.ts";
import { getCachedBrandAssets, getCachedBrandSettings, getCachedConsentConfig, getCachedDefaultPages, getCachedSiteVerification, getCachedFssaiNumber, getCachedWishlistSettings,
  getCachedStoreName, getCachedThemePage, getCachedThemeTokens, getCachedUnpublishedPolicyPaths } from "@/server/cached-storefront.ts";
import { MiniCartConfigProvider, type MiniCartCopy } from "@/components/storefront/MiniCartConfig.tsx";
import { StoreHeader } from "@/components/storefront/StoreHeader.tsx";
import { StoreFooter } from "@/components/storefront/StoreFooter.tsx";
import { ThemeChrome } from "@/components/storefront/ThemeChrome.tsx";
import { WishlistHost } from "@/components/wishlist/WishlistHost.tsx";
import { CUSTOMER_COOKIE_NAME } from "@/server/customer-session.ts";
import { CartBadge } from "@/components/storefront/CartBadge.tsx";
import { SearchModal } from "@/components/storefront/SearchModal.tsx";
import { MobileBottomNav } from "@/components/storefront/MobileBottomNav.tsx";
import { StoreStatusBanner } from "@/components/storefront/StoreStatusBanner.tsx";
import {
  ComingSoonScreen,
  MaintenanceScreen,
  PasswordScreen,
  SuspendedScreen,
  ClosedScreen,
  ProvisioningScreen,
} from "@/components/storefront/StoreStatusScreens.tsx";
import { computeThemeTokens } from "@/components/storefront/theme-tokens.ts";
import { googleFontsHref, themeFontFallbackCss } from "@bs/blocks/theme-vars";
import { WEBSITE_BLOCK_VARS, renderBlockTree, websiteThemeCss } from "@bs/blocks";
import { BannerClient } from "@/components/blocks/BannerClient.tsx";
import { fontSans, fontMono } from "@/lib/fonts.ts";
import { makeThemeBootScript } from "@bs/ui/server";
import { WebThemeProvider } from "@/components/theme/WebThemeProvider.tsx";
import { countryName } from "@bs/contracts/countries";
import { MarketProvider } from "@/components/market/MarketProvider.tsx";
import { getMarketContext, type MarketContext } from "@/server/market.ts";
import { CHANGELOG_HEADER, PATH_HEADER, PIN_ERROR_COOKIE } from "@/lib/market-constants.ts";
import { PincodeGate } from "@/components/market/pincode-gate.tsx";
import { THEMED_PATH_SOURCE } from "@/lib/themed-paths.ts";
import "./globals.css";

const themeBootScript = makeThemeBootScript(THEMED_PATH_SOURCE);
const websiteBlockCss = `.mk{${Object.entries(WEBSITE_BLOCK_VARS).map(([k, v]) => `${k}:${v}`).join(";")}}`;
/** The platform's own site follows the visitor's theme on every path; on a store host only the guarded paths do. */
const marketingThemeBootScript = makeThemeBootScript();

/**
 * Newsletter forms (footer, newsletter block, status screens) are plain HTML posts; without this the shopper lands on the raw JSON
 * reply. This sends them in the background and shows the message under the form. Inline on purpose: it adds nothing to the JS
 * bundle. A form that React already handled (the blog's) is left alone, and without JavaScript the normal post still works.
 */
const newsletterScript = `document.addEventListener("submit",function(e){var f=e.target;if(e.defaultPrevented||!f||!f.action||f.action.indexOf("/api/storefront/newsletter/subscribe")<0)return;e.preventDefault();var b=f.querySelector("button[type=submit]");if(b)b.disabled=true;fetch(f.action,{method:"POST",body:new FormData(f),headers:{Accept:"application/json"}}).then(function(r){return r.json().catch(function(){return null}).then(function(d){return{ok:r.ok&&(!d||d.success!==false),m:d&&d.message}})}).catch(function(){return{ok:false}}).then(function(x){if(b)b.disabled=false;var p=f.nextElementSibling;if(!p||!p.hasAttribute("data-nl-msg")){p=document.createElement("p");p.setAttribute("data-nl-msg","");p.setAttribute("role","status");p.style.cssText="margin:.5rem 0 0;font-size:.8125rem";f.after(p)}if(x.ok)f.reset();p.textContent=x.m||(x.ok?"Subscribed successfully":"Could not subscribe. Please try again.")})});`;

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
    // The platform's own public site is meant to be found: the page sets its title and description.
    if (isPlatformMarketingHost(host) || isChangelogHost(host)) {
      // Website visibility and "hide from search engines" in Super Admin > Storefront > Settings (ADR-042).
      const site = await siteStatus();
      const indexable = site.mode === "live" && !site.hideFromSearchEngines;
      const brand = await getPublicPlatformBrand(server().rt).catch(() => null);
      const icon = brand?.explicit ? brand.tokens.favicon?.url : undefined;
      return {
        title: "BCOM",
        description: "Launch your online store in 10 minutes.",
        robots: { index: indexable, follow: indexable },
        ...(icon ? { icons: { icon } } : {}),
        ...(brand?.explicit
          ? {
              manifest: "/api/brand/manifest",
              openGraph: { title: brand.tokens.identity.name || "BCOM", description: brand.tokens.identity.tagline || "Launch your online store in 10 minutes.", images: [{ url: "/api/brand/og", width: 1200, height: 630 }] },
              twitter: { card: "summary_large_image" as const, images: ["/api/brand/og"] },
              other: { "theme-color": brand.tokens.color.primary },
            }
          : {}),
      };
    }
    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: h });
    const isNoIndex = access.noindex ?? true;
    if (access.tenantId) {
      const [name, assets, verification] = await Promise.all([
        getCachedStoreName(access.tenantId).catch(() => "Store"),
        getCachedBrandAssets(access.tenantId).catch(() => null),
        getCachedSiteVerification(access.tenantId).catch(() => null),
      ]);
      const share = assets?.shareImage;
      const icons = assets?.faviconUrl || assets?.appleTouchIconUrl ? { icons: { ...(assets.faviconUrl ? { icon: assets.faviconUrl } : {}), ...(assets.appleTouchIconUrl ? { apple: assets.appleTouchIconUrl } : {}) } } : {};
      return {
        title: name,
        description: `Shop at ${name}.`,
        robots: isNoIndex ? { index: false, follow: false } : { index: true, follow: true },
        ...icons,
        manifest: "/manifest.webmanifest",
        ...(verification ? { verification: { google: verification } } : {}),
        // Pages that set their own openGraph replace this object: they add the share image back with withShareImage.
        openGraph: { type: "website", siteName: name, ...(share ? { images: [{ url: share.url, ...(share.width ? { width: share.width } : {}), ...(share.height ? { height: share.height } : {}) }] } : {}) },
        twitter: { card: share ? "summary_large_image" : "summary", ...(share ? { images: [share.url] } : {}) },
      };
    }
    return {
      title: "BCOM",
      description: "Launch your online store in 10 minutes.",
      robots: isNoIndex ? { index: false, follow: false } : { index: true, follow: true },
    };
  } catch {
    return {
      title: "BCOM",
      description: "Launch your online store in 10 minutes.",
      robots: { index: false, follow: false },
    };
  }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce for this request (src/lib/csp.ts): every script we render carries it.
  const nonce = await getNonce();
  // bcom.si and www.bcom.si are the platform's marketing site and signup, not a store: no store gate,
  // header, footer or "coming soon" screen. (Without this the page was always hidden behind "Opening Soon".)
  let isMarketing = false;
  let marketingHost = "";
  try {
    const h = await headers();
    marketingHost = h.get("x-forwarded-host") ?? h.get("host") ?? "";
    // The changelog host (ADR-076) is the platform's own too: no store gate or store chrome.
    isMarketing = isPlatformMarketingHost(marketingHost) || isChangelogHost(marketingHost) || h.get(CHANGELOG_HEADER) === "1";
  } catch {
    // no request context (static build): treat as a store host, as before
  }
  if (isMarketing) {
    // A failed read keeps the built-in links; the marketing site must not depend on this query.
    const chrome = await siteChrome().catch(() => ({ header: null, announcement: null, footer: null, theme: null }));
    const design = websiteThemeCss(chrome.theme);
    // Validated hex-only CSS built from the Super Admin brand; empty until a brand is saved.
    const brand = await getPublicPlatformBrand(server().rt).catch(() => null);
    const brandCss = brand?.explicit ? `${brand.css}${brand.tokens.font !== "system" ? "body{font-family:var(--brand-font)}" : ""}` : "";
    const navLinks = await platformSiteHeaderLinks(server().rt._db.db, chrome.header?.menuHandle ?? "header").catch(() => null);
    const announcement = chrome.announcement
      ? renderBlockTree([{ id: "site-announcement", type: "Banner", version: 1, props: chrome.announcement }], { renderBanner: ({ children }) => <BannerClient>{children}</BannerClient> })
      : null;
    return (
      <html lang="en" suppressHydrationWarning className={`${fontSans.variable} ${fontMono.variable}`}>
        <head>
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: marketingThemeBootScript }} />
          {/* The store widgets read --bs-*; on the website they follow its own palette (light and dark). */}
          <style dangerouslySetInnerHTML={{ __html: websiteBlockCss + design.css + brandCss }} />
          {design.fontsHref ? <link rel="stylesheet" href={design.fontsHref} /> : null}
        </head>
        <body className="min-h-dvh antialiased">
          <WebThemeProvider always>
            <SiteNavProvider links={navLinks} header={chrome.header} announcement={announcement} brandLogo={brand?.explicit ? brandLogoPair(brand.tokens) : null}>{children}</SiteNavProvider>
          </WebThemeProvider>
          <PreviewListener />
          <RuttlWidget host={marketingHost} nonce={nonce} />
        </body>
      </html>
    );
  }

  let access: Awaited<ReturnType<typeof evaluateStorefrontAccess>>;
  let brandSettings: Awaited<ReturnType<typeof getBrandSettings>> | null = null;
  let storeName = "Store";
  // Set when the store uses the theme system (activated a library theme / saved theme settings);
  // otherwise its Branding settings keep deciding the look, exactly as before.
  let activeThemeTokens: Record<string, unknown> | null = null;
  let miniCartCopy: MiniCartCopy | undefined;
  let themeHeader: Awaited<ReturnType<typeof getCachedThemePage>> = null;
  let themeFooter: Awaited<ReturnType<typeof getCachedThemePage>> = null;
  let deadPolicyLinks: string[] = [];
  let marketCtx: MarketContext | null = null;
  let requestPath = "/";
  let requestHost = "localhost";
  let pinError: string | null = null;
  let consentConfig: Awaited<ReturnType<typeof getCachedConsentConfig>> = null;

  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";

    const { rt } = server();

    access = await evaluateStorefrontAccess(rt, host, { headers: h });
    requestHost = host;
    requestPath = h.get(PATH_HEADER) ?? "/";

    if (access.tenantId) {
      marketCtx = await getMarketContext(access.tenantId).catch(() => null);
      if (marketCtx?.regionState.needsPincode) pinError = (await cookies()).get(PIN_ERROR_COOKIE)?.value ?? null;
      storeName = await getCachedStoreName(access.tenantId).catch(() => "Store");
      // In M3, retrieve published brand settings and theme tokens using tenant context with Cache Components
      try {
        brandSettings = await getCachedBrandSettings(access.tenantId);

        // Set tenant shell and theme cache tags for Next.js Cache Components (PLAN §11.6)
        try {
          cacheTag(tenantTag(access.tenantId, "theme"));
          cacheTag(tenantTag(access.tenantId, "store-shell"));
          cacheTag(tenantTag(access.tenantId, "nav"));
        } catch {
          // Ignore outside Next.js request context
        }
      } catch {
        // Fallback to null brand settings
      }

      consentConfig = await getCachedConsentConfig(access.tenantId).catch(() => null);
      miniCartCopy = await getCachedDefaultPages(access.tenantId).then((d) => d.miniCart).catch(() => undefined);

      try {
        [activeThemeTokens, themeHeader, themeFooter] = await Promise.all([
          getCachedThemeTokens(access.tenantId),
          getCachedThemePage(access.tenantId, "header"),
          getCachedThemePage(access.tenantId, "footer"),
        ]);
        // A footer or header never offers a policy the store has not published: that address answers "not found".
        deadPolicyLinks = await getCachedUnpublishedPolicyPaths(access.tenantId).catch(() => []);
        if (themeHeader) themeHeader = withoutLinksTo(themeHeader, deadPolicyLinks);
        if (themeFooter) themeFooter = withoutLinksTo(themeFooter, deadPolicyLinks);
      } catch {
        // Built-in header, footer and Branding colours apply
      }
    }
  } catch {
    // If db/server is unconfigured during static build, fallback to allowed default
    access = {
      allowed: true,
      httpStatus: 200,
      mode: "live",
    };
  }

  // Derive theme tokens
  const themeVars = activeThemeTokens ? computeThemeTokens(null, activeThemeTokens) : computeThemeTokens(brandSettings, null);
  const fontsHref = googleFontsHref(activeThemeTokens);
  const fontFallbackCss = themeFontFallbackCss(activeThemeTokens);

  // Render blocked screens when access is not allowed and not in bypass mode
  if (!access.allowed && !access.isBypass) {
    let screenContent: ReactNode;

    if (access.reason === "coming_soon" || access.mode === "coming_soon") {
      screenContent = (
        <ComingSoonScreen
          headline={access.headline}
          launchAt={access.launchAt}
          showCountdown={access.showCountdown}
          collectEmails={access.collectEmails}
        />
      );
    } else if (access.reason === "maintenance" || access.mode === "maintenance") {
      screenContent = <MaintenanceScreen message={access.message} />;
    } else if (access.reason === "password_required" || access.mode === "password") {
      screenContent = <PasswordScreen />;
    } else if (access.reason === "closed" || access.tenantStatus === "closed") {
      screenContent = <ClosedScreen />;
    } else if (access.reason === "suspended" || access.tenantStatus === "suspended") {
      screenContent = <SuspendedScreen />;
    } else if (access.reason === "provisioning" || access.tenantStatus === "provisioning") {
      screenContent = <ProvisioningScreen />;
    } else {
      screenContent = <ComingSoonScreen headline={access.headline} />;
    }

    return (
      <html lang="en" suppressHydrationWarning className={`${fontSans.variable} ${fontMono.variable}`} style={themeVars as React.CSSProperties}>
        <head>
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        </head>
        <body className="min-h-dvh antialiased">
          <WebThemeProvider>{screenContent}</WebThemeProvider>
        </body>
      </html>
    );
  }

  const logoWidth = typeof brandSettings?.logoWidth === "number" ? brandSettings.logoWidth : 150;
  // The Branding logo for the theme's header (the same one the page head uses).
  const brandLogoUrl = access.tenantId ? await getCachedBrandAssets(access.tenantId).then((a) => a.logoUrl, () => null) : null;

  // Hearts are always in the markup and shown by this attribute (ADR-059); "member" tells the one listener to use the account.
  // India: a verified FSSAI number is shown under every footer, the store's own theme footer included (ADR-077).
  const fssaiNumber = access.tenantId ? await getCachedFssaiNumber(access.tenantId).catch(() => null) : null;

  const wishlist = access.tenantId ? await getCachedWishlistSettings(access.tenantId).catch(() => null) : null;
  const wishlistState = wishlist?.enabled ? ((await cookies()).has(CUSTOMER_COOKIE_NAME) ? "member" : "guest") : undefined;

  return (
    <html lang="en" suppressHydrationWarning className={`${fontSans.variable} ${fontMono.variable}`} style={themeVars as React.CSSProperties}>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: newsletterScript }} />
        <script type="speculationrules" nonce={nonce} dangerouslySetInnerHTML={{ __html: storefrontSpeculationRulesJson() }} />
        <script src="/bsa.js" nonce={nonce} async />
        {consentConfig ? (
          <>
            {/* The store's cookie banner (ADR-047). The JSON is escaped so merchant text can never close the tag. */}
            <script id="bs-consent-cfg" type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify(consentConfig).replace(/</g, "\\u003c") }} />
            <script src="/bsc.js" nonce={nonce} async />
          </>
        ) : null}
        {fontsHref ? (
          <>
            {/* Open the font connections while the stylesheet is still being fetched (it is render-blocking). */}
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
            {fontFallbackCss ? <style dangerouslySetInnerHTML={{ __html: fontFallbackCss }} /> : null}
            <link rel="stylesheet" href={fontsHref} precedence="default" />
          </>
        ) : null}
        {marketCtx && marketCtx.markets.length > 1
          ? [
              ...marketCtx.markets.map((m) => (
                <link key={m.id} rel="alternate" hrefLang={m.locale ?? (m.currency === "USD" ? "en-US" : m.currency === "CAD" ? "en-CA" : "en-IN")} href={`https://${requestHost}${m.pathPrefix ?? ""}${requestPath}`} />
              )),
              <link key="x-default" rel="alternate" hrefLang="x-default" href={`https://${requestHost}${requestPath}`} />,
            ]
          : null}
      </head>
      <body className="flex min-h-dvh flex-col antialiased" data-wishlist={wishlistState}>
        <WebThemeProvider>
          <MarketProvider value={{ currency: marketCtx?.currency ?? "INR", locale: marketCtx?.locale ?? "en-IN", country: marketCtx?.country, prefix: marketCtx?.prefix ?? "", ...(marketCtx && marketCtx.markets.length > 1 && marketCtx.market ? { markets: marketCtx.markets.map((m) => ({ handle: m.handle, name: m.name, currency: m.currency, countries: m.countries.map((code) => ({ code, name: countryName(code) })) })), currentHandle: marketCtx.market.handle, path: requestPath } : {}) }}>
          <MiniCartConfigProvider copy={miniCartCopy}>
          {marketCtx?.regionState.needsPincode ? <PincodeGate error={pinError} /> : null}
          <StoreStatusBanner isBypass={access.isBypass} mode={access.mode} />
          {themeHeader ? (
            <ThemeChrome blocks={themeHeader.blocks} renderData={themeHeader.renderData} storeName={storeName} logoUrl={brandLogoUrl} currency={marketCtx?.currency ?? "INR"} locale={marketCtx?.locale ?? "en-IN"} />
          ) : (
            <StoreHeader storeName={storeName} logoWidth={logoWidth} hidden={deadPolicyLinks} />
          )}
          <main className="flex-1">{children}</main>
          {themeFooter ? (
            <ThemeChrome blocks={themeFooter.blocks} renderData={themeFooter.renderData} storeName={storeName} currency={marketCtx?.currency ?? "INR"} locale={marketCtx?.locale ?? "en-IN"} />
          ) : (
            <StoreFooter storeName={storeName} hidden={deadPolicyLinks} />
          )}
          {fssaiNumber ? <p className="border-t border-border px-4 py-3 text-center text-xs text-muted-foreground">FSSAI Lic. No. {fssaiNumber}</p> : null}
          <SearchModal />
          <CartBadge dock />
          {wishlistState ? <WishlistHost /> : null}
          {themeHeader ? <MobileBottomNav /> : null}
          </MiniCartConfigProvider>
          </MarketProvider>
        </WebThemeProvider>
        <PreviewListener />
        <RuttlWidget host={requestHost} nonce={nonce} />
      </body>
    </html>
  );
}
