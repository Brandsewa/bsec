# New look for the merchant admin and sign-in pages, a dashboard Home and a "To do" drawer

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/admin-design-system` (merged in #491, bb67244c)
- **Area:** ui, admin, content-admin, web
- **Type:** feature
- **Supersedes:** none

## Summary
The merchant admin takes the owner-approved design (ADR-071): one theme file for colours and shapes, applied to every page.
Home is now a dashboard, the setup checklist moved into a top-bar drawer, and the sign-in pages were rebuilt after Loopo's.

## Release note
A refreshed dashboard in light and dark. Home shows today's sales, latest orders, work waiting for you and a 30-day chart.
Setup steps are under "To do" at the top, your account and light or dark mode under your picture, and the sign-in pages are new.

## What changed
- `packages/ui/src/styles/themes/merchant.css`, shape tokens in `tokens.css`, `TableSection`, `MetricCard` with `spark`,
  `AuthShell` store variant (one card with an icon).
- `apps/admin`: Home dashboard, `pending-items`, `account-menu`, `kpi`; app shell (sidebar, top bar, page panel);
  full-width pages; Settings menu; admin sign-in, recovery and invite screens (now follow light/dark, were always dark).
- `packages/content-admin`: header buttons level with titles, table borders, Customize button, Published badge.
- `apps/web`: customer account sign-in, register, forgot, reset and verify cards.
- Palette classes (`emerald-600` and the like) replaced with status tokens.
- Stores that never chose sidebar colours get a light sidebar in light mode.
- No database, API or permission changes.

## Owner feedback, in order, and what was done
1. Study the Loopo kit; mock-ups first (Claude design, not Figma). Done, approved.
2. Darker orange, then slightly brighter: `#ea461d` light, `#dc4922` dark. Replace dotted KPI bars with trend lines.
3. Softer status colours in dark mode.
4. No card inside a card.
5. Build it: dashboard Home, setup checklist behind a top-bar button, keep options and navigation otherwise.
6. Remove the sidebar's border lines and the page panel outline.
7. Account options into a top-right profile menu; theme as a three-button toggle; Settings stays there.
8. Show the trial card (local test data only). Narrower sidebar, muted menu arrows, no hover rail, collapse button at
   the bottom as double arrows.
9. Search centred; "To do" with a progress ring (smaller); bell after the store switcher.
10. White search box; orders row above the sales chart; plain black buttons with a light gradient; a little more padding.
11. View-store icon beside the store name; rounded search box; Sign out back to the sidebar foot.
12. Full width everywhere; Settings menu rounded with a thin scrollbar; trial card white.
13. Compact buttons everywhere; grey outline buttons on white; smaller codes and copy icons.
14. Main sidebar and Settings menu identical (pill hover, 12px, thin muted icons).
15. Dark mode surfaces: lighter, then settled on `#1c1c1c` page and `#0a0a0a` frame.
16. One table text size and heading style; table borders; Pages header alignment.
17. Sign-in and recovery pages after Loopo's, for staff and customers; centred heading; Google button kept.
18. No scrolling inside tables.

**Decided for later:** Super Admin gets the same system next. Storefront keeps each store's theme.

## Decisions and trade-offs
ADR-071 and `docs/MERCHANT-DESIGN-SYSTEM.md`. Several rules are applied by CSS on `data-slot` hooks rather than per page,
so they are one-place but broad. Shared changes that Super Admin or storefront pages also receive: icon-button icon sizes,
`MetricCard` markup, content screen headers and table borders, and the store `AuthShell` card.

## Verification
- After merge: CI, the staging smoke test and the production deploy for #491 succeeded on 2026-12-25. The live site was not checked by eye.
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`, admin build; tests for `@bs/ui`, `@bs/admin`, `@bs/superadmin`,
  `@bs/web` (fast). Gate results are in the pull request.
- Browser (local install): the admin's main pages for width, overflow and load errors (59 routes); Home, Analytics, Orders,
  order detail, Settings pages, Discounts, Pages, Blog, Categories, Collections by eye; sign-in, forgot, reset, invite
  (admin) and sign-in, register, reset (customer).
- e2e `admin.spec.ts`: sign in, search, sign out and team invite pass locally; updated for the profile menu. The demo-data
  test fails locally only because this install has two "Cotton Kurta" products.
- NOT verified: phone widths, B2B order detail (no local B2B orders), the emailed-code and authenticator screens,
  keyboard-only walk, reduced motion, markets and media e2e specs.
- Modern Web Guidance: the drawer and menus reuse the shared `Sheet` and `DropdownMenu`; searched `side drawer dialog`;
  `legacy-scan` of `components/home` and `packages/ui/src/styles` had 0 findings.

## Docs updated
- [x] `docs/MERCHANT-DESIGN-SYSTEM.md`, `docs/admin-ui-standards.md`, `docs/ARCHITECTURE.md`
- [x] ADR 071
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md`, `CHANGELOG.md`

## Follow-ups and open questions
- Super Admin restyle.
- Phone-width pass over the new shell and pages.

## Definition of done
Gate passes, tests added for the theme's contrast and sidebar defaults, docs updated, no secrets or generated files.
