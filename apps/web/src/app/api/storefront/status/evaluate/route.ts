import { NextResponse, type NextRequest } from "next/server";
import { evaluateStorefrontAccess, findCanonicalHost, findStoreRedirect, isStorefrontPathMissing, listStorefrontMarkets, recordLookupFailure } from "@bs/domain";
import { server } from "@/server/runtime.ts";

/**
 * URL prefixes of the store's active non-base markets ("/us"), for the middleware. Kept for 30 seconds per process, the same
 * trade-off as the host resolver: a new market answers on its prefix within half a minute.
 */
const PREFIX_TTL_MS = 30_000;
const prefixCache = new Map<string, { at: number; prefixes: PrefixEntry[] }>();
type PrefixEntry = { prefix: string; handle: string; isBase: boolean; countries: string[] };
async function marketPrefixes(tenantId: string): Promise<PrefixEntry[]> {
  const hit = prefixCache.get(tenantId);
  if (hit && Date.now() - hit.at < PREFIX_TTL_MS) return hit.prefixes;
  const { rt } = server();
  // Every market, base included (its prefix is empty): the middleware needs the countries to detect a visitor's market.
  const prefixes = (await listStorefrontMarkets(rt, tenantId).catch(() => [])).map((m) => ({ prefix: m.isBase ? "" : (m.pathPrefix ?? ""), handle: m.handle, isBase: m.isBase, countries: m.countries }));
  prefixCache.set(tenantId, { at: Date.now(), prefixes });
  return prefixes;
}

export async function GET(request: NextRequest) {
  const changelogSlug = request.nextUrl.searchParams.get("changelog_slug");
  if (changelogSlug !== null) {
    try {
      const { getPublicChangelogEntry } = await import("@bs/domain");
      const entry = await getPublicChangelogEntry(server().rt, changelogSlug);
      return NextResponse.json({ missing: !entry });
    } catch {
      return NextResponse.json({ missing: false });
    }
  }

  const host =
    request.nextUrl.searchParams.get("host") ??
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "localhost";

  const cookiesRecord: Record<string, string> = {};
  for (const cookie of request.cookies.getAll()) {
    cookiesRecord[cookie.name] = cookie.value;
  }

  try {
    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, {
      headers: request.headers,
      cookies: cookiesRecord,
      searchParams: request.nextUrl.searchParams,
    });

    if (access.tenantId) {
      const { checkStorefrontRateLimit, RateLimitExceededError } = await import("@bs/domain");
      try {
        await checkStorefrontRateLimit(rt._db.db, access.tenantId);
      } catch (err: unknown) {
        if (err instanceof RateLimitExceededError) {
          return NextResponse.json(
            { allowed: false, error: err.message },
            { status: 429, headers: { "Retry-After": String(err.retryAfter) } },
          );
        }
        throw err;
      }
    }

    const marketPrefixesForTenant = access.tenantId ? await marketPrefixes(access.tenantId) : [];

    // A store redirect for the requested path (ADR-051). The middleware sends the path as `bs_path`; the market prefix is taken
    // off to match and handed back so a relative target can keep the visitor in their market.
    let redirect: { to: string; status: number; prefix: string } | null = null;
    // Nothing at this address: the middleware answers a real 404 (storefront/missing-pages.ts). A failed check says nothing.
    let missing = false;
    const requested = request.nextUrl.searchParams.get("bs_path");
    if (access.tenantId && access.allowed && requested && requested.startsWith("/")) {
      const first = `/${(requested.split("/")[1] ?? "").toLowerCase()}`;
      const market = marketPrefixesForTenant.find((p) => p.prefix && p.prefix === first);
      const path = market ? requested.slice(first.length) || "/" : requested;
      const hit = await findStoreRedirect(rt, access.tenantId, path).catch(() => null);
      if (hit) redirect = { ...hit, prefix: market?.prefix ?? "" };
      // `/about` and `/contact` belong to the platform's website; a store's own pages live under /pages.
      else if (path === "/about" || path === "/contact") {
        missing = await isStorefrontPathMissing(rt, access.tenantId, `/pages${path}`).catch(() => false);
        if (!missing) redirect = { to: `/pages${path}`, status: 307, prefix: market?.prefix ?? "" };
      }
      // A signed preview link shows a post that is not public yet; the page checks the signature itself.
      else if (!request.nextUrl.searchParams.has("preview")) missing = await isStorefrontPathMissing(rt, access.tenantId, path).catch(() => false);
    }
    // A store with several of its own domains answers on one: the others redirect to the primary (domains/canonical.ts).
    const canonicalHost = access.tenantId ? await findCanonicalHost(rt._db.db, host).catch(() => null) : null;
    return NextResponse.json({ ...access, marketPrefixes: marketPrefixesForTenant, redirect, canonicalHost, missing });
  } catch (error) {
    const { fallbackMode } = recordLookupFailure(host, error);

    // Fail closed if store was previously in password mode to prevent unauthenticated access
    if (fallbackMode === "password") {
      return NextResponse.json({
        allowed: false,
        reason: "password_required",
        status: "password_required",
        httpStatus: 200,
        mode: "password",
        noindex: true,
        error: error instanceof Error ? error.message : "Internal error",
      });
    }

    // Fail closed if store was previously in maintenance mode
    if (fallbackMode === "maintenance") {
      return NextResponse.json({
        allowed: false,
        reason: "maintenance",
        status: "maintenance",
        httpStatus: 503,
        mode: "maintenance",
        retryAfterSeconds: 60,
        noindex: true,
        error: error instanceof Error ? error.message : "Internal error",
      });
    }

    // Default fail-open for live stores during brief DB timeouts so live stores stay up
    return NextResponse.json({
      allowed: true,
      httpStatus: 200,
      mode: "live",
      error: error instanceof Error ? error.message : "Internal error",
    });
  }
}
