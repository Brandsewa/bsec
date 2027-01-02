# 2026-12-31 · Claude · Marketplace, phase 4: dropship from held stock

- **Date:** 2026-12-31
- **Agent:** claude
- **Branch:** `feat/marketplace-phase-1` (same branch as phases 1 to 3, not merged yet)
- **Area:** db, domain, contracts, web, admin, worker
- **Type:** feature
- **Supersedes:** none

## Summary
A seller can publish a dropship price list. A reseller buys stock first, the seller holds it, and each paid order on the reseller's store is sent to the seller as a parcel request, paid from a courier balance. Tracking returns to the reseller's order.

## What changed
- Publish asks a dropship list for courier rates (same state, other states) and a courier deposit; storage days and warning are set per product.
- New tab **Dropship** for both sides: courier payments, held stock, parcels.
- Checkout offers no cash on delivery, and refuses it, when the cart has goods a seller ships.
- Joining for dropship needs an active online payment method and a verified GSTIN.
- Migration `0181_marketplace_dropship`, queue `marketplace.dropship_sweep`.

## Decisions taken while building
- Holding stock completes the seller's B2B order (stock leaves, invoice issued); a parcel is not a sale.
- Courier money is paid outside the platform and confirmed by the seller. The charge is the seller's rate card: first 500 g, then each 500 g.
- Any courier, entered by hand. Delhivery booking is not used for these parcels.
- A returned parcel puts the units back in held stock and charges the courier a second time. The reseller refunds the shopper with their own tools.
- A mixed cart is sent in parts: only the seller's lines become a parcel.

## Verification
- `pnpm typecheck`, `lint` (warnings only), `build`, `docs:check`, `test:fast` pass.
- Domain database suite: 207 of 211 files passed in one run; the other 4 failed to start there and passed on their own (20 tests). Platform audit and role tests 122, db tests 56.
- Modern Web Guidance legacy scan on the new screens: no findings.
- Browser, local throwaway database: hold stock, receive it, report and confirm a courier payment, enter tracking, 375 px width, checkout without cash on delivery.
- Not checked in a browser: publishing and joining a dropship list, delivered and returned buttons, storage period form, refund form, a real online payment, dark mode, keyboard only.

## Known gaps
- Cancelling a parcel after it is sent, replacements and claims between the stores are not built.
- Held stock cannot be shipped back to the reseller from the screens, and storage end is only a warning.
- No notifications; each side looks.
- Batch and expiry dates of goods are not tracked, only the storage period.
- A seller's B2B storefront trade prices apply to dropship buyers like any other.
- Courier money cannot be paid through the seller's gateway.

## Release note
Internal only.
