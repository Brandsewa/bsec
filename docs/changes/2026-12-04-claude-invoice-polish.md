# Invoice layout and tax detail polish

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `fix/invoice-polish` (merged in #365, `ff3dc8a5`)
- **Area:** domain
- **Type:** fix
- **Supersedes:** none

## Summary
The owner reviewed two live invoices. The logo, addresses, spacing and tax rows are tidier.

## What changed
- `packages/domain/src/orders/invoice-pdf.ts`: logo trimmed of empty margins, fixed height, on the title row; addresses
  are a street line and a "City, State, Country, Pincode" line with repeats removed; roomier item table showing the
  CGST + SGST split; tax rows per rate ("CGST @ 9%"); amount in words inside the total band; more space above the
  declaration; the "no GSTIN" sentence removed.
- Existing invoices change too: the PDF is rendered on demand. Stored amounts are unchanged.

## Verification
- Ran: invoice unit and real-database tests, domain typecheck and lint; rendered a sample and checked it by eye.
- NOT verified: the two live stores' own logos with the new sizing.
- Modern Web Guidance: not applicable (backend only).

## Follow-ups and open questions
- Both sample stores have no GSTIN yet their invoices show GST. A seller without GST registration may not collect it:
  owner to set the GSTIN or the product tax rates (accountant to confirm).
- CGST and SGST can differ by a few paise because each line's tax is split with rounding.

## Definition of done
Tests added; no secrets or generated files.
