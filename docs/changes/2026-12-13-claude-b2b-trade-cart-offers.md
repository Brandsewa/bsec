# B2B: retail free items no longer enter a trade buyer's cart

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `fix/b2b-trade-cart-offers` (not merged yet)
- **Area:** domain, web
- **Type:** fix
- **Supersedes:** none

## Summary
Found on the demo store: a retail "free items" offer added its free units to a trade buyer's cart, the trade view counted them as ordered units, and a purchase order would have charged for them. A trade buyer's cart now gets no retail free items, any already there are removed, and only the buyer's own units are priced. **Buy it now** is also hidden for trade buyers.

## Release note
Trade buyers' carts no longer pick up free items from your retail offers, which could have been charged on their purchase order.

## What changed
- `TenantContext.tradeBuyer`, set by the cart routes; `syncAutoFreeLines` plans nothing for them.
- `priceCartForTrade` subtracts any stored free units.

## Verification
- Ran: `pnpm typecheck` (domain, web), `pnpm lint`, `discounts-autoadd` and `b2b` database tests (30 pass).
- NOT verified: the fixed cart in a browser (needs a deploy).
- Modern Web Guidance: not applicable (one existing option switched off).

## Docs updated
Not needed: no structure, route or table change.

## Follow-ups and open questions
- A digital product still shows a trade price although a trade buyer cannot order it (purchase orders exclude digital goods, and checkout refuses them). Owner decision needed.
- The mini cart's button still reads "Proceed to Checkout" for a trade buyer; it lands on the purchase order.
