# Tax the cash-on-delivery fee at checkout as the invoice does

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `fix/cod-fee-tax` (merged in #369, 8c72f8eb)
- **Area:** domain, web
- **Type:** fix
- **Supersedes:** none

## Summary
India GST invoices taxed the cash-on-delivery fee with shipping, but checkout and admin orders did not, so with prices excluding GST the invoice was larger than what the buyer paid.

## What changed
- Checkout, the checkout preview and admin-created orders tax the fee with shipping, under the same shipping tax rule.
- **Charged amounts change:** Indian stores with prices excluding GST charge GST on the COD fee. With inclusive prices totals do not change.
- Invoice: an older order that added GST on shipping but not on the fee has the tax split out of the fee, so the invoice matches the order and the fee is still taxed.
- Market tax (non-India) is unchanged. Issued invoices are not touched.

## Decisions and trade-offs
- Owner decision 2026-12-05: the fee is part of the value of the supply (CGST Act s.15(2)(c)). Not confirmed by an accountant.
- "Shipping tax rule: none" leaves the fee untaxed too, as the invoice already did.

## Verification
Run on 2026-12-05: typecheck 19/19, lint, build ok; domain fast 866, web fast 328, web bundle budget 3 passed. Domain heavy: 3419 of 3420 tests in 177 of 178 files; `owner-permissions-stale-role` crashed its worker on start and passed when run alone. Three new real-database tests cover the fee (checkout and invoice, an older order, an admin order). db and platform heavy tests not run (no change there). Not walked in a browser. The only UI change passes the fee to the existing estimate, so no new web-platform guide or scan.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 19)
- [x] `docs/TAX-PLAN.md`
- [ ] ADR, `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- The admin "New order" estimate does not include the COD fee, so its preview is lower than the created COD order (older gap).
- Without the `settings.gst_v2` flag, checkout adds no GST at all, while an invoice for a tax-excluding store still adds it (older gap).
- Notion not yet updated.

## Definition of done
Not complete until merged.
