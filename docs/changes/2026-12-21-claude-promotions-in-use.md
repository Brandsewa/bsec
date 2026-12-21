# Promotions: tabs beside search, tidier drawer, "In use" tab

- **Date:** 2026-12-21
- **Agent:** claude
- **Branch:** `feat/promotions-in-use` (not merged yet)
- **Area:** domain, contracts, platform, superadmin
- **Type:** feature
- **Supersedes:** none

## Summary
Follow-up to the promotions lifecycle change (PR 461), from the owner's review: the Promotions / Archived tabs sit on the search row (right side); in the drawer the redemption limit sits beside "Lasts" and the plan checkboxes have more room; an existing promotion's drawer has **Settings** and **In use** tabs, the latter listing the stores that received it.

## Release note
Internal only. Super Admin change.

## What changed
- New read endpoint `promotions.listStores` (any staff; `listPromotionStores` in `packages/domain/src/platform/promotions.ts`): store, plan, source, since, end, status; active first. Lifetime grants show "Never".
- `apps/superadmin/src/pages/Promotions.tsx`: layout changes and the In use tab (store name links to the tenant page).
- No migration.

## Decisions and trade-offs
- "In use" lists active grants first, then ended or cancelled ones with a status chip, so history is visible too; the tab count is active stores only.

## Verification
- Ran: typecheck (superadmin, platform, contracts, domain), superadmin lint; real-DB `promotions.int.test.ts` 10 pass (1 new); platform `rbac` and `read-endpoints` 63 pass.
- Exercised by hand (local dev stack): tabs beside the search box, the new drawer layout, a created promotion opening with Settings and In use tabs (empty state). NOT driven: the In use list with real stores (covered by the domain test).
- Modern Web Guidance: not applicable (existing shared components only).

## Docs updated
- [x] ARCHITECTURE: not needed (no structure change); ADR: not needed; progress.md: no change.

## Follow-ups and open questions
- None.
