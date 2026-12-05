# ADR-056: Tax rates by region and class, registration numbers and suggested rates

- **Status:** Proposed
- **Date:** 2026-12-05
- **Plan reference:** `docs/TAX-PLAN.md`; amends ADR-040 and multi-market plan decisions 4 and 8

## Context
Market tax rows had one rate for every product and could not say whether a state rate comes on top of the country rate or instead of it, so Canada (GST plus PST, or HST) and exempt goods could not be set up. Invoices outside India could not show per-line tax or the seller's registration number. The owner also asked for suggested rates for India and Canada, which ADR-040 ruled out.

## Decision
1. `market_tax_rules` gains `tax_class_id` (null = every product) and `mode` (`add` or `replace`). A row for a class is used instead of all-class rows at the same level (country, or state/province). A `replace` state row stands in place of the country rows. Shipping uses all-class rows and keeps the market's "tax shipping" switch.
2. Order lines snapshot their tax (`order_items.tax_lines`); invoices and credit notes read the snapshot.
3. `tax_registrations` (tenant table, forced RLS) holds one number per country or state/province; invoices snapshot the destination's numbers.
4. India GST keeps its own engine and keeps reading the rate on the tax class.
5. Suggested rates may be offered. They live in code (`@bs/contracts/tax-suggestions`) with an "as of" date and a source link. Nothing is applied until the merchant presses "Load suggested rates", confirms they are responsible, reviews and (for Canada) saves. The date accepted is written to `audit_logs`. A later change to our list never changes a store's rates. The US list is empty.

## Consequences
- We now carry rate data that goes stale; it must be rechecked against official sources when rates change.
- Deleting a tax class also deletes the rate rows set only for it.
- Rates are whole basis points, so Quebec's 9.975% is stored as 9.98%.
- US county and city taxes are not looked up. An automatic tax service stays out of scope.

## Alternatives considered
- A new `tax_rates` table independent of markets: needs a data migration and risks counting a row twice; the existing table already belongs to the place being sold to.
- Moving India rates into rate rows: changes how live Indian stores are charged for no gain now.
- Per-row "applies to shipping": no case needs it yet; the market switch stays.
