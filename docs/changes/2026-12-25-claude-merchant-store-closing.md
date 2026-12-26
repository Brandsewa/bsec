# A merchant can close their own store

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `feat/merchant-store-closing`
- **Area:** db, domain, contracts, web, admin, superadmin, platform
- **Type:** feature
- **Supersedes:** none

## Summary
The store owner can close their store from Settings, Close store, and reactivate it any day while the data exists. Shoppers see a "store closed" page. The data is kept at least 90 days and is never deleted automatically (ADR-075).

## Release note
You can now close your store yourself, under Settings, Close store. We check that nothing is owed, stop future plan payments, and keep your data for at least 90 days. Sign in any time in that period and choose Reactivate.

## What changed
- New tenant state `closed`: storefront 503 + `noindex`, no sitemap, feeds or `llms.txt`, no checkout, feeds or marketing; admin read-only showing the closed screen and billing.
- Domain: `packages/domain/src/saas/store-closure.ts` (get, close, reactivate) and `store-closure-notices.ts` (hourly e-mails in `apps/platform`: confirmation, 14 days and 3 days before, at day 90).
- API: `admin.storeClosure.get|close|reactivate`. Admin: `/settings/close-store`, closed screen.
- Super Admin: "Closed by owner" tab, state and notice on the store, "Ready for manual deletion" flag; `approveTenantPurge` accepts a closed store after 90 days and never purges one earlier. Staff suspend, restore and archive refuse a closed store.
- Migration `0172_tenant_closures`. `app_saas` gets SELECT, INSERT, UPDATE on it.
- Notification events `store_closed`, `store_closure_reminder`.

## Decisions and trade-offs
ADR-075. A charging subscription ends at the end of the paid period so a quick reactivation keeps what was paid. The step-up is the account password; there is no separate recent-login helper.

## Verification
- Ran: `pnpm lint` 19/19, `pnpm typecheck` 19/19, `pnpm build` 6/6, `pnpm docs:check` ok.
- Tests: domain store-closure, lifecycle and isolation 2623 and billing, deletion and notification 163 (first round), rerun of closure and lifecycle after the 503 change; db 56; admin 187; superadmin 3; platform 250; contracts 54; web 343 including the bundle budget.
- Browser, scratch database, web as a production build, desktop and 375 px: the billing block with the amount owed; closing with reason, store name and password; the shopper's 503 page (`noindex`, no `Retry-After`); `/sitemap.xml`, `/feeds/google.xml`, `/llms.txt` 404; the closed screen; reactivating.
- Found and fixed in the walk: the shop page kept saying "closed" for up to 60 seconds after reactivation (host cache in another process). Closed stores are no longer cached. Closing still reaches every process within 60 seconds, like suspension.
- Second walk, after a rebuild of this branch: the "Set a password first" notice at 375 px and its link to the reset page; after reactivating, the shop showed again within seconds; Super Admin "Closed by owner" tab, "Ready for manual deletion" flag and the store notice (desktop and 375 px).
- NOT verified: the paid-subscription cancel at a real gateway, choosing a password from the e-mailed link, the reminder e-mails being delivered, pressing "Delete for good" in the browser, keyboard-only and reduced-motion passes, e2e.
- Modern Web Guidance: `forms` (labels, `autocomplete="current-password"`, no errors while typing). Deviation: the reason list uses the shared `SimpleSelect` (6 choices).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (store states)
- [x] ADR 075
- [x] `DEPLOYMENT.md`: not needed (no env var, service or port)
- [x] `progress.md`, `CHANGELOG.md`

## Follow-ups and open questions
- Owners without a password are told to set one (the screen links to it). Is an e-mailed code wanted instead?
- There is no merchant export of orders or customers; the screen offers products and reviews and says to ask support.
- Seen while reading: a store suspended by us still serves `/llms.txt` and `/feeds/google.xml`, because those routes look at the storefront mode, not the block. Not changed here.

## Definition of done
See the verification section; not yet checked in a browser unless stated there.
