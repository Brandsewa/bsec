import { evaluateStorefrontAccess, getStoreSettings, renderProductFeedXml } from "@bs/domain";
import { isPlatformMarketingHost } from "@/server/hosts.ts";
import { getCachedProductFeedItems } from "@/server/cached-storefront.ts";
import { server } from "@/server/runtime.ts";

const notFound = () => new Response("Not found", { status: 404 });

/**
 * /feeds/google.xml: the store's products for Google Merchant Center. It holds only what the product pages already show,
 * and follows the sitemap's visibility rules: a store that is hidden, not live or not found has no feed.
 */
export async function GET(req: Request) {
  try {
    const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost").split(",")[0]?.trim() || "localhost";
    if (isPlatformMarketingHost(host)) return notFound();

    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: req.headers });
    const blockedModes = ["coming_soon", "password", "maintenance", "suspended"];
    if (!access.tenantId || access.noindex === true || (access.mode && blockedModes.includes(access.mode))) return notFound();

    const ctx = {
      tenantId: access.tenantId,
      storeStatus: access.mode ?? "live",
      actor: { type: "system" as const },
      roles: ["store_admin"],
      permissions: ["settings.write"],
      requestId: crypto.randomUUID(),
    };
    const store = await getStoreSettings(rt, ctx).catch(() => null);
    const storeName = store?.storeName ?? "Store";
    const baseUrl = `https://${host}`;
    const items = await getCachedProductFeedItems(access.tenantId, baseUrl, storeName);
    return new Response(renderProductFeedXml({ title: storeName, link: baseUrl }, items), {
      status: 200,
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900, s-maxage=900, stale-while-revalidate=3600" },
    });
  } catch {
    // Google keeps the last good copy when a fetch fails; an empty 200 would delist every product.
    return new Response("Feed temporarily unavailable", { status: 503, headers: { "Retry-After": "600" } });
  }
}
