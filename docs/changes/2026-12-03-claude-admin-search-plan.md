# Plan for dashboard search and keyboard shortcuts

- **Date:** 2026-12-03
- **Agent:** claude
- **Branch:** `feat/admin-search` (merged in #353, ab8c8a5d)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
Owner asked for search and keyboard shortcuts in both dashboards, built separately: the Merchant Dashboard searches
its own store's records, Super Admin searches stores and platform records only. The owner then cancelled the planned
hand-over to Antigravity: Claude builds it after the owner confirms the plans. No code changed.

## What changed
- `docs/ADMIN-SEARCH-MERCHANT-PLAN.md` (phases M0 to M3).
- `docs/ADMIN-SEARCH-SUPERADMIN-PLAN.md` (phases S1 to S3).
- The builder prompts drafted earlier are not carried over.

## Decisions and trade-offs
Owner (2026-12-03): the two are separate; Super Admin does not search shopper orders; Claude builds. Other defaults
are in each plan's section 9 and are unconfirmed. Found on re-verification: several list searches match less than the
palette would (merchant plan section 2), and each support-session request writes an audit row.

## Verification
- Read against the code at `35f48348`: sidebar and settings navigation, create permissions, platform roles, list
  searches, main match columns, support-token validation, the Domains filter.
- NOT verified: not every route and column; search speed; whether `app_platform` may write the rate-limit counter;
  whether the migration runner can create an index concurrently; the Domains defect was not reproduced in a browser.
- Modern Web Guidance: not applicable (docs only); guides are retrieved before UI code.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`: not needed until built
- [ ] ADR: 053 is a deliverable of the last build phases (M3, S3)
- [ ] `DEPLOYMENT.md`: not needed
- [ ] `progress.md`: claimed "In flight" when the build starts

## Follow-ups and open questions
- Owner confirmation and the decisions in each plan's section 9. Notion was not updated.
