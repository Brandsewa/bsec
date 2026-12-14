# Merchant dashboard fixes: mark as paid, sales channel, profit cards, order form

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `claude/project-thread-ugfrd5` (merged in #437, 36c814f)
- **Area:** db, contracts, domain, web (API), admin, ui
- **Type:** feature
- **Supersedes:** none

## Summary
A batch of merchant-requested fixes to the store admin. Orders whose payment is pending can now be marked as paid (online or bank transfer, optional transaction ID). Orders carry a sales channel (Online or POS / Offline) that staff can set and correct, and analytics can be filtered by it. The analytics dashboard and the Sales over time report show gross and net profit. The manual order form fills a picked customer's phone and saved address and accepts a separate billing address; the phone placeholder is masked. The order page labels product cost as tax-inclusive and has a copy button on address line 1.

## Release note
You can now mark an unpaid order as paid from the order page, choosing online or bank transfer and adding a transaction ID if you have one. Every order shows its sales channel (Online or POS / Offline); you can pick it when creating an order and change it later, and Analytics can show one channel at a time. Analytics now shows gross profit and net profit, and the Sales over time report opens with summary cards. Picking an existing customer on a new order fills their phone and saved address.

## What changed
- Migration `0149_order_channel`: `orders.channel` text, default `online`, CHECK `online|offline`. Existing orders read as `online` (no rewrite).
- `admin.orders.markPaid` (`POST /admin/orders/{id}/mark-paid`) and `markAdminOrderPaid` in `packages/domain/src/orders/manual-lifecycle.ts`.
- `admin.orders.setChannel` (`POST /admin/orders/{id}/channel`) and `setAdminOrderChannel` in `packages/domain/src/admin/orders.ts`; `orders.createDraft` takes `channel` (default `offline`); `orders.get` returns `channel`.
- Analytics (`packages/contracts/src/analytics.ts`, `packages/domain/src/analytics/reports.ts`): `channel` filter input; overview `profit` block; report `summary` cards (Sales over time); Sales by sales channel now groups by channel (Online, POS / Offline) instead of `source`.
- Admin: Mark as paid button and dialog, sales channel select in the Summary card, copy button on address line 1, "Product cost (incl. tax)" (`apps/admin/src/routes/_store/orders_.$orderId.tsx`, `components/order-profit-card.tsx`); order form channel select, customer autofill with saved-address pickers and an optional billing address (`orders_.new.tsx`, `lib/india.ts` `indianStateName`); channel select in `components/analytics/range-controls.tsx`; profit KPIs on `/analytics`; summary cards on the report page.
- `@bs/ui` `SimpleSelect` takes `disabled`.

## Decisions and trade-offs
- Cost prices are treated as tax-inclusive (owner, 2026-12-14); profit is labelled "incl. tax" until tax is split out.
- Mark as paid is only for payment status `pending`. COD orders keep "Mark delivered and cash collected". A gateway order that was never paid gets a manual payment row beside its gateway row; online checkout is not live, so no gateway capture can race it today.
- Existing admin-made orders stay `online` after the migration, because some were typed in from the old website; merchants correct them on the order page. New staff orders default to POS / Offline.
- Net profit includes store expenses (rent, salaries...) dated in the range except stock purchases (goods are costed when sold). Expenses belong to no channel, so with a channel chosen net profit counts only costs recorded on that channel's orders. Net profit is shown only with `finance.read`; gross profit follows the existing profit reports (`analytics.read`).
- Pincode autofill (item 8 of the request) was not built: the system has a pincode to state directory (`platform_in_pincodes`, State Pricing app) but no city data.
- One branch and one PR for the batch (session branch rule), one commit per area.

## Verification
- Ran (Node 22 for the gate scripts, Node 26.15 for the dev servers): `pnpm turbo run typecheck` (all packages pass); `pnpm turbo run lint` on admin, ui, domain, contracts, db, web (0 errors; 7 existing warnings in web files this change does not touch); `pnpm docs:check` (ok, migrations lock 144); `node scripts/test-affected.mjs` (18 tasks pass, admin 180 tests); real Postgres 18: `test/manual-lifecycle.int.test.ts` 15 pass, `test/analytics-reports.int.test.ts` 11 pass, `test/isolation.int.test.ts` 2352 pass; `pnpm turbo run build` (6 tasks pass).
- Exercised by hand (local stack: migrated database with the demo store, `next dev` web API and Vite admin, Playwright Chromium at 1366 px and 375 px): new order, picking a customer with two saved addresses fills phone, shipping address (state code `WB` mapped to West Bengal) and, with "Billing address is the same" unticked, a saved billing address; the channel defaults to POS / Offline; the order is created pending; Mark as paid with Online and a transaction ID makes it Paid and confirmed and hides the button; the channel select changes it to Online with a toast; address line 1 has its copy button; `/analytics` shows Gross profit and Net profit; Sales over time shows the summary cards for all channels and for POS / Offline only.
- NOT verified: a keyboard-only pass of the new dialog and selects (they are the existing `@bs/ui` Dialog, RadioGroup and SimpleSelect); reduced motion (nothing new animates); the production database migration (runs on deploy).
- Modern Web Guidance: guides `forms`, `autofill-address-form`. The new billing fields use real labels, `fieldset`/`legend`, `inputMode="numeric"` for PIN, and the radio choice is a native radio group in a `fieldset`. Deviation: customer fields keep `autoComplete="off"` as the existing form does, because staff type someone else's details and browser autofill would offer the merchant's own. `legacy-scan` on `apps/admin/src/routes/_store`, `apps/admin/src/components`, `apps/admin/src/lib`, `packages/ui/src/components`: one finding in this change (copy then sort), fixed with `toSorted`; then 0.
- Known wording: marking paid adds the state machine's own "Payment captured for amount 24900" line (paise) to the timeline next to the readable one; that message is shared with gateway captures and was left as is.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 5 migrations, admin routes, 23, 28; last verified)
- [x] ADR: not needed (no architectural change; extends ADR-047 reports and ADR-061 order profit)
- [x] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md` In flight

## Follow-ups and open questions
- Pincode to city and state autofill needs a city column in the pincode directory (India Post data has office and district names) and a lookup endpoint; owner to decide.
- The orders list has no channel column or filter yet.

## Definition of done
See `AGENTS.md` section 7; status is stated in the PR.
