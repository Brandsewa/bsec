# Back-dated orders, short order IDs, order costs with profit, delete any archived order

- **Date:** 2026-12-08
- **Agent:** claude
- **Branch:** `feat/order-backdate-costs-delete` (merged in #392, 87195674)
- **Area:** db, contracts, domain, web (API), admin
- **Type:** feature
- **Supersedes:** the delete refusal checks of ADR-024

## Summary
Owner request: enter past orders, tell order IDs and invoice numbers apart, delete archived orders whatever their status, and record extra costs on an order with its profit shown. See ADR-061.

## Release note
You can now add an order with an earlier date, and record shipping, packaging and other costs on any order; the order page shows the profit and margin, and the costs appear in Finance > Expenses.
New orders get a short ID such as K7M4QX, and the orders list shows the invoice number in its own column. Archived orders can be deleted from Orders > Archived.

## What changed
- `/orders/new`: order date, "already received" and "take out of stock" choices.
- Order ID = optional prefix + 6 characters; Settings > Orders keeps only the prefix. Orders list and CSV show "Invoice no.".
- Order page: profit card with cost entry and removal (`admin.orders.profit`, `apps/admin/src/components/order-profit-card.tsx`).
- Expenses list and CSV show the order ID. The CSV export was capped at 100 rows; it is not any more.
- `deleteOrders` deletes any archived order and reverses its ledger entries.
- Migration `0133_order_costs_backdating`.
- Removed `apps/admin/test/orders-bulk-bar.test.tsx` (it only covered the removed eligibility rule).

## Decisions and trade-offs
ADR-061. Existing orders keep their numbers. A prefix the merchant typed is kept; generated ones are cleared. Only delivered, cancelled or returned orders can be archived (unchanged).

## Verification
- Ran locally: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`, `pnpm test:affected` (18 tasks pass).
- Real-database tests: NOT run locally (the Docker engine on this machine did not respond). They run in the CI heavy shards on the pull request.
- NOT verified: no screen was opened in a browser (no local database), so the order page, new-order page, orders list and settings are untested by hand, including at 375 px and by keyboard. The e2e suite runs only on `main`.
- Modern Web Guidance: followed `forms`; searched "date input form field past dates" and "inline add line item amount form". `legacy-scan` of `apps/admin/src` and `apps/web/src/app/track`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 7 migration table, section 28)
- [x] ADR-061, ADR-024 status
- [ ] `DEPLOYMENT.md` not needed (no env, service or pipeline change)
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Deleting an invoiced order leaves a gap in the invoice series; GST rules expect invoices to be kept. Owner's choice, warned in the dialog.
- Back-dated orders use today's tax rates, and their invoice carries the date it is created.
- Order costs are recorded as paid from bank; change that in Finance > Expenses.

## Definition of done
Gate and tests as listed under Verification; docs updated; no secrets or generated files in the diff.
