# ADR-057: A store's GST status decides tax, documents and where it delivers

- **Status:** Proposed
- **Date:** 2026-12-05
- **Plan reference:** docs/TAX-PLAN.md section 8

## Context
Every Indian store was treated as GST registered: `taxRegime()` returned `gst` with or without a GSTIN and tax collection
defaulted to on. A seller who is not registered, or is under the composition scheme, must not collect GST, must not issue a
tax invoice, and in general may not sell to another state without registration (composition sellers may not at all).

## Decision
- `store_settings.checkout.tax.gstStatus` is `registered`, `unregistered`, `composition` or absent.
- **Absent keeps the behaviour from before this ADR**, so a deploy never blocks a live store. The Taxes screen asks for an
  answer. Once answered it can be changed but not cleared.
- `unregistered` and `composition`: no tax in any market of an Indian merchant (with or without `settings.gst_v2`);
  delivery only to the seller's own state, at checkout and on orders staff create; other countries are refused. The cart
  and checkout do not claim GST is included.
- Registered and composition need a GSTIN; unregistered and composition need a seller state.
- Each order stores the status in `orders.gst_status` (migration 0128). Invoices and credit notes follow the order, so a
  later change of status never changes how an existing order is documented.
- Documents: composition is titled "BILL OF SUPPLY" with the declaration "Composition taxable person, not eligible to
  collect tax on supplies"; unregistered is titled "INVOICE" and prints no GSTIN. A stored GSTIN is kept so that earlier
  orders can still print it.

### Credit note timing for returns (unchanged)
A return keeps issuing its GST credit note when staff process the return, not when the refund succeeds. This is separate
from ADR-055, which governs refund records and their effects. The reasoning is that CGST section 34 ties a credit note to
a reversal of the supply (including goods returned), not to payment of the money. Section 34(2) limits the reduction of
tax liability and sets a declaration deadline (commentary gives 30 November after the financial year of the supply, or the
annual return date if earlier); a late credit note may not reduce the tax.

**The statute text was not verified**: the official pages could not be read from the build machine. Sections 32, 34, 10 and
24 as summarised here come from secondary sources and must be confirmed by an accountant.
Sources: <https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html>,
<https://www.zoho.com/in/books/kb/gst/why-am-i-not-able-to-apply-tax-to-the-credit-note.html>,
<https://cbic-gst.gov.in/composition-rules.html>,
<https://www.gstcouncil.gov.in/sites/default/files/e-version-gst-flyers/composition-levy-scheme.pdf>.

## Consequences
- A store that answers "not registered" or "composition" loses out-of-state and international orders, by design.
- Registration thresholds are not checked: the merchant answers for their own status.
- The platform does not file returns or compute the composition levy.

## Alternatives considered
- Infer "not registered" from a missing GSTIN: would silently stop tax and out-of-state sales on live stores.
- Read the current status when invoicing: would rewrite how past orders are documented.
- Issue the credit note when the refund succeeds: detaches it from the return it records, and risks the s.34(2) deadline
  when a refund is delayed.
