# ADR-059: Wishlist, saved-product insights and alerts

- **Status:** Proposed
- **Date:** 2026-12-05
- **Plan reference:** docs/WISHLIST-PLAN.md

## Context
Shoppers need to save products from any card, product page and the header; merchants want to see what each customer
saved and which products are most wanted. The old `wishlist_items` table was per variant and unused by any screen.

## Decision
- **One saved row per customer and product.** The variant is optional (`ON DELETE SET NULL`), so any product type can be
  saved and a deleted variant never loses the save. Limit 200 per customer.
- **Per store, off by default** (`store_settings.wishlist_settings`), with the label "Wishlist" or "Favourites". No
  separate feature flag.
- **Guests keep product ids in `localStorage`**; they are merged into the account at sign-in. Nothing about a guest is
  stored on the server.
- **No per-card hydration.** Hearts are server-rendered `[data-wish]` buttons with one delegated listener; the painting
  code is loaded when idle. Cached pages stay the same for every shopper.
- **History** (`wishlist_events`: saved, removed, moved to cart) is kept 24 months and drives the popularity report,
  customer interests, segment rules and segment-only discounts. Reading it needs `customers.read`. It is included in the
  privacy export and removed when a customer is deleted.
- **Alerts** (back in stock, price at least 5% below the price when saved) are marketing email: only subscribed
  customers, at most one a day, hourly job `wishlist.alert_sweep`. The comparison uses base market prices and ignores
  state pricing.
- **Share links** are read-only, random, one per customer, revocable, `noindex` and `no-referrer`, and show products only.

## Consequences
- The share token is stored as is (it grants only a list of public products).
- The store's privacy policy should mention saved-product history; wording is the owner's.
- No campaign sender exists: merchants act on the insights with segments and discount codes.
