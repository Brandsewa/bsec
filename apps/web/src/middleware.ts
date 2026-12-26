import { NextResponse, type NextRequest } from "next/server";
import { MARKETING_PAGES } from "./components/marketing/landing/site-info.ts";
import { isChangelogHost, isPlatformMarketingHost } from "./server/hosts.ts";
import { BOT_UA, decideMarket, type MarketEntry } from "./lib/market-detect.ts";
import { CHANGELOG_HEADER, MARKET_COOKIE, MARKET_PREFIX_HEADER, PATH_HEADER } from "./lib/market-constants.ts";
import { legacyStorefrontPath } from "./lib/legacy-paths.ts";
import { TRUSTED_TYPES_REPORT_ONLY, adminFrameAncestors, createNonce, mediaOriginsFrom, storefrontCsp } from "./lib/csp.ts";

/** Last market list the evaluation endpoint returned per host, for a moment when it cannot be reached. */
const lastMarketPrefixes = new Map<string, MarketEntry[]>();

/**
 * Every page request gets a fresh nonce and the enforced strict Content-Security-Policy (src/lib/csp.ts). The policy also
 * travels on the request, which is how Next.js finds the nonce for its own scripts; `x-nonce` hands it to our layout.
 * Values a visitor sends in those two request headers are always replaced or removed, never trusted.
 */
export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const base = new Headers(request.headers);
  base.delete("x-nonce");
  base.delete(CHANGELOG_HEADER);
  base.delete("content-security-policy");
  const isPage =
    !pathname.startsWith("/_next") &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/media/") &&
    // The checkout bot-check frame is a hand-written page that sets its own nonce-based policy (route.ts).
    pathname !== "/challenge-frame" &&
    !pathname.includes(".");
  if (!isPage) return route(request, base);

  const nonce = createNonce();
  const csp = storefrontCsp({
    nonce,
    dev: process.env.NODE_ENV !== "production",
    frameAncestors: adminFrameAncestors(process.env.ADMIN_ORIGINS),
    extraFrameSources: platformOrigin(process.env.BETTER_AUTH_URL),
    mediaOrigins: mediaOriginsFrom(process.env.R2_PUBLIC_URL, process.env.MEDIA_PUBLIC_URL),
    // The same endpoint the server signs upload links for (domain media/storage.ts).
    uploadOrigins: mediaOriginsFrom(process.env.R2_ENDPOINT || (process.env.R2_ACCOUNT_ID ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined)),
    https: request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https",
  });
  base.set("x-nonce", nonce);
  base.set("content-security-policy", csp);
  const response = await route(request, base);
  // Redirects carry no document; everything else (pages, rewrites, the status screens) gets the policy.
  if (response.status < 300 || response.status >= 400) {
    response.headers.set("Content-Security-Policy", csp);
    response.headers.set("Content-Security-Policy-Report-Only", TRUSTED_TYPES_REPORT_ONLY);
  }
  return response;
}

