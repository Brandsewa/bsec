# Store GST status: no GST and in-state delivery when not registered or composition

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `feat/gst-registration` (merged in #374, 4de3a628; deployed 2026-12-05)
- **Area:** db, contracts, domain, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Indian stores can record their GST status on Settings > Taxes. Not registered and composition stores charge and show no
GST, issue no tax invoice and deliver only within their own state. A store that has not answered works as before.

## What changed
- Migration `0128_order_gst_status`: `orders.gst_status`, a snapshot taken when the order is placed.
- `checkout.tax.gstStatus` setting, validated and audited; new rules in `orders/gst-status.ts`.
- Checkout and staff orders refuse delivery outside the seller's state; checkout shows the reason before placing.
- Invoice PDF: "BILL OF SUPPLY" (composition) or "INVOICE" (unregistered, no GSTIN).
- Cart drops "GST included" for those stores; admin menu says "Invoice" instead of "Tax invoice".
- Platform plan invoices no longer use an unregistered store's GSTIN as the buyer GSTIN.

## Decisions and trade-offs
ADR-057, including why return credit notes keep their current timing. The statute text was not verified; ask an accountant.

## Verification
- `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`.
- Fast tests: all packages pass with `TURBO_CONCURRENCY=1`; admin tests timed out when run in parallel.
- New `gst-status.int.test.ts` (6, real Postgres) and `gst-status.test.ts` (3).
- Heavy tests: domain 3446 of 3446 (four files crashed their worker on start in the full run and passed alone), db 28, platform 184, web 3.
- After merging the refund approval change (#373), the GST migration became 0128; typecheck, lint, build, fast tests and the GST, refund, return and isolation database tests pass.
- Local browser walk (local database, setting removed afterwards): Taxes screen as unanswered and not registered, saved, 375 px; cart without "GST included"; checkout starts on the seller's state and shows the refusal for another state. Not walked: composition on screen, staff order screens, invoice PDF, keyboard-only pass.
- Modern Web Guidance: `forms`, `accessibility` (native radios in a fieldset, `role="alert"` for the refusal);
  `legacy-scan` found nothing in admin settings, web checkout and web cart.

## Docs updated
- [x] ADR-057 and `docs/adr/README.md`
- [x] `docs/ARCHITECTURE.md`, `docs/TAX-PLAN.md`, `progress.md`
- DEPLOYMENT / RUNBOOK: not needed.

## Follow-ups and open questions
- Confirm with an accountant: thresholds, sections 32, 10, 24 and 34(2), and the bill of supply wording.
- Marketing pages and the Store Details hint still speak of GST tax invoices in general.
- Orders placed before this change have no snapshot and are invoiced as they were charged.
- Notion not updated.

## Definition of done
Gate and tests as above; no secrets or generated files in the diff. After merge: update this record, remove the "In flight"
line, delete the branch and worktree.
