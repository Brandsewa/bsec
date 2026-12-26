# Supliful and Roastify supplier apps

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `feat/supplier-apps`
- **Area:** db, domain, contracts, web (API), worker, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Two private apps let a store connect its own Supliful or Roastify account, import products as drafts at its own price, and have paid orders sent to the supplier, with tracking coming back as a normal shipment. Both sit on one supplier base (ADR-078, `docs/SUPPLIER-APPS-PLAN.md`).

## Release note
You can now connect Supliful or Roastify under Apps: import their products, set your own price, and paid orders are sent to them to pack and ship, with tracking added to your order automatically. Cash on delivery and unpaid orders wait for your approval. The apps are switched on store by store.

## What changed
- `packages/domain/src/suppliers/`: two adapters over the documented APIs, catalog import and sync, order routing, sending, tracking and cancellation.
- Migration `0175_supplier_apps`: `supplier_products`, `supplier_orders`, `supplier_shipments` (tenant tables, forced RLS) and the two apps, private with no allowed stores.
- Queues `supplier.sweep` (every minute) and `supplier.import_images`.
- `admin.suppliers.*` procedures; admin pages `/apps/supliful` and `/apps/roastify`.
- No new dependency and no new environment variable (keys use `TENANT_SECRETS_KEY`).

## Decisions and trade-offs
See ADR-078. Supliful starts in test mode; test orders never create a shipment or email a customer. Availability is expressed through the variant's track-stock switch, not the stock ledger. Webhooks are not used.

## Verification
- Ran: `turbo typecheck lint` 38/38, `pnpm build` 6/6, `pnpm docs:check` ok. Fast tests: domain 943, contracts 54, db 28, admin 187, web 337, all pass. Real database: isolation, queue consumers, state pricing, Delhivery and supplier suites 2670 pass; `@bs/db` integration 28 pass (serially).
- Added after the first round: real-database tests for several sweeps at once, a worker dying mid-send, a manual retry after no answer, two jobs reading tracking at once, and the test-mode default. `suppliers.int.test.ts` 16 pass.
- Browser walk (headless Chromium, local throwaway database, real worker, a stand-in for both suppliers, desktop and 375 px): connect, test connection, import a draft at a typed price, paid order sent by itself, waiting order approved, refused order retried, switch to live with its confirmation, tracking arriving as one shipment with the number on the order page. 46 of 47 checks passed; the one miss was the script reading the "Test mode" badge before the page refreshed, and the screenshot shows it. Screenshots outside the repo.
- Found and fixed: both pages scrolled sideways by about 185 px on a phone; the tables now scroll inside their own box.
- NOT verified: nothing was tried against a real Supliful or Roastify account (no key was used). The list of checks for a merchant's test key is in `docs/SUPPLIER-APPS-PLAN.md` section 6.
- Modern Web Guidance: `responsive-table`, `forms`. Deviation: the two tables scroll sideways in a labelled, focusable region (the admin's shared table style) instead of stacking into cards.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (data model, jobs, apps, migrations)
- [x] ADR 078
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md`

## Follow-ups and open questions
- Owner: should Supliful really start in test mode (safest, chosen here), or live once a key is saved?
- Owner: a merchant with a Supliful or Roastify test key is needed for the live checks.
- Later: webhooks, a supplier panel on the order page, notification when a supplier order fails.

## Definition of done
Gate results above; tests added; docs updated; no secrets or generated files.
