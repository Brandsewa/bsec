# 2026-12-31 · Claude · Marketplace, phase 2: wholesale from order to stock

- **Date:** 2026-12-31
- **Agent:** claude
- **Branch:** `feat/marketplace-phase-1` (same branch as phase 1, not merged yet)
- **Area:** db, domain, contracts, web, admin, superadmin, platform
- **Type:** feature
- **Supersedes:** none

## Summary
A joined reseller can copy the seller's products into their store, see their purchases, add a delivered order to stock at its real cost and review the seller. Ordering itself is unchanged B2B.

## What changed
- **Add to my store:** drafts with variants, pictures (worker job) and the seller's MRP as the starting price. A product is copied once.
- **My purchases:** the reseller's orders from every seller, with Receive stock and Review.
- **Receive stock:** once per order, only when delivered; adds to the default location and sets the cost price (GST included where charged).
- **Reviews:** one per delivered order; the seller can reply, not change or remove; Super Admin can hide one (Marketplace sellers, Reviews).
- Migration `0179_marketplace_wholesale` (expand-only).

## Decisions taken while building
- A reseller never reads the seller's orders. They are copied into `marketplace_purchases` by a transaction acting as the seller, when the reseller opens the list, receives or reviews.
- Purchased stock is normal stock: copied variants are tracked and cannot oversell.
- Freight and other charges are not spread into the unit cost.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test:fast` pass.
- Real database: `marketplace.int.test.ts` (10, including purchase order to stock to review), `isolation` (2849), platform `audit-coverage` and `rbac` (122), `packages/db` (56, one file at a time).
- Browser, throwaway local database: a delivered order appeared in My purchases; both products were added, 10 units received (5 each, shown in Products), a 4-star review posted and shown on the seller profile. My purchases at 375 px: the page does not scroll sideways; the table scrolls inside its box to reach the buttons.
- **Not checked:** dark mode, keyboard only, reduced motion, pictures being copied (no worker or media storage locally), seller reply and Super Admin review screens, ordering on the seller's own website.
- **Not done:** no Quality Board task and no Notion rows yet.

## Known gaps
- Claims stay as B2B does them; replacement is not built.
- A purchase is refreshed only when the reseller looks; nothing notifies them.
- A variant the seller adds later is created only when the reseller presses "Add to my store" again; titles, prices and pictures of copied products are not updated.
- A line the seller no longer publishes cannot be added, so that order cannot be received from this screen.
- Cost changes and new seller prices do not update the reseller's product or warn about margin.

## Release note
Internal only.
