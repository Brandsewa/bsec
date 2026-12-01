# ADR-052: Enforced, nonce-based strict Content-Security-Policy on the storefront

- **Status:** Accepted
- **Date:** 2026-12-01
- **Plan reference:** `docs/MODERN-WEB-PLAN.md` A2.1; audit finding A7-01 and decision D2 (`docs/audit/2026-11-DECISIONS.md`); extends ADR-004 (caching), ADR-010 (no merchant code)

## Context
The storefront sent no Content-Security-Policy (audit A7-01). Decision D2 recommended a staged rollout. A first report-only stage with a host allow-list and `'unsafe-inline'` was built on the branch; the owner then asked for the best-practice policy enforced, accepting the cost to page caching. The best practice (web.dev "Strict CSP", the Next.js CSP guide, Modern Web Guidance `security`) is a per-response nonce with `'strict-dynamic'`: host allow-lists for scripts are bypassable, and `'unsafe-inline'` allows any injected inline script.

## Decision
1. **The middleware sets the policy on every page response** (`apps/web/src/middleware.ts`, `apps/web/src/lib/csp.ts`): a fresh 128-bit nonce per request; `script-src 'nonce-…' 'strict-dynamic' https: 'unsafe-inline'` (the last two are ignored by browsers that support nonces and only keep very old ones working); `object-src 'none'`; `base-uri 'none'`; `frame-ancestors 'self'` plus `ADMIN_ORIGINS`; `form-action 'self'` plus Razorpay; `img-src`, `media-src` and `connect-src` also name the configured media origins (`R2_PUBLIC_URL`, `MEDIA_PUBLIC_URL`, which is plain http on another origin in the staging and local stacks); `connect-src` and `frame-src` allow-lists for payments (test mode), Turnstile, Google sign-in, consent-gated GA4 and Meta, Ruttl and video embeds; `upgrade-insecure-requests` when the page came over https. Development adds `'unsafe-eval'` (React's debugging).
2. **Next.js applies the nonce to its own scripts** because the policy also travels on the request; our layout reads it from `x-nonce` (`getNonce()`) and puts it on every script we render. Third-party scripts are added with `createElement` by our own (nonced) code and are trusted through `'strict-dynamic'`. A visitor's `x-nonce` or `Content-Security-Policy` request header is always removed.
3. **No inline event-handler attributes or `javascript:` URLs.** The Turnstile challenge frame (a hand-written page) has its own nonce policy and loads Cloudflare's script from code.
4. **Styles keep `'unsafe-inline'`.** React writes `style` attributes, which nonces cannot cover; style injection cannot run code.
5. **Trusted Types is report-only** (`Content-Security-Policy-Report-Only: require-trusted-types-for 'script'`). In a production build Next's chunk loader itself assigns script URLs as strings, so enforcing it would break every page today.
6. **Pages are rendered per request.** A nonce cannot be part of a cached page. The root layout already reads request headers and is rendered per request; data stays cached with `"use cache"` and tenant tags (ADR-004), so only HTML assembly is per request. Next's own scripts in a prerendered shell would carry no nonce, so storefront pages must not move to a static shell while this policy stands.

## Consequences
- Script injection through any future bug (merchant text, a block prop, a third-party response reflected into HTML) does not execute; neither does clickjacking from other origins.
- Every page response carries a unique nonce, so a CDN must not cache storefront HTML (it already did not: pages depend on host, market and session).
- A new third-party script must be loaded from our code (`createElement`) or rendered with the nonce; a new frame or API host goes into `csp.ts` with a test. The rule is in `AGENTS.md` section 3.
- Violations are not collected server-side yet (no `report-to` endpoint); they appear in the browser console.

## Alternatives considered
- **Host allow-list with `'unsafe-inline'`** (the first stage): easy to keep cached, but does not stop inline injection.
- **Hash-based CSP / Next experimental SRI:** keeps static pages, but the inline React data scripts differ per page and per store, so they cannot be hashed ahead of time.
- **Enforcing Trusted Types now:** breaks Next's chunk loading in production; revisit when the framework supports a policy.
