# B2B: trade prices on the normal storefront, and the rest of the plan's "Later" items

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/b2b-storefront-and-credit`  (merged in #412, 1cf7518f)
- **Area:** db, domain, contracts, web, admin, worker jobs
- **Type:** feature
- **Supersedes:** none

## Summary
Trade buyers can now shop the store's ordinary pages at their own prices and send the cart as a purchase order (owner's request after testing the order sheet). The plan's "Later" list is also built, except the items under Follow-ups.

## Release note
Your trade buyers can now browse your store as usual and see their own prices, then send the cart to you as a purchase order. You can also set credit limits, offer "buy 10 get 1 free", price by margin off MRP, take orders on a buyer's behalf, see statements, and export trade vouchers for Tally.

## What changed
- **Storefront trade mode:** a signed-in trade buyer (base market only) gets their list price on product and listing pages; hidden items disappear; retail coupons and offers are not shown; `/cart` becomes a purchase order form; checkout redirects to the cart and `placeOrder` refuses them. Cached loaders take `#<priceListId>` in the scope key (`server/market.ts`, `cached-storefront.ts`), and price list saves invalidate them.
- **Credit:** per-company credit limit and "no new credit while overdue", checked when a sales order is accepted or first paid (`b2b/credit.ts`). Statement in admin (with CSV) and at `/account/trade/statement`.
- **Documents:** sales order PDF for the buyer; "What they see" price preview for staff.
- **Pricing:** a list can work from margin off MRP (compare-at price); schemes add free goods as a zero-priced line.
- **Operations:** daily balance reminders (queue `b2b.reminder_sweep`, 10:00 IST; 3 days before, on the day, then weekly); TallyPrime XML export of trade invoices, credit notes and receipts.
- **Ordering:** claim photos (private return-photo bucket, excluded from its orphan cleanup); order from a pasted or uploaded SKU list; staff can place an order for a company.
- Migrations `0141_b2b_credit`, `0142_b2b_margin`, `0143_b2b_claim_photos`, `0144_b2b_schemes`. All expand-only.
- Two analytics tests already fixed on the earlier branch are unaffected.

## Decisions and trade-offs
- The owner did not answer whether a trade buyer may also buy at retail; the recommendation was built: **no**. A trade buyer's sign-in is always in trade mode.
- Trade prices replace state prices and apply in the base market only.
- Price filtering and sorting on listings still use retail prices, and the mini cart's totals are re-priced but show no scheme line.
- Editing a paid line's quantity on a sales order does not recalculate its free line; staff adjust it by hand.
- Free goods are billed as a zero-value line. **A chartered accountant should confirm the GST and input tax credit treatment.**
- The Tally file uses ledgers "Sales", "CGST", "SGST", "IGST", "Round Off", "Bank" and one per company.

## Verification
- Ran: see the pull request for the gate results. New real-database tests in `packages/domain/test/b2b.int.test.ts`; every new admin procedure is mapped in `isolation.int.test.ts`.
- Exercised by hand: **nothing in a browser yet.**
- NOT verified: the Tally XML was not imported into TallyPrime; claim photo upload against real storage; reminder emails being delivered; the PDF's layout by eye.
- Modern Web Guidance: `legacy-scan` on `apps/web/src/components/account/b2b`, `apps/web/src/app/account` and `apps/admin/src/routes/_store/b2b`: 0 findings. **Guides were not searched before writing**, which section 3a asks for; the screens reuse the existing form, field-error and kit patterns.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections: migrations, 29)
- [x] ADR-062 (amended)
- [x] `docs/B2B-PRICE-LISTS-PLAN.md` (section 9 marked built)
- [ ] `DEPLOYMENT.md` not needed: no new environment variables or services
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Not built from "Later": several shipments per order, replacements, markets outside India.
- Claim refunds or credit carried to a later order, and posting claims to the finance ledger, are still open (ADR-062 consequences).
- Demo store test of the new screens after deploy.

## Definition of done
Gate to pass before push; browser walk-through outstanding; Notion not yet updated.
