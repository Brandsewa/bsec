import {
  evaluateStorefrontAccess,
  generateSitemapXml,
  getStorefrontSitemapUrls,
  platformSiteBlogSitemap,
  platformSitePagesSitemap,
} from "@bs/domain";
import { MARKETING_PAGES } from "@/components/marketing/landing/site-info.ts";
import { isChangelogHost, isPlatformMarketingHost } from "@/server/hosts.ts";
import { server } from "@/server/runtime.ts";
import { siteStatus } from "@/server/site-settings.ts";
import { feedDeniedResponse, isStorefrontFeedAllowed } from "@/server/storefront-feed-access.ts";

export async function GET(req: Request) {
  const headers = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
  };

  try {
    const host =
      req.headers.get("x-forwarded-host") ??
      req.headers.get("host") ??
      "localhost";

    // The changelog is never indexed (ADR-076), so its host has no sitemap.
    if (isChangelogHost(host)) return new Response("Not found", { status: 404 });

    // The platform's own site lists its public pages (home, about, contact, pricing and the legal pages).
    if (isPlatformMarketingHost(host)) {
      const proto = req.headers.get("x-forwarded-proto") ?? "https";
      const origin = `${proto}://${host.split(",")[0]?.trim()}`;
      const site = await siteStatus();
      if (site.mode !== "live" || site.hideFromSearchEngines) return new Response(generateSitemapXml([]), { status: 200, headers: { ...headers, "Cache-Control": "public, max-age=60" } });
      const items = [
        { loc: `${origin}/`, changefreq: "weekly" as const, priority: 1 },
        ...MARKETING_PAGES.map((p) => ({ loc: `${origin}${p.path}`, changefreq: "monthly" as const, priority: 0.6 })),
        ...(await platformSitePagesSitemap(server().rt._db.db, origin)),
        ...(await platformSiteBlogSitemap(server().rt._db.db, origin)),
      ];
      return new Response(generateSitemapXml(items), { status: 200, headers });
    }

    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: req.headers });

    // A store its owner closed has no sitemap at all, and no cache may keep an old one (ADR-075).
    if (access.reason === "closed") return feedDeniedResponse(access);

    // Refuse whenever access is not allowed (covers suspended, provisioning, coming soon, password, maintenance, not found) or noindex.
    if (!isStorefrontFeedAllowed(access)) {
      return new Response(generateSitemapXml([]), {
        status: 200,
        headers,
      });
    }

    const tenantCtx = {
      tenantId: access.tenantId,
      storeStatus: access.mode ?? "live",
      actor: { type: "system" as const },
      roles: ["store_admin"],
      permissions: ["products.read", "settings.write", "content.write"],
      requestId: crypto.randomUUID(),
    };

    const sitemapItems = await getStorefrontSitemapUrls(rt, tenantCtx, host);
    const xml = generateSitemapXml(sitemapItems);

    return new Response(xml, {
      status: 200,
      headers,
    });
  } catch {
    return new Response(generateSitemapXml([]), {
      status: 200,
      headers,
    });
  }
}
