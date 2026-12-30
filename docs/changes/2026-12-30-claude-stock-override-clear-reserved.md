# Trade quantity override in the shop, and Clear reserved stock

- **Date:** 2026-12-30
- **Agent:** claude
- **Branch:** `fix/stock-reserve-b2b` (not merged yet)
- **Area:** domain, contracts, web, admin
- **Type:** fix
- **Supersedes:** none

## Summary
Two stock problems reported by the owner from a live store.

1. The price list's quantity override (`price_list_items.ignore_stock`, migration 0153) was honoured when a purchase order was approved, but never by the shop. A signed-in trade buyer saw "Out of stock" and could not add the item.
2. Reserved stock left behind by an earlier counting fault (no order holds it) had no way to be released from the admin.

## Release note
B2B buyers can now order products marked "any quantity" on their price list even when the stock count is zero. In Inventory, when reserved stock has no order behind it, you can release it with "Clear reserved stock".

## What changed
- `loadPriceBook` reports `ignoreStock` from the company's own list (the same rule as `unlimitedStockVariants`). For that buyer the product page shows the variant as in stock with no count, product cards can add it, and the "In stock" filters keep it. Retail shoppers are unchanged.
- The search box and search page now pass the trade buyer's price list, so search shows their prices and stock too.
- `clearUnlinkedReserved` (`admin.inventory.clearReserved`, `inventory.write`): sets reserved to the sum of active holds, under a row lock, and writes an `inventory.reserved_cleared` audit row. Units held for orders are never released.
- Reserved stock panel: "Clear reserved stock" button with a confirmation, shown only when there are unlinked units.

## Verification
- Type check and lint (38 of 38), all quick tests, production build and `docs:check` pass.
- Real database: store privacy (2,751) and the shop, B2B, reserved stock and catalog suites pass. New tests: the clear action (only unlinked units, permission, audit row, other store refused) and what a trade buyer and a retail shopper see for an out-of-stock item with the override.
- Local browser at 1280 px: created stuck stock, opened the panel, pressed Clear and confirmed; reserved went 2 to 0, on hand unchanged.
- Not checked in a browser: the trade buyer's product page (covered by the database test), phone width of the button.
- Modern Web Guidance `legacy-scan` on the changed admin folder: no findings. The dialog is the existing shared `ConfirmDialog`.

## Open questions
- A list that inherits from a parent list does not take the parent's override (unchanged behaviour).
