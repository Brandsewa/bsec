# Modern Web Guidance fixes, phases 1 to 9

- **Date:** 2026-12-01
- **Agent:** claude
- **Branch:** `feat/modern-web-platform` (not merged yet; committed locally, not pushed)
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
- Phase 5 (A2.1): `apps/web/src/lib/csp.ts`, `Content-Security-Policy-Report-Only` in `next.config.ts`.
- Phase 6 (B1.2, B2.1, B2.2, B2.6, B3.4): video titles and autoplay gate (`AutoplayVideo`), newsletter label, coupon copy button, text-wrap, contact form errors.
- Phase 7 (B1.1): container queries for card grids in `blocks.css`.
- Phase 8 (B1.3, B2.4): header dropdown disclosure buttons (`NavDropdownCloser`), announcement pause.
- Phase 9 (B2.3, B2.5, B1.2): hero pause/play and dot targets, native radio pickers, `VideoEmbedFacade`.

## Decisions and trade-offs
- Not converted to `<dialog>`: the Stripe pay panel (Stripe's 3-D Secure overlay renders outside it and would become inert under a native modal), the pincode gate (server-only, no JS by design for the JS budget), the account menu (a menu, not a dialog).
- The mobile menu became modal: the header and bottom bar stay visible through a clear strip of backdrop, but are inert while it is open; a tap there closes the menu, so a second tap is needed for Search or Cart. A close button was added inside the drawer. The resize close threshold moved from 768 to 1024px to match the CSS.
- CSP is report-only and keeps `'unsafe-inline'` for scripts: Next writes inline scripts on every page and nonces would make cached pages dynamic (ADR-004). Enforcing is decision D2.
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

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 6 and 10; last verified)
- [ ] ADR: not needed (no architectural decision; CSP enforcement stays decision D2)
- [ ] `DEPLOYMENT.md`: not needed (no env vars or services)
- [x] `progress.md` (in flight)
- [x] `docs/MODERN-WEB-PLAN.md` (build status)

## Follow-ups and open questions
- Owner: confirm the browser support line for `AGENTS.md`; decide on enforcing the CSP (D2) after two weeks of reports; no report endpoint is configured, so violations only show in browser consoles.
- Not done: A3.2-A3.4, B2.7, marketing px type and the text-scale meta.
- Notion not updated in this session.

## Definition of done
Gate as reported; tests added; docs updated; no secrets or generated files in the diff. Not merged: the branch is local only.
