# Order status can be stepped back; one downloadable GST invoice per order

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `fix/order-revert-and-invoice-download` (merged in #358, `ae9ea25c`)
- **Area:** domain, contracts, web (API), admin
- **Type:** fix
- **Supersedes:** none

## Summary
A merchant could not undo an order status marked by mistake, and "Create GST invoice" issued a new number on every click
with nothing to download. Staff can now step a status back, an order gets one tax invoice, and every invoice and credit
note downloads as a PDF.

## What changed
- `revertAdminOrderStatus` (`orders/manual-lifecycle.ts`), route `admin.orders.revertStatus`, menu items with a confirm dialog.
- `generateInvoice` returns the existing tax invoice (order row lock); creation is audited; line snapshot kept in `invoices.totals.lines`.
- `orders/invoice-pdf.ts` and `GET /api/admin/orders/invoices/:id/pdf` (`orders.read`).
- Earlier duplicate invoices are kept and labelled "Duplicate of ..." in the admin and on the PDF. No migration.

## Decisions and trade-offs
ADR-054. Delivered orders whose delivery recorded the money (COD collected, or not marked paid) cannot be stepped back.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check` pass; test:fast domain 861, contracts 54, admin 166, web 327 pass.
- NOT verified locally: real-database tests (`order-revert-invoice.int.test.ts`, isolation) because the Docker engine
  would not start; they run in CI on the pull request. The screen was not driven in a browser (needs the database).
- Modern Web Guidance: only existing kit components used (`ConfirmDialog`, `Button`, `DropdownMenu`) and the existing
  download helper; the guide search CLI failed to start on this host, so no guide was retrieved.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (admin API list)
- [x] ADR 054
- [ ] `DEPLOYMENT.md` / not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Live store: the extra invoices already issued for SS00001 need the merchant's accountant (report as cancelled in GSTR-1).
- Undoing a collected COD delivery needs ledger reversal entries.
- The PDF uses standard fonts: names written in Indian scripts will not render correctly.
- The invoice total leaves out the COD fee (existing behaviour of `generateInvoice`).

## Definition of done
Gate partly run locally (see Verification); CI is the gate for database tests. No secrets or generated files.
