# State prices on product cards (grids, carousels, search)

- **Date:** 2026-12-05
- **Agent:** Claude
- **Branch:** `fix/state-price-grids` (merged in #367, f332052a)
- **Type:** fix
- **Area:** storefront, State Pricing

## Summary
Product cards now show the shopper's state price, like the product page.

## Why
With State Pricing in automatic mode the product page showed the state price, but grids and carousels showed the default price (ADR-044).

## What changed
- `buildProductSummaries` (`packages/domain/src/storefront/catalog.ts`) now applies state prices to card price ranges and quick-add variants, base market only. It feeds collections, categories, all products, search, featured and Product showcase blocks.
- The cart page loads the theme's cart layout with the shopper's price scope, so product blocks there are priced too.
- Real-database test in `apps-state-pricing.int.test.ts`; it fails without the fix.

## Also done (production configuration, with the owner's go-ahead)
Cloudflare managed transform "Add visitor location headers" was switched on for the `bcom.si` zone. It was off, so no state was detected. The owner confirmed state prices on product pages afterwards. The MaxMind fallback is deliberately not set up.

## Verification
- `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`: pass.
- Domain tests matching catalog, market, search, block, state-pricing: 180 passed.
- Web-platform guides: not applicable (no markup, CSS or browser JavaScript changed).
- NOT run: the full suite, a browser walk-through, the live store.

## Open questions
- Product blocks in the blog templates still load without a price scope (default prices).
- `normalizeIndianState` has no alias for `CT` (old code for Chhattisgarh); not confirmed that Cloudflare sends it.
- The `main` run for f332052a passed, including the production deploy. The grids and carousels were not checked on the live store by the agent.