/** The platform's own origin (from BETTER_AUTH_URL): stores on their own domain frame its bot-check page. */
function platformOrigin(raw: string | undefined): string[] {
  try {
    return raw ? [new URL(raw).origin] : [];
  } catch {
    return [];
  }
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** A malformed percent sequence in an address must not break the page: it is looked up as written. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function route(request: NextRequest, base: Headers): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;

  // Skip static assets, Next.js internal routes, health check, and internal status check
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/health") ||
    pathname.startsWith("/api/storefront/status/evaluate") ||
    pathname.includes(".") // static assets like .ico, .css, .png, etc.
  ) {
    return NextResponse.next({ request: { headers: base } });
  }

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost";
  const hostname = host.split(":")[0]?.toLowerCase() ?? "localhost";
  // The public changelog (ADR-076): its own host, or /changelog on the platform's site. No store gate, never indexed.
  const changelogPath = pathname === "/changelog" || pathname.startsWith("/changelog/");
  const onChangelogHost = isChangelogHost(hostname);
  if (onChangelogHost || (changelogPath && (isPlatformMarketingHost(hostname) || hostname === "localhost"))) {
    if (pathname.startsWith("/api/") || pathname.startsWith("/media/")) return NextResponse.next({ request: { headers: base } });
    base.set(CHANGELOG_HEADER, "1");
    const target = request.nextUrl.clone();
    if (!changelogPath) target.pathname = pathname === "/" ? "/changelog" : `/changelog${pathname}`;
    const entryMatch = /^\/changelog\/([^/]+)$/.exec(target.pathname);
    let missing = false;
    if (entryMatch && (request.method === "GET" || request.method === "HEAD")) {
      const evalUrl = new URL("/api/storefront/status/evaluate", request.url);
      evalUrl.searchParams.set("changelog_slug", safeDecode(entryMatch[1] ?? ""));
      const targets = [evalUrl.toString()];
      const port = process.env.PORT ?? request.nextUrl.port;
      if (port) {
        const local = new URL(evalUrl.toString());
        local.protocol = "http:";
        local.hostname = "127.0.0.1";
        local.port = port;
        if (local.toString() !== targets[0]) targets.push(local.toString());
      }
      for (const t of targets) {
        try {
          const res = await fetch(t, { signal: AbortSignal.timeout(2000) });
          if (res.ok) {
            missing = Boolean(((await res.json()) as { missing?: boolean }).missing);
            break;
          }
        } catch {
          // Fail open so a transient check failure never hides a real update.
        }
      }
    }
    let response: NextResponse;
    if (missing) {
      // Rewrite to an unmatched path inside /changelog so Next.js returns a real HTTP 404 (not a 200 PPR shell).
      const missingTarget = request.nextUrl.clone();
      missingTarget.pathname = "/changelog/_missing/404";
      missingTarget.search = "";
      response = NextResponse.rewrite(missingTarget, { request: { headers: base }, status: 404 });
    } else if (changelogPath) {
      response = NextResponse.next({ request: { headers: base } });
    } else {
      response = NextResponse.rewrite(target, { request: { headers: base } });
    }
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  // Marketing platform host (e.g. bcom.si, www.bcom.si, or MARKETING_HOST) serves public SaaS pages
  const isMarketingHost =
    isPlatformMarketingHost(hostname) ||
    (hostname === "localhost" && (
      pathname === "/" ||
      pathname.startsWith("/signup") ||
      pathname.startsWith("/get-started") ||
      pathname.startsWith("/preview/") ||
      pathname.startsWith("/api/saas/") ||
      request.nextUrl.searchParams.get("marketing") === "true"
    ));

  // S6: Only platform marketing host serves /signup and /api/saas/*; other hosts return 404
  if (pathname.startsWith("/signup") || pathname.startsWith("/get-started") || pathname.startsWith("/api/saas/")) {
    if (!isMarketingHost) {
      return new NextResponse("Not Found", { status: 404 });
    }
    return NextResponse.next({ request: { headers: base } });
  }

  // The storefront gate (store status, unknown host) must not apply to calls that are not about a storefront
  // host: the admin API, staff sign-in and provider webhooks resolve their tenant from the session or the
  // signed payload, and must keep working while a store is in maintenance, suspended, or on an unregistered
  // host such as the platform root or a staging address. CORS preflights are answered by the API itself.
  if (
    request.method === "OPTIONS" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/admin/") ||
    pathname.startsWith("/api/rpc/admin/") ||
    // AI access (ADR-050): OAuth, discovery metadata and the MCP endpoint resolve their store from a token, not a storefront host.
    pathname === "/api/mcp" ||
    pathname.startsWith("/api/oauth/") ||
    pathname.startsWith("/.well-known/oauth-") ||
    // The platform brand (logos, colours, share image, manifest) is public and not about any store: the dashboards' sign-in
    // pages read it from the platform root host, which the gate would otherwise answer "Store Not Found".
    pathname === "/api/brand" ||
    pathname.startsWith("/api/brand/") ||
    // The admin sign-in page asks the platform root host whether to offer "Continue with Google".
    pathname === "/api/public/google-signin" ||
    pathname === "/api/public/email-code" ||
    // and the text, colours and picture of the panel beside that form (Super Admin > Sign-in page).
    pathname === "/api/public/login-panel" ||
    // The Android app build reads the app's name and icon from the platform root host (ADR-064).
    pathname === "/api/app-config/android" ||
    // The checkout bot-check frame (audit A3-04): served from the platform host for stores on their own domain, about no store.
    pathname === "/challenge-frame"
  ) {
    return NextResponse.next({ request: { headers: base } });
  }

  // Theme previews (Super Admin > theme editor > Preview) are served on the marketing host, outside any store.
  if (isMarketingHost && pathname.startsWith("/preview/")) {
    return NextResponse.next({ request: { headers: base } });
  }

  if (isMarketingHost && pathname === "/") {
    return NextResponse.next({ request: { headers: base } });
  }

  // Pages built in Super Admin > Marketing (ADR-042).
  if (isMarketingHost && pathname.startsWith("/pages/")) {
    // About has its own address on the website.
    if (pathname === "/pages/about") {
      const about = request.nextUrl.clone();
      about.pathname = "/about";
      return NextResponse.redirect(about, 308);
    }
    return NextResponse.next({ request: { headers: base } });
  }

  // The marketing site's plain pages (about, contact, pricing, legal). Each page itself 404s on any non-marketing host.
  if (isMarketingHost && MARKETING_PAGES.some((p) => p.path === pathname)) {
    return NextResponse.next({ request: { headers: base } });
  }

  // bcom.si's own blog (ADR-042). `/blog` on a store still goes through the gate below.
  if (isPlatformMarketingHost(hostname) && (pathname === "/blog" || pathname.startsWith("/blog/"))) {
    return NextResponse.next({ request: { headers: base } });
  }

  // Why the market list may be missing, shown in the x-bs-eval response header (no secrets: a status or an error name).
  let evalStatus = "ok";
  let access: {
    allowed: boolean;
    httpStatus: 200 | 404 | 503;
    reason?: string | undefined;
    mode?: string | undefined;
    tenantId?: string | undefined;
    retryAfterSeconds?: number | undefined;
    noindex?: boolean | undefined;
    isBypass?: boolean | undefined;
    message?: string | undefined;
    headline?: string | null | undefined;
    marketPrefixes?: MarketEntry[] | undefined;
    /** A store redirect for this path (ADR-051), found by the evaluate route. */
    redirect?: { to: string; status: number; prefix: string } | null | undefined;
    /** The store's primary custom domain when this request came in on another one of its custom domains. */
    canonicalHost?: string | null | undefined;
    /** Nothing lives at this address (storefront/missing-pages.ts). */
    missing?: boolean | undefined;
  };

  try {
    const evalUrl = new URL("/api/storefront/status/evaluate", request.url);
    evalUrl.searchParams.set("host", host);
    // Forward all search parameters (e.g. preview_token, previewToken) to the Node evaluation route
    for (const [key, value] of request.nextUrl.searchParams.entries()) {
      if (key !== "host" && key !== "bs_path") {
        evalUrl.searchParams.set(key, value);
      }
    }
    // The requested path, so the evaluate route can look up a store redirect. Set here, never taken from the visitor.
    evalUrl.searchParams.set("bs_path", pathname);

    // Fail-open timeout protection:
    // If the evaluation route times out (e.g. 3s under heavy DB load), abort request
    // and fail open to prevent transient infrastructure hiccups from taking down the storefront.
    const evalHeaders = { ...Object.fromEntries(request.headers.entries()), host };
    // The address this request arrived on first; if that cannot be reached from inside the server (a proxy, a bind address such as
    // 0.0.0.0), the server's own loopback port.
    const targets = [evalUrl.toString()];
    const port = process.env.PORT ?? request.nextUrl.port;
    if (port) {
      const local = new URL(evalUrl.toString());
      local.protocol = "http:";
      local.hostname = "127.0.0.1";
      local.port = port;
      if (local.toString() !== targets[0]) targets.push(local.toString());
    }
    let got: typeof access | null = null;
    for (const target of targets) {
      try {
        const res = await fetch(target, { headers: evalHeaders, signal: AbortSignal.timeout(3000) });
        if (res.ok) {
          got = await res.json();
          evalStatus = "ok";
          break;
        }
        evalStatus = `http-${res.status}`;
      } catch (err) {
        evalStatus = `error-${err instanceof Error ? err.name : "unknown"}`;
      }
    }
    // Fail open when the evaluation endpoint cannot be reached (a transient DB or network problem must not take the store down).
    access = got ?? { allowed: true, httpStatus: 200, mode: "live" };
  } catch {
    evalStatus = "error-setup";
    access = { allowed: true, httpStatus: 200, mode: "live" };
  }
  // The market list only decides URLs and detection, never access, so the last good one keeps market URLs working through a blip.
  if (access.marketPrefixes) lastMarketPrefixes.set(host, access.marketPrefixes);
  else if (evalStatus !== "ok") {
    const known = lastMarketPrefixes.get(host);
    if (known) access = { ...access, marketPrefixes: known };
  }

  // Handle blocked access (maintenance, provisioning, suspended, archived, deleted, not found)
  if (!access.allowed && !access.isBypass) {
    const responseHeaders = new Headers();
    if (access.noindex) {
      responseHeaders.set("X-Robots-Tag", "noindex, nofollow");
    }

    if (access.httpStatus === 503) {
      if (access.retryAfterSeconds !== undefined) {
        responseHeaders.set("Retry-After", String(access.retryAfterSeconds));
      }
      responseHeaders.set("Content-Type", "text/html; charset=utf-8");

      // A store its owner closed (ADR-075): the same neutral page, with no Retry-After because no return date is known.
      const closed = access.reason === "closed";
      const title = closed ? "Store Closed" : access.reason === "maintenance" ? "Store Maintenance" : "Store Unavailable";
      const message = closed ? "This store is closed." : (access.message ?? "We are currently undergoing scheduled maintenance. Please check back shortly.");

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; min-height: 100svh; align-items: center; justify-content: center; margin: 0; background-color: #f8fafc; color: #0f172a; }
    .card { max-width: 28rem; padding: 2.5rem; background: #ffffff; border-radius: 1rem; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1); text-align: center; }
    h1 { font-size: 1.5rem; font-weight: 700; margin-bottom: 0.75rem; }
    p { font-size: 0.95rem; color: #475569; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </div>
</body>
</html>`;

      return new NextResponse(html, {
        status: 503,
        headers: responseHeaders,
      });
    }

    if (access.httpStatus === 404) {
      responseHeaders.set("Content-Type", "text/plain; charset=utf-8");
      return new NextResponse("Store Not Found", {
        status: 404,
        headers: responseHeaders,
      });
    }

    // Modes like coming_soon or password_required continue with status 200 but set X-Robots-Tag
    const response = NextResponse.next({ request: { headers: base } });
    if (access.noindex) {
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return response;
  }

  // A market URL prefix such as /us (ADR-040): strip it before routing and tell the page which market it asked for.
  const firstSegment = pathname.split("/")[1] ?? "";
  const requestedPrefix = firstSegment ? `/${firstSegment.toLowerCase()}` : "";
  const matchedMarket = requestedPrefix ? access.marketPrefixes?.find((m) => m.prefix && m.prefix === requestedPrefix) : undefined;
  // The market header is only ever set here, never trusted from the visitor; the original path (without the prefix) is passed on
  // so the layout can write hreflang links and the market switcher can return to the same page.
  // One address per store: a request on a secondary custom domain (for example the bare domain when www is primary) is sent to the
  // primary one, same path and query. GET and HEAD only. The platform address redirects too once a custom domain is primary and live,
  // except for a preview/bypass visit by the merchant.
  if (access.canonicalHost && !access.isBypass && (request.method === "GET" || request.method === "HEAD")) {
    return NextResponse.redirect(`https://${access.canonicalHost}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
  }
  // A redirect the merchant set up (ADR-051): a real HTTP redirect before any page renders. A relative target keeps the visitor's
  // market prefix; the request's query string is kept unless the target has its own.
  if (access.redirect && (request.method === "GET" || request.method === "HEAD")) {
    const target = new URL(access.redirect.to, request.url);
    const outgoing = request.nextUrl.clone();
    if (access.redirect.to.startsWith("/")) {
      outgoing.pathname = `${access.redirect.prefix}${target.pathname}`;
      outgoing.search = target.search || request.nextUrl.search;
      outgoing.hash = target.hash;
      return NextResponse.redirect(outgoing, access.redirect.status);
    }
    target.search = target.search || request.nextUrl.search;
    return NextResponse.redirect(target, access.redirect.status);
  }
  // Old addresses (`/products`, Shopify's `/blogs/<blog>/<post>`) get one permanent redirect, inside the visitor's market.
  const legacyTarget = legacyStorefrontPath(matchedMarket ? pathname.slice(firstSegment.length + 1) || "/" : pathname);
  if (legacyTarget && (request.method === "GET" || request.method === "HEAD")) {
    const to = request.nextUrl.clone();
    to.pathname = `${matchedMarket ? requestedPrefix : ""}${legacyTarget}`;
    return NextResponse.redirect(to, 308);
  }
  const forwarded = new Headers(base);
  forwarded.delete(MARKET_PREFIX_HEADER);
  const hasMarkets = (access.marketPrefixes?.length ?? 0) > 1;
  // A real 404 for an address with nothing behind it. It has to happen here: once a page starts rendering its status is
  // already 200. No route matches the rewrite target, so Next answers 404 with the store's own "not found" page.
  if (access.missing && (request.method === "GET" || request.method === "HEAD")) {
    if (matchedMarket) forwarded.set(MARKET_PREFIX_HEADER, requestedPrefix);
    const gone = request.nextUrl.clone();
    gone.pathname = "/_bs-missing";
    gone.search = "";
    return NextResponse.rewrite(gone, { request: { headers: forwarded }, status: 404 });
  }
  // The store's home page points AI agents at its Markdown map. Only where /llms.txt answers: a live, indexable store.
  const storePath = matchedMarket ? pathname.slice(firstSegment.length + 1) || "/" : pathname;
  const agentLinks = <T extends NextResponse>(res: T): T => {
    if (storePath === "/" && access.tenantId && !access.noindex && (access.mode ?? "live") === "live") {
      res.headers.append("Link", '</llms.txt>; rel="describedby"; type="text/plain"');
    }
    return res;
  };
  if (matchedMarket) {
    const stripped = request.nextUrl.clone();
    stripped.pathname = pathname.slice(firstSegment.length + 1) || "/";
    forwarded.set(MARKET_PREFIX_HEADER, requestedPrefix);
    forwarded.set(PATH_HEADER, stripped.pathname + stripped.search);
    const rewritten = NextResponse.rewrite(stripped, { request: { headers: forwarded } });
    rewritten.headers.set("x-bs-eval", evalStatus);
    // Remember the choice so links without the prefix keep the shopper in this market (a strictly necessary cookie).
    rewritten.cookies.set({ name: MARKET_COOKIE, value: matchedMarket.handle, path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 90 });
    if (access.noindex) rewritten.headers.set("X-Robots-Tag", "noindex, nofollow");
    return agentLinks(rewritten);
  }
  if (hasMarkets) forwarded.set(PATH_HEADER, request.nextUrl.pathname + request.nextUrl.search);

  // A visitor with no market in the URL: place a first-time visitor by country (once, silently), and keep a shopper who chose
  // another market on that market's own address. Only for page loads by real browsers.
  if (hasMarkets) {
    const accept = request.headers.get("accept") ?? "";
    const isDocument = request.method === "GET" && accept.includes("text/html") && !pathname.startsWith("/api/") && !pathname.startsWith("/_next/") && !request.headers.has("rsc") && !request.headers.has("next-router-prefetch");
    // Cloudflare's country header counts only when the request really came through Cloudflare; ?country=XX is a development aid.
    const cfCountry = request.headers.get("cf-ray") ? request.headers.get("cf-ipcountry") : null;
    const devCountry = process.env.NODE_ENV !== "production" ? request.nextUrl.searchParams.get("country") : null;
    const country = [devCountry, cfCountry].find((c) => c && /^[A-Za-z]{2}$/.test(c) && c.toUpperCase() !== "XX") ?? null;
    const decision = decideMarket({
      markets: access.marketPrefixes ?? [],
      prefixMatched: false,
      cookieHandle: request.cookies.get(MARKET_COOKIE)?.value ?? null,
      country,
      isBot: BOT_UA.test(request.headers.get("user-agent") ?? ""),
      isDocument,
    });
    const cookie = decision.setCookie
      ? { name: MARKET_COOKIE, value: decision.setCookie, path: "/", sameSite: "lax" as const, httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 90 }
      : null;
    if (decision.redirectPrefix) {
      const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || request.nextUrl.protocol.replace(":", "");
      const search = new URLSearchParams(request.nextUrl.search);
      search.delete("country");
      const qs = search.toString();
      const moved = NextResponse.redirect(new URL(`${decision.redirectPrefix}${pathname === "/" ? "" : pathname}${qs ? `?${qs}` : ""}` || "/", `${proto}://${host}`), 307);
      if (cookie) moved.cookies.set(cookie);
      moved.headers.set("x-bs-eval", evalStatus);
      moved.headers.set("Vary", "Cookie, Accept");
      return moved;
    }
    if (cookie) {
      const placed = NextResponse.next({ request: { headers: forwarded } });
      placed.cookies.set(cookie);
      placed.headers.set("x-bs-eval", evalStatus);
      if (access.noindex) placed.headers.set("X-Robots-Tag", "noindex, nofollow");
      return agentLinks(placed);
    }
  }

  // Allowed request (live, bypass, unlocked password)
  const response = NextResponse.next({ request: { headers: forwarded } });
  response.headers.set("x-bs-eval", evalStatus);
  if (access.noindex) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return agentLinks(response);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
