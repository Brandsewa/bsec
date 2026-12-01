# Modern Web Guidance fixes, phases 1 to 9

- **Date:** 2026-12-01
- **Agent:** claude
- **Branch:** `feat/modern-web-platform` (merged in #347, 0401bb30; deployed with #348, 8cf1b632, 2026-12-01)
- **Area:** web, blocks, block-editor, admin, superadmin, ui, docs
- **Type:** feature
- **Supersedes:** none

## Summary
Builds the plan in `docs/MODERN-WEB-PLAN.md` (audit against Google Chrome's Modern Web Guidance). Storefront overlays are native modal dialogs, checkout autofills, form errors wait until a field is left, catalog links prefetch, a report-only CSP is in place, block grids follow their own width, header menus are a disclosure, sliders can be paused, pickers are radio groups and video embeds load on click. One commit per phase; the per-finding status table is at the end of the plan.

## What changed
- Phase 1 (A1.1, A1.3, A1.4, A2.5-A2.7, A3.1): checkout `autoComplete`/`name` with shipping/billing sections; Ruttl pinned with SRI; 8 Enter handlers skip IME composition; `scrollbar-color` with WebKit fallback; svh/dvh.
- Phase 2 (A1.2): `ModalDialog` in `packages/blocks/src/native-dialog-client.tsx`, exported as `@bs/blocks/native-dialog`; mobile menu, marketing menu, quick buy, filter and sort sheets, market selector, quote request, gallery viewer, product lightbox, description popup, checkout address chooser.
- Phase 3 (A2.3): `apps/web/src/lib/user-invalid-aria.ts`, `.bs-field-error` styles; checkout and registration.
- Phase 4 (A2.2): `apps/web/src/lib/speculation-rules.ts`, injected in the store layout.
- Phase 5 (A2.1), then owner decision: an **enforced, nonce-based strict CSP** (ADR-052). `apps/web/src/middleware.ts` makes a nonce per page request and sets the policy on the response and the request; `apps/web/src/lib/csp.ts` builds it; `apps/web/src/lib/nonce.ts` gives the layout the nonce for our scripts (theme boot, newsletter, speculation rules, `/bsa.js`, `/bsc.js`, Ruttl). Trusted Types report-only. The challenge frame has its own nonce policy and no inline handler. The maintenance page now escapes the merchant's title and message.
- Phone menu (owner decision): the Modern Web Guidance swipeable drawer: full-screen modal dialog, whole page dimmed, scroll-snap swipe to close, IntersectionObserver closes the dialog when the sheet leaves, scroll-driven backdrop fade with a scroll-listener fallback, `scroll-initial-target` with a jump-scroll fallback, focus on Close.
- `AGENTS.md` section 3: the browser support rule and the CSP rule for future work.
- Phase 6 (B1.2, B2.1, B2.2, B2.6, B3.4): video titles and autoplay gate (`AutoplayVideo`), newsletter label, coupon copy button, text-wrap, contact form errors.
- Phase 7 (B1.1): container queries for card grids in `blocks.css`.
- Phase 8 (B1.3, B2.4): header dropdown disclosure buttons (`NavDropdownCloser`), announcement pause.
- Phase 9 (B2.3, B2.5, B1.2): hero pause/play and dot targets, native radio pickers, `VideoEmbedFacade`.

## Decisions and trade-offs
- Not converted to `<dialog>`: the Stripe pay panel (Stripe's 3-D Secure overlay renders outside it and would become inert under a native modal), the pincode gate (server-only, no JS by design for the JS budget), the account menu (a menu, not a dialog).
- The phone menu follows the guide's drawer: the whole page, header and bottom bar included, is dimmed and inert while it is open, so nothing looks tappable that is not; a tap anywhere outside the sheet slides it shut. The resize close threshold is 1024px, matching the CSS.
- CSP: first built report-only; on the owner's instruction it is now enforced and nonce-based (ADR-052). Pages are rendered per request (the root layout already was); data caching is unchanged. `'unsafe-inline'` remains only as an old-browser fallback in `script-src` and for styles (React style attributes). Trusted Types stays report-only because Next's chunk loader assigns script URLs as strings (seen in the production build).
- Speculation rules prefetch only (no prerender) and only links inside block markup, so Next `<Link>` client navigations are not double-fetched.
- Container query thresholds are the old breakpoints minus 4rem (704/576/960): 2rem widget padding plus room for a scrollbar. A first try at minus 2rem showed 2 columns instead of 3 at a 1024px window in the browser, because the scrollbar also takes width. Narrow-width (48rem) blocks now get the tablet count on desktop. `contain-intrinsic-inline-size: auto 40rem` keeps auto-width row items from collapsing under size containment.
- Video embeds now show YouTube's thumbnail from `i.ytimg.com` when the merchant set no poster.

## Verification
- Gate: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check` all passed (exit 0). Product page JS budget (`perf-budget-bundle.int.test.ts`) 3/3 passed against that build.
- Unit tests: `@bs/web` fast 322 passed, `@bs/blocks` 318 passed, `@bs/block-editor` 41 passed, `@bs/admin` 162 passed.
- `legacy-scan` after the change: 0 findings in web, admin, ui and blocks; 1 in block-editor (the deliberate `structuredClone` case).
- Walked in a browser (local dev store `demo-store`, Chromium, `next dev` on port 3001): header dropdown button opens the panel with aria-expanded, Escape closes and returns focus; phone menu from the bottom bar opens as a modal under the header, focus on Close, Escape and a tap outside close it, focus returns to Explore; phone sort sheet opens modal, Escape closes, focus returns; product variant radio groups ("Colour:", "Size:") change with the arrow keys and update the variant and SKU; product lightbox full screen, arrows, Escape, focus return; collection grid shows 3 columns at 1024px, 2 at 800px, 1 at 600px; CSP and speculation rules present.
- Found and fixed during the walk: (1) the phone menu closed itself on first open in development (React StrictMode re-ran the unmount cleanup; `ModalDialog` now ignores a queued "close" when the dialog is open again); (2) container thresholds gave 2 columns at a 1024px window (scrollbar width), widened to minus 4rem; (3) the report-only CSP flooded the dev console with eval reports, now sent from production builds only.
- NOT verified: checkout autofill in a real browser autofill (only the markup is tested), the quick-buy dialog, the gallery block viewer, the request-quote and market dialogs, the marketing site menu, a grid inside a half-width row layout, Safari and Firefox, screen readers, e2e (CI only on main), `test:heavy` (no database change).

- Second round (enforced CSP, drawer): full gate passed again; `@bs/web` fast 326, `@bs/blocks` 318, JS budget 3/3. In a **production build** (`next start`, local store): every page response has the enforced policy with a different nonce each time; 35 of 36 scripts carry the nonce (the other is a chunk Next adds with createElement, allowed by strict-dynamic); no script, frame or connection violations on home, product, listing, cart and the marketing home; the only blocked items were local dev media images on plain http (production media is https). Drawer: opens from the bottom bar, focus on Close, backdrop fades in, closes by tapping outside, by a swipe (track scrolled to the closed stop) and by Escape. The server crashed once natively (Windows 0xC0000409) after serving pages and ran normally after a restart; not reproduced.
- NOT verified in this round: real payments with Stripe or Razorpay test keys and Turnstile under the enforced policy (no keys locally), GA4 and the Meta pixel after consent, Google sign-in, a real touch swipe, Safari and Firefox.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 6 and 10; last verified)
- [x] ADR-052 (enforced strict CSP), `docs/adr/README.md`
- [x] `DEPLOYMENT.md` (`ADMIN_ORIGINS` is also `frame-ancestors`)
- [x] `progress.md` (in flight)
- [x] `docs/MODERN-WEB-PLAN.md` (build status)

## Follow-ups and open questions
- Before or right after merging: walk checkout with Stripe and Razorpay test keys, Turnstile, Google sign-in and consented GA4/Meta on staging; a blocked host shows as a console error and is one line in `csp.ts`. No violation report endpoint yet. Trusted Types enforcement waits for framework support.
- Not done: A3.2-A3.4, B2.7, marketing px type and the text-scale meta.
- Notion not updated in this session.

## Definition of done
Gate as reported; tests added; docs updated; no secrets or generated files in the diff. Not merged: the branch is local only.
