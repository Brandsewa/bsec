# Search and keyboard shortcuts in both dashboards

- **Date:** 2026-12-03
- **Agent:** claude
- **Branch:** `feat/admin-search` (merged in #353, ab8c8a5d)
- **Area:** ui, admin, superadmin, domain, contracts, web, platform, e2e
- **Type:** feature
- **Supersedes:** none

## Summary
Both dashboards have a command palette (`Ctrl/Cmd+K`, `/`, header button), `G`/`C` key sequences, a `?` help sheet and
record search. The store admin searches its own store; Super Admin searches stores and platform records only. Built
from `ADMIN-SEARCH-MERCHANT-PLAN.md` (M0 to M3) and `ADMIN-SEARCH-SUPERADMIN-PLAN.md` (S1 to S3), ADR-053.

## What changed
- Shared kit `packages/ui/src/command/`; the old `CommandPalette` component is deleted.
- New reads `admin.search.global` and `search.global` (platform), services `packages/domain/src/{admin,platform}/search.ts`.
- List pages follow `?q=`, create forms open on `?create=1`, Super Admin tabs follow `?tab=`.
- Store admin: "Add customer" button on Customers; wider list search for products (SKU, barcode), orders (invoice
  number, AWB), quotes (phone, company), discounts (exact generated code).
- Super Admin: the Domains filter now works; search boxes on Support, Signups, Promotions, Staff and platform
  invoices; server-side `search` on invoices, signups, support sessions and domains.
- No migrations, env vars or queues. Lockfile: `@bs/ui` depends on workspace `@bs/blocks`.

## Decisions and trade-offs
- One branch instead of a pull request per phase.
- Plain `ILIKE`, no new index. See ADR-053.
- `tenants.plan_id` holds a plan code or a plan id; platform search matches either.

## Verification
- Ran: `pnpm typecheck`, `lint`, `build`, `docs:check`, `test:affected` pass. Domain heavy: 174 files passed, 2 files
  lost their Windows worker (exit 3221226505); both pass alone (18 tests). Platform: first run had one role-list
  failure, fixed; the full platform suite then passed (191).
- By hand, local seeded data: both dashboards, palette, record search, shortcuts, help, create targets, Domains filter,
  store row actions, 375 px light and desktop dark. Platform admin or higher account only.
- e2e: the new merchant test passed locally with the store-switch step removed (the local owner has one store). The new
  Super Admin step was NOT run (the suite needs a fresh authenticator enrolment); it first runs on `main`.
- NOT verified: speed on a large data set (the plans' p95 under 300 ms) and query plans; the support and admin roles in
  a browser (covered by tests); a merchant support session in a browser; Safari and Firefox; screen readers.
- Modern Web Guidance: `dialog`, `platform-controls-dismiss-dialog`, `accessibility`, `ime-safe-enter-submit`.
  `legacy-scan`: admin, superadmin and ui sources clean; `content-admin` has 4 `ime-safe-enter-submit` findings in files
  this change does not touch (`blog/BlogEditor.tsx`, `media/media-tile.tsx`, `media/MediaScreen.tsx`), left as found.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (header, sections 8, 16, 25)
- [x] ADR 053 (Proposed)
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Measure search on a large data set before stores grow.
- Some create buttons are shown to roles the server refuses (Super Admin); not changed.
- The four IME findings above. Notion was not updated.

## Definition of done
Gate run as above; tests added (real database for both services); docs updated; no secrets or generated files in the
diff. Not committed, no pull request.
