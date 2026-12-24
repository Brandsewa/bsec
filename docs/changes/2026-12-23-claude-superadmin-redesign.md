# Super Admin redesign: correct figures, new menu, one list design

- **Date:** 2026-12-23
- **Agent:** claude
- **Branch:** `feat/superadmin-redesign`  (merged in #484, 7d4aa40a)
- **Area:** superadmin, platform, domain, contracts, db, ui, content-admin
- **Type:** feature
- **Supersedes:** none

## Summary
All six phases of `docs/SUPERADMIN-IMPROVEMENT-PLAN.md`. Wrong figures and labels are fixed, billing has one home, every list uses the shared table with server-side search, filters and pages, and the store page shows plan, owner and renewal without a click.

## Release note
Internal only. Super Admin is used by platform staff. Merchants see three small side effects of the shared kit: the row menu of a wide table stays in view, sortable column headings match the others, and scheduled maintenance uses the shared date picker.

## What changed
- **Menu:** Stores; Accounts & billing; Apps & themes; BCOM website; Integrations; System; Settings. Old addresses (`/tenants`, `/plans`, `/quotas`, `/ledger`, `/refunds`, `/promotions`, `/billing-test`, `/billing-reset`, `/integrations/billing`) redirect and keep their parameters (`moved()` in `router.tsx`).
- **Accounts & billing** (`pages/billing/`): summary, subscriptions with plan requests, invoices, refunds, plans & limits, promotions, billing settings (general, gateways, tax details, owner-only test and reset tools).
- **Lists:** `components/list-view.tsx` over the shared table; short lists use `StaticTable`. Export on the paged lists.
- **Stores:** `pages/stores/`. The store page has overview, billing, domains, people, limits & features, activity and notes. Staff can set one store's limits and features and recheck a domain. Create store checks the address while typing.
- **Marketplace:** one row per app; settings and stores in a drawer. **Integrations:** a list with real status.
- **Overview:** needs-attention list, figures and 30-day charts.
- **API:** paged lists, `overview.insights`, `billing.summary`, store controls, `tenants.checkAddress`, `staff.list` returns `lastSignInAt`. Logic in `packages/domain/src/platform/{lists,overview-insights,store-billing,store-controls,plan-notices}.ts`.
- **Migration** `0167_superadmin_insights`: `platform_daily_metrics`, `tenant_notes.pinned_at`, one corrected app description. Expand-only.
- **Safety:** the Ruttl feedback widget is gone from Super Admin and pinned with an integrity hash in the store admin. The danger tools moved to `/system/danger`.

## Decisions and trade-offs
- Plan section 9 recommendations were taken as agreed, except requiring two-factor: the owner sets up their own authenticator first.
- "Last sign-in" is the newest session that still exists; sessions are removed on sign-out, so it can be empty.
- Revenue history starts the day this goes live. Full churn history is not built; the summary shows stores that paid before and do not now.
- Per-store limits were already enforced before this change; what was missing was a way for staff to see and set them (the plan said otherwise and is corrected).

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check` pass. `@bs/domain` heavy suite: 200 files, 4215 tests pass. `@bs/platform` full suite: 12 files, 249 tests pass. `@bs/superadmin` 3 and `@bs/ui` 62 tests pass.
- Exercised by hand: every Super Admin page and old address opened in a browser at desktop width, 35 pages at 375 px (no sideways scroll), light and dark on some pages, the Marketplace drawer by keyboard (Enter opens, focus moves in, Escape closes, focus returns to the row).
- **This walkthrough used a stand-in API with made-up data shaped by the contract, not a signed-in local stack.** Saving from the screens to a real database was therefore not driven by hand; the server side is covered by the real-database suites.
- First CI run failed: the figures test counted other files' stores in the shared shard database, and the new table was missing from the `app_saas` write list in `b2-grants.int.test.ts`. The test now uses its own database (`startTestDb({ ownDatabase: true })`). Re-run against one shared database as CI does: domain shard 1/2 851, db 28, platform 242, web 3 tests pass.
- NOT verified: the updated `e2e/superadmin.spec.ts` (runs only on `main`, so the first `main` run proves it), a screen reader pass, reduced motion, the website editors, and most dialogs beyond opening the page they sit on.
- Modern Web Guidance: `responsive-table`, `tabs`, `dialog`, `menu`, `accessibility`, `forms`, `sortable-table` retrieved. `legacy-scan`: `packages/ui` clear; `apps/superadmin` 1 finding fixed; `packages/content-admin` 4 findings, 2 text fields fixed (IME check), 2 dropped (`media-tile.tsx`, `MediaScreen.tsx`: tiles, not text fields).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migrations, platform contract, Super Admin pages)
- [x] ADR: not needed, no architectural decision changed
- [x] `DEPLOYMENT.md` (where billing keys are saved)
- [x] `progress.md` (in flight), `docs/admin-ui-standards.md` (reference list)

## Follow-ups and open questions
- Owner: set up your authenticator, then require two-factor on the Staff page.
- Owner: check the live-payment lock, PayPal "keys missing", and the SAC code in Billing settings.
- Notion is not updated yet.
- All pages share one browser-tab title, and the charts have no text alternative.
