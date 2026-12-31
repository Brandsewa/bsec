# 2026-12-31 · Claude · Marketplace, phase 1: publish, find, join

- **Date:** 2026-12-31
- **Agent:** claude
- **Branch:** `feat/marketplace-phase-1` (not merged yet)
- **Area:** db, domain, contracts, web, admin, superadmin, platform, worker
- **Type:** feature
- **Supersedes:** none

## Summary
A store can publish a B2B price list to a marketplace, other stores can find it and join, and Super Admin approves sellers. This is phase 1 of the marketplace plan the owner agreed on 31 December.
- **Plan:** `docs/MARKETPLACE-PLAN.md`, ADR-080, ADR-081

## What changed
- New private app **Marketplace**. A seller publishes a B2B price list as wholesale or private label; other stores search, open the seller's profile and join.
- Joining creates the B2B company and buyer in the seller's store on a full-advance term. Ordering then works as B2B does today.
- Super Admin approves sellers (**Marketplace sellers**). The Super Admin app catalogue page is renamed **Apps**.
- Migration `0178_marketplace` (expand-only), queue `marketplace.sync_sweep`.

## Decisions taken while building
- A listing shows what the price list shows. There is no separate tick-list: a joined buyer sees the whole list in the seller's store, so products are hidden on the price list.
- Dropship cannot be published until its ordering exists.
- An unregistered store may join wholesale only from a seller in its own state.
- Existing permissions are reused; no role data migration.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test:fast` pass.
- Real database: `marketplace.int.test.ts` (9), `isolation` (2824), platform `audit-coverage` and `rbac`, `packages/db`.
- Web guidance: Modern Web Guidance "forms". Existing `@bs/ui` kit reused; search form in `<search>`, native radios and checkbox, labelled fields. No `legacy-scan` (new screens only).
- **Not done:** no walk-through in a browser (keyboard, 375 px, dark mode), so the screens are unverified. No Quality Board task and no Notion rows yet.

## Known gaps (phase 2 and later)
- "Add to my store", receiving stock, "My purchases", reviews.
- Private label artwork and proof; dropship.
- Blocking a reseller cannot be undone from the screens.
- No notification to a seller when a reseller asks to join; they see it under Selling.
- Categories are seeded; Super Admin cannot edit them yet. One category is chosen per published list.
- The buyer account in the seller's store uses the signed-in person's email; the name is the business name.

## Release note
Internal only.
