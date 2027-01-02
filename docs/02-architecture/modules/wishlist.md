# Wishlist

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 26. Wishlist (ADR-059, plan `docs/WISHLIST-PLAN.md`)

Per store, off by default (`store_settings.wishlist_settings`, `/settings/wishlist`).

**Storefront.** Hearts are server-rendered `[data-wish]` buttons (cards, showcase block, header, product page) shown only when `body[data-wishlist]` is set; `components/wishlist/WishlistHost.tsx` holds one delegated listener and loads `paint.ts` when idle; `store.ts` keeps guest ids in `localStorage` and members' lists in memory. Pages `/wishlist` and `/wishlist/shared/[token]`; cart "Move to wishlist".

**Domain.** `customers/wishlist.ts` (shopper), `admin/wishlist.ts` (settings, popularity, customer view; `customers.read`), `system/wishlist-alerts.ts` (alerts). Segment fields `wishlisted_product`, `wishlisted_collection`, `wishlist_count`, `wishlisted_at`; discount audience `segment`.
