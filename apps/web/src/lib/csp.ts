/**
 * The storefront's Content-Security-Policy, sent as **Report-Only** (Modern Web Guidance `security`, `trusted-types`; audit
 * finding A7-01, decision D2 in docs/audit/2026-11-DECISIONS.md: report-only first, fix what it reports, then enforce).
 * Report-only never blocks anything: the browser only logs what the policy would have blocked.
 *
 * Why `'unsafe-inline'` for scripts: Next.js writes its own inline scripts (the page data stream) on every page, and a
 * nonce would make every storefront page render per request instead of from the cache (ADR-004). The host allow-list and
 * the Trusted Types check below are what this stage measures. Enforcing needs nonces (or hashes) and is an owner decision.
 *
 * Third parties, and why each is here:
 * - Stripe, Razorpay, PayPal: payment scripts, frames and API calls (test or sandbox mode only, rule 14).
 * - Cloudflare Turnstile: the bot check on checkout and forms.
 * - Google sign-in, Google Fonts, GA4/Tag Manager and the Meta pixel (loaded only after cookie consent, /bsc.js).
 * - jsDelivr and ruttl.com: the Ruttl review widget, only on the platform site and the review store.
 * - YouTube (no-cookie) and Vimeo: the Video block's embeds.
 * - The admin app frames the storefront in its page editor, so it is allowed as a frame ancestor.
 */
const SCRIPT_HOSTS = [
  "https://js.stripe.com",
  "https://checkout.razorpay.com",
  "https://www.paypal.com",
  "https://challenges.cloudflare.com",
  "https://accounts.google.com",
  "https://www.googletagmanager.com",
  "https://connect.facebook.net",
  "https://cdn.jsdelivr.net",
];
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

export const STOREFRONT_CSP_DIRECTIVES: Record<string, string[]> = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'", ...SCRIPT_HOSTS],
  "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://accounts.google.com"],
  "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
  // Merchant media is served from the media CDN and product feeds; images are not a script risk, so any https source.
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "media-src": ["'self'", "blob:", "https:"],
  "connect-src": ["'self'", ...CONNECT_HOSTS],
  "frame-src": ["'self'", ...FRAME_HOSTS],
  "worker-src": ["'self'", "blob:"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'", "https://*.razorpay.com"],
  "frame-ancestors": ["'self'", "https://admin.bcom.si"],
  // Reports every DOM sink (innerHTML and friends) that receives a plain string: the list to fix before enforcing.
  "require-trusted-types-for": ["'script'"],
};

export const storefrontCspReportOnly = (): string =>
  Object.entries(STOREFRONT_CSP_DIRECTIVES)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
