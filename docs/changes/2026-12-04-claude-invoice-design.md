# Order invoice PDF redesigned around the GST invoice particulars

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `feat/invoice-design` (merged in #359, `061ff600`)
- **Area:** domain, contracts, admin
- **Type:** feature
- **Supersedes:** none

## Summary
The order invoice now shows the store logo and contact details, title on the right, billed-to and shipped-to blocks
(always both) with email, phone, state code and GSTIN, variant and SKU per line, unit rate and discount, amount in words,
a declaration and a signatory line.

## What changed
- `orders/invoice-pdf.ts` rewritten layout and data loading. Logo from Branding (light logo), converted to PNG. Layout as under Decisions; there is no tax summary table.
- "TAX INVOICE" only when the invoice carries a seller GSTIN; otherwise "INVOICE".
- `generateInvoice` now includes the COD fee with shipping, so a new invoice totals what the buyer pays.
  Already issued invoices keep their stored amounts.
- Settings > Taxes has an "Invoice signature" image (`checkout.tax.signatureMediaId`, no migration), checked to be an
  image of the same store, audited with the other tax fields, printed above "Authorised signatory".
- Fix: saving general store settings replaced the whole `checkout.tax` block, dropping `shippingTax`, `taxCollection`
  and `version`. It now merges.

## Decisions and trade-offs
- Owner-reviewed on a local sample: item columns left-aligned except Amount; amount in words beside the tax rows; total in
  a shaded band; declaration then signature on the left; computer-generated note pinned to the foot of the last page.
- Layout set by the owner: logo and title; seller and document details; billed-to left, shipped-to right. No tax summary
  table (owner's choice), so a mixed-rate invoice shows each line's rate but only combined CGST/SGST or IGST totals.
- The signature is a normal media library file, so it is public to anyone who has its link. Like the logo it is read at
  render time: changing it changes older invoices' PDFs.
- Names, addresses and contacts are read when the PDF is rendered (not snapshotted), as before.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check` and the pre-push gate.
- Real database (local): `order-revert-invoice` 7 and `isolation` passed; domain fast 864 passed. A sample invoice was
  rendered from the local demo store with logo and signature read from local storage.
- NOT verified: the Taxes screen in a browser (needs a sign-in); production object storage.
- Modern Web Guidance: searched "image file upload field"; the screen reuses `MediaField`; legacy-scan of
  `routes/_store/settings` found nothing.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` / not needed (route and file unchanged)
- [ ] ADR / not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- CGST and SGST can differ by a paisa or two (existing per-line rounding).
- Seller details are not snapshotted on the invoice; editing them changes older PDFs.
- Indian-script names need an embedded font. No e-invoice (IRN/QR).
- Rule 46 particulars, especially the signature requirement, should be confirmed by the merchant's accountant.

## Definition of done
- [x] Domain logic, real-database test, change record, progress.
- [ ] Browser walk of the Taxes screen.
- [ ] Notion not updated (this change, nor #358).
- [x] No secrets or generated files.
