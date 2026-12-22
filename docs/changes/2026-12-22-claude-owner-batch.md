# B2B minimum order value, order pill, theme updates, document design, theme files

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/owner-batch-2026-12-22` (merged in #467, 17145c7c)
- **Area:** db, domain, contracts, blocks, web, admin, superadmin, platform
- **Type:** feature, fix
- **Supersedes:** none

## Summary
The owner's batch of 2026-12-22 (`docs/prompts/owner-batch-2026-12-22.md`). B2B price lists can carry a minimum order
value and B2B orders are marked in the order list. New stores get the whole latest theme, updates keep the store's
changes, every downloadable document shares the order invoice's layout, and themes can be built as files.

## Release note
You can set a minimum order value on each B2B price list, spot and filter B2B orders in your order list, and download a
purchase order PDF. Updating a theme now keeps your changes: preview it, publish it, or go back to a saved copy from
Online Store > Themes. Invoices, sales orders and vouchers share one cleaner design.

## What changed
- Migrations `0160_b2b_min_order_value`, `0161_theme_copies`. No env vars or jobs.
- `admin.orders.list` takes `orderType`. New `admin.themes.*` update and copy procedures, `platform.templates.importPackage`,
  `GET /api/admin/b2b/orders/:id/pdf`, `?type=po` on the buyer's order PDF.
- Activating another theme no longer offers page history as the way back; the previous theme is a saved copy.
- New layouts: `floating` header, `wordmark` footer, `editorial` product page. Test theme `themes/atelier.json`.
- Store creation failed to copy header, footer, product and collection pages and the theme colours; fixed.

## Decisions and trade-offs
- ADR-066. The minimum applies to staff-created orders as to buyers; a revised sales order below it only warns.
- A list does not inherit its parent's minimum.
- Stores themed before this keep all their colours on their first update (the installed values were not recorded).
- Stores created before this may still show "Update theme"; updating is now safe.
- Drizzle's generator needs old snapshots it does not have: both migrations are hand-written, as recent ones are.

## Verification
- Ran: `pnpm turbo run typecheck lint build` (44/44); domain suites for B2B (33), isolation (2427), themes, pages, media,
  provisioning, signup, invoices and billing; `@bs/db` (56, one file at a time); `@bs/blocks` (335); platform audit
  coverage (93); `pnpm theme:check`.
- Test databases: the shared reusable test container was also in use by another session and gave false failures; suites
  were run against a private container.
- Exercised by hand, locally: admin sign-in, price lists, theme library; storefront with the Atelier theme (home, product
  at desktop and 375 px, footer); a trade buyer's cart below the minimum. PDFs viewed: purchase order, sales order,
  receipt voucher, plan invoice.
- NOT verified: Super Admin screens (import, download, theme pictures) in a browser; the theme update dialog and order
  list pill in a browser; keyboard-only and reduced motion; a production build's CSP.
- Modern Web Guidance: searched "form submit requirement not met message" (`forms`); the submit button stays enabled and
  the reason is shown beside it. `legacy-scan` of `apps/web/src/components`, `apps/admin/src/routes/_store/online-store`,
  `apps/admin/src/components/b2b`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migrations, blocks and themes, B2B)
- [x] ADR 066
- [x] `DEPLOYMENT.md` not needed
- [x] `progress.md` in-flight; `CHANGELOG.md`, `docs/B2B-GUIDE.md`, `themes/README.md`

## Follow-ups and open questions
- The Atelier theme is rough, as asked; it has no new widgets, only new layouts.
- `themes/atelier.json` is not seeded anywhere: import and publish it in Super Admin to try it.
- Next's dev server logs on `/account/register` an uncached-metadata warning (not touched here).

## Definition of done
Gate as above; tests added (B2B minimum and filter, theme update, merge, theme files, audit); no secrets or generated files.
