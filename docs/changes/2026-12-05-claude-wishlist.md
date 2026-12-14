# Wishlist, saved-product insights, alerts and share links

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `feat/wishlist` (merged in #381, `a688560`)
- **Area:** db, contracts, domain, web, admin, blocks, block-editor
- **Type:** feature
- **Supersedes:** none

## Summary
Stores can let shoppers save products (heart on cards, product page and header, `/wishlist` page, cart "Move to
wishlist"). Staff see each customer's saved products, a most-saved report, segment rules and segment-only discounts.
Optional back-in-stock and price-drop emails and read-only share links. Off by default for every store.

## What changed
- Migration `0129_wishlist`: `wishlist_items` reshaped, new `wishlist_events` and `wishlist_shares`,
  `store_settings.wishlist_settings`, analytics event `add_to_wishlist`.
- Queue `wishlist.alert_sweep` (hourly).
- `admin.wishlist.*` (settings, popular, customer, customerCounts); storefront `/api/storefront/wishlist/*`.
- Admin: `/settings/wishlist`, `/saved-products`, customer profile card, optional "Saved" column on Customers, product
  page card, segment conditions, discount audience "Customers in a segment".

## Decisions and trade-offs
See ADR-059. A failed alert send waits a day before the next try. The "Saved" column cannot be sorted.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check` pass; web unit tests 328 pass, other affected
  fast suites pass (a domain unit test that lists the segment fields was missed at first, caught by the pre-push gate and
  fixed; `pnpm gate:quick` then passed after merging `main`); product page budget 3/3; heavy: platform 184 pass, web 3 pass, domain 3482 of 3489 with one shared
  external Postgres. The 7 domain failures and 3 db suite failures came from sharing that database: each of those files
  passes on a fresh one (payment-providers 13, pincode-upload 3, saas-runtime-role 15, wishlist 10, b2-grants 6,
  role-timeouts 6, roles 8).
- Exercised by hand (production web build, admin dev server, a copy of the local dev database): guest save and header
  count, list page, merge at sign-in, product page at 375 px, keyboard save, cart "Move to wishlist", share link,
  admin settings, customer card, most-saved report.
- NOT verified by hand: the Customers "Saved" column, product page card, new segment conditions and segment discount in
  the admin UI; the block editor; reduced motion; alert emails (tests only, with a mock transport).
- Modern Web Guidance: `legacy-scan` clear on the wishlist, cart, catalog, product, segment and discount folders. Native
  buttons with `aria-pressed`, one live status region.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 7, 8, 9, 11, 26)
- [x] ADR 059
- [ ] `DEPLOYMENT.md` / not needed (no new env vars or services)
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- If the staff-roles branch (migration 0130) merges first, raise the `when` of `0129_wishlist` in the journal above it.
- Privacy policy wording on saved-product history needs the owner (or a lawyer).
- Email delivery in production is not verified, so alerts are unproven there.
- Alerts compare base market prices, not state prices.

## Definition of done
Gate and docs as above; no secrets or generated files in the diff.
