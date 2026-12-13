# B2B: retail free items no longer enter a trade buyer's cart

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `fix/b2b-trade-cart-offers`  (merged in #413, 12c8d8e5)
- **Area:** domain, web, docs
- **Type:** fix
- **Supersedes:** none

## Summary
Found on the demo store: a retail "free items" offer added its free units to a trade buyer's cart, the trade view counted them as ordered units, and a purchase order would have charged for them. A trade buyer's cart now gets no retail free items, any already there are removed, and only the buyer's own units are priced. **Buy it now** is also hidden for trade buyers.

## Release note
Trade buyers' carts no longer pick up free items from your retail offers, which could have been charged on their purchase order. Shoppers and trade buyers can attach photos to returns and claims again.

## What changed
- Owner decision: digital products are outside B2B. A trade buyer sees their retail price (with coupons and Buy it now), and buys them at normal checkout; `/cart` lists them apart from the purchase order, and sending the order leaves them in the cart.
- The storefront security policy blocked the browser's direct upload to the private photo bucket, so claim photos (and ordinary return photos) failed with "Failed to fetch". `connect-src` now includes the storage endpoint the upload links are signed for (`middleware.ts`, `lib/csp.ts`, test in `test/csp.test.ts`). The bucket must also allow the store's origin in its CORS rules; that is not checked yet.
- `TenantContext.tradeBuyer`, set by the cart routes; `syncAutoFreeLines` plans nothing for them.
- `priceCartForTrade` subtracts any stored free units.

## Verification
- Ran: `pnpm typecheck` (domain, web), `pnpm lint`, `discounts-autoadd` and `b2b` database tests (30 pass).
- NOT verified: the fixed cart in a browser (needs a deploy).
- Modern Web Guidance: not applicable (one existing option switched off).

## Docs updated
Not needed: no structure, route or table change.

## Follow-ups and open questions
- The mini cart's button still reads "Proceed to Checkout" for a trade buyer; it lands on the purchase order.
