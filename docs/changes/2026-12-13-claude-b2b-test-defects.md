# B2B: test defects fixed, receipt and refund vouchers added

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `fix/b2b-test-defects`  (merged in #421, cff886cd)
- **Area:** db, domain, contracts, web, admin
- **Type:** fix
- **Supersedes:** none

## Summary
Fixes the defects found in the B2B test round of 13 December and the one legal gap found in the GST research: money received before the tax invoice now gets a receipt voucher. The list of items and the reason for each resolution is in `docs/B2B-FIX-PLAN.md`.

## Release note
Trade orders: credit notes now always show the GST that was charged, advances get a numbered receipt voucher you can download, price list imports explain mistakes row by row and no longer clear settings for columns you leave out, and Tally exports keep the same voucher numbers.

## What changed
- Claim credit notes are built from the tax invoice's stored lines; after 30 November of the following financial year they carry no GST adjustment. The claim screen reminds the merchant about the buyer's acceptance in IMS.
- Receipt and refund vouchers (`packages/domain/src/b2b/vouchers.ts`): numbered when a payment is verified before the invoice, for GST-registered sellers only. New routes `/api/admin/b2b/vouchers/:id/pdf` and `/api/storefront/b2b/vouchers/[id]/pdf`.
- Migration `0147_b2b_vouchers` (nullable `b2b_payments.voucher_number`).
- CSV import: a missing column keeps the current value, a blank cell clears it (the preview lists what will be removed), unreadable cells are row errors. The import output gains `warnings`.
- Tally: fixed voucher numbers and a fixed `REMOTEID`/`GUID` per voucher.
- Sales order PDF: seller GSTIN, rows kept whole, repeated headings, page numbers, "Free".
- Buyer account: India time on the server and the visitor's time in the browser; readable statement dates; pasted-list problems one per line.

## Decisions and trade-offs
- Payments recorded before this change get no voucher number.
- Freight on orders with mixed GST rates stays at the highest rate (never underpays).
- Whether TallyPrime updates on a changed voucher depends on its overwrite setting and was not tried.

## Verification
- Ran: `pnpm typecheck`; `b2b.int.test.ts` 22 pass; `b2b-price-csv.test.ts` 2 pass. Further gate results are in the pull request.
- NOT verified: the changed screens in a browser (to be walked on the demo store after deploy), the voucher and PDF layouts by eye, a TallyPrime import. Tax treatment not confirmed by a CA.
- Modern Web Guidance: searched date and time display, and import error lists; no matching guide beyond form error feedback. `legacy-scan` of the three touched screen folders: 0 findings.

## Docs updated
- [x] ADR-062 (amendment)
- [x] `progress.md` (in flight)
- [x] `docs/ARCHITECTURE.md` (migration list, section 29)
- [ ] `DEPLOYMENT.md` not needed

## Follow-ups and open questions
- CA: mixed-rate freight, IMS proof to keep, composition sellers' advances.
- Notion not updated.

## Definition of done
Gate as above, tests added, no secrets or generated files.
