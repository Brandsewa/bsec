/**
 * The storefront's Content-Security-Policy: an enforced, nonce-based strict policy (Modern Web Guidance `security`; Next.js
 * "Content Security Policy" guide; audit finding A7-01, decision D2 in docs/audit/2026-11-DECISIONS.md, taken 2026-12-01).
 *
 * How it works: the middleware (`src/middleware.ts`) makes a fresh random nonce for every page request, sends the policy
 * on the response, and passes it on the request (`Content-Security-Policy` and `x-nonce`) so Next.js puts the nonce on its
 * own scripts while rendering; our own inline and external scripts take it from `x-nonce` (`src/lib/nonce.ts`).
 *
 * `script-src 'nonce-…' 'strict-dynamic'` is the strict-CSP pattern: only scripts carrying this request's nonce run, and
 * scripts they add with createElement (Stripe, Razorpay, Turnstile, Google sign-in, GA4 and the Meta pixel after cookie
 * consent) are trusted through them, so no host allow-list is needed for scripts. `https:` and `'unsafe-inline'` are
 * fallbacks that browsers supporting nonces and strict-dynamic ignore; they only keep very old browsers working.
 * Inline event-handler attributes (`onclick="…"`) and `javascript:` URLs are blocked: attach handlers in script.
 *
 * Styles keep `'unsafe-inline'`: React writes `style` attributes everywhere, which nonces cannot cover; style injection
 * cannot run code. Trusted Types is sent separately as **Report-Only** (`TRUSTED_TYPES_REPORT_ONLY`) until the reported
 * DOM sinks are fixed; enforcing it now would break React and third-party scripts that assign HTML strings.
 *
 * Every page that sends this policy is rendered per request (a nonce cannot be baked into a cached page); the root layout
 * already reads the request, and data stays cached by "use cache" (ADR-004).
 */
const CONNECT_HOSTS = [
  "https://api.stripe.com",
  "https://*.razorpay.com",
  "https://*.paypal.com",
  "https://challenges.cloudflare.com",
  "https://accounts.google.com",
  "https://www.googletagmanager.com",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
  "https://www.facebook.com",
  "https://connect.facebook.net",
  "https://*.ruttl.com",
];
const FRAME_HOSTS = [
  "https://js.stripe.com",
  "https://hooks.stripe.com",
  "https://api.razorpay.com",
  "https://checkout.razorpay.com",
  "https://*.paypal.com",
  "https://challenges.cloudflare.com",
  "https://accounts.google.com",
  "https://www.youtube-nocookie.com",
  "https://youtube-nocookie.com",
  "https://player.vimeo.com",
  "https://*.ruttl.com",
];

export interface CspOptions {
  nonce: string;
  /** `next dev` needs eval for React's debugging and serves plain http. */
  dev: boolean;
  /** Origins allowed to frame store pages besides the store itself (the admin apps), from ADMIN_ORIGINS. */
  frameAncestors: string[];
  /** The checkout's bot-check frame may sit on the platform host for stores on their own domain. */
  extraFrameSources?: string[];
  /** The page itself came over https (always in production): only then ask the browser to upgrade http subresources. */
  https?: boolean;
  /**
   * Origins that serve store media (R2_PUBLIC_URL in production, MEDIA_PUBLIC_URL on local and staging stacks, where it is
   * plain http on another origin than the store host). Named explicitly so pictures and videos load wherever they live.
   */
  mediaOrigins?: string[];
  /** Where the browser uploads private files with a signed link (return and claim photos). */
  uploadOrigins?: string[];
}

export function storefrontCspDirectives({ nonce, dev, frameAncestors, extraFrameSources = [], https = true, mediaOrigins = [], uploadOrigins = [] }: CspOptions): Record<string, string[]> {
  return {
    "default-src": ["'self'"],
    "script-src": [`'nonce-${nonce}'`, "'strict-dynamic'", "https:", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://accounts.google.com"],
    "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
    // Merchant media comes from the media CDN, product feeds and video thumbnails; images cannot run code.
    "img-src": ["'self'", "data:", "blob:", "https:", ...mediaOrigins],
    "media-src": ["'self'", "blob:", "https:", ...mediaOrigins],
    "connect-src": ["'self'", ...CONNECT_HOSTS, ...mediaOrigins, ...uploadOrigins, ...(dev ? ["ws:", "http://localhost:*", "http://*.localhost:*"] : [])],
    "frame-src": ["'self'", ...FRAME_HOSTS, ...extraFrameSources],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'", "https://*.razorpay.com"],
    "frame-ancestors": ["'self'", ...frameAncestors],
    ...(https ? { "upgrade-insecure-requests": [] } : {}),
  };
}

const serialise = (directives: Record<string, string[]>): string =>
  Object.entries(directives)
    .map(([name, values]) => (values.length ? `${name} ${values.join(" ")}` : name))
    .join("; ");

export const storefrontCsp = (options: CspOptions): string => serialise(storefrontCspDirectives(options));

/** Report-only until the DOM sinks it reports are fixed (see the header comment). */
export const TRUSTED_TYPES_REPORT_ONLY = "require-trusted-types-for 'script'";

/** 128 random bits, base64: unguessable and fresh for every response. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** Admin origins that may frame store pages, from ADMIN_ORIGINS (comma list); invalid entries are dropped. */
export function adminFrameAncestors(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s));
}

/** The origins of the configured media addresses (R2_PUBLIC_URL, MEDIA_PUBLIC_URL); unset or malformed values are skipped. */
export function mediaOriginsFrom(...urls: Array<string | undefined>): string[] {
  const out = new Set<string>();
  for (const raw of urls) {
    try {
      if (raw?.trim()) out.add(new URL(raw.trim()).origin);
    } catch {
      // not a URL: ignore
    }
  }
  return [...out];
}
