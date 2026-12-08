# Order header with copy button, invoices card with view in a new tab

- **Date:** 2026-12-08
- **Agent:** claude
- **Branch:** `fix/order-header-invoices` (merged in #395, 83964d5b)
- **Area:** admin, ui
- **Type:** fix
- **Supersedes:** none

## Summary
Owner layout feedback on the order page.

## Release note
The order page heading shows the order ID with a copy button, and invoices can be opened in a new browser tab as well as downloaded.

## What changed
- Heading "Order ID: X" with an icon-only `CopyableId` (new `iconOnly` prop); the line below shows only when the order was placed.
- Invoices card sits under Summary; type, financial year and date are in its header (per row when there are several documents); new open-in-new-tab button (`viewOrderInvoicePdf`).
- Expected profit card: the cost price note sits directly under the title.

## Decisions and trade-offs
The tab is opened inside the click and filled once the PDF arrives, because the request needs the store header and a plain link cannot send it.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`, `pnpm test:affected`.
- Order page viewed in a headless browser with mocked API data at 1440 px and 375 px; the new tab loaded the mocked file. A real PDF in a real browser viewer was not tried.
- Modern Web Guidance: reuses `@bs/ui` CopyableId, Button and Card. `legacy-scan` of `apps/admin/src` and `packages/ui/src`: 0 findings.

## Docs updated
- [x] `progress.md`; others not needed

## Follow-ups and open questions
None.

## Definition of done
Gate as above; no secrets or generated files in the diff.
