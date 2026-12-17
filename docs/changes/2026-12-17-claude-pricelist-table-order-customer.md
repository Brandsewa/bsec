# Price list table (quantity override, compact, info hints) and create-order customer switch

- **Date:** 2026-12-17
- **Agent:** claude
- **Branch:** `fix/pricelist-table-and-order-customer` (merged in #445, abb88d06)
- **Area:** db, contracts, domain, admin
- **Type:** feature and fix

## Summary
B2B price list item table gets a Quantity override option, a compact layout (no SKU lines, variants fold under the product) and (i) hints. The create-order page no longer keeps the previous customer's address when the new customer has none.

## Release note
B2B price lists: tick "Quantity override" on an item to let buyers order any quantity whatever your stock (stock is not checked or reduced for it). Products with variants fold into one row, SKU lines are gone, and each column has an (i) explaining it. Create order: choosing another customer now clears the old customer's phone, name and address, and fills in the new customer's saved details.

## What changed
- Migration `0153_price_list_item_ignore_stock`; `price-lists.ts` (view, save, import), `place.ts` (`assertInStock`, `unlimitedStockVariants`), `createAdminDraftOrder` option `unlimitedStockVariantIds`; CSV column "Quantity override".
- `price-lists_.$id.tsx`: fold, no SKU, `Head` with `InfoTip`.
- `orders_.new.tsx` `selectCustomer`: resets the form, ignores stale answers.

## Decisions and trade-offs
- The override is read from the company's own list, not inherited from a base list.
- No stock is reserved or deducted for an overridden line, so stock counts do not move when it ships.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, admin fast tests (180), real-database b2b, order adjustment and isolation suites (2,400 tests).
- NOT verified: no screen opened in a browser.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 29, migration 0153)
- [ ] ADR and `DEPLOYMENT.md` not needed
- [x] `progress.md`
