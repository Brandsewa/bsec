# Order page and back-dated order revisions after owner testing

- **Date:** 2026-12-08
- **Agent:** claude
- **Branch:** `fix/order-page-revisions` (merged in #393, 9dceaaec)
- **Area:** ui, admin, contracts, domain
- **Type:** fix
- **Supersedes:** the cost entry layout of `2026-12-08-claude-order-backdate-costs-delete.md`

## Summary
The owner tested #392 online and asked for layout changes, shipping in the profit figure and a timeline record of cost changes.

## Release note
Additional costs are now added from a button on the order Summary and listed under the total, and every cost added or removed shows in the order timeline with your name. Profit now also takes off the shipping on the order. The order date uses the same calendar as the rest of the admin.

## What changed
- New order: shared `DatePicker` (now with min, max, month and year choice), options on one line, note in a grey box.
- Order page: "Additional cost" pop-up on Summary, costs listed under the total (`components/order-costs.tsx`); profit card moved to the bottom of the right column; compact, solid header buttons.
- Profit: shipping charged on the order (without tax) is counted as the shipping cost.
- Timeline: cost added, changed or removed, and invoice or credit note issued; staff events show the person's name.
- Design rules recorded in `docs/admin-ui-standards.md` section 8.

## Decisions and trade-offs
- Additional costs are the store's expense: they do not change what the customer pays.
- Shipping cost is assumed equal to shipping charged (owner request). It affects the profit card only; nothing is posted to Finance for it.
- Cost changes and invoices made before this release have no timeline entry.

## Verification
- Ran locally: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`, `pnpm test:affected`.
- Real-database tests: not run locally (Docker did not respond); CI heavy shards run them.
- Screens: viewed in a headless browser at 1440 px and 375 px with mocked API data (order page, cost pop-up, date picker, back-dated options). No horizontal overflow, no page errors. NOT checked against a real database, in dark mode or by keyboard only.
- Modern Web Guidance: same `forms` guide as #392; reused `@bs/ui` DatePicker, Dialog, ConfirmDialog. `legacy-scan` of `apps/admin/src` and `packages/ui/src`: 0 findings.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed (no route, table, job or env change)
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md`, `docs/admin-ui-standards.md`

## Follow-ups and open questions
- Older screens still use the browser date input (finance, expenses, refunds, pre-orders, segments, product editor).

## Definition of done
Gate and tests as above; docs updated; no secrets or generated files in the diff.
