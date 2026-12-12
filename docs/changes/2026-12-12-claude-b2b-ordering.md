# B2B ordering: price lists, purchase and sales orders, part payments, claims

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `feat/b2b-ordering` (not merged yet; the owner tests on a development store first)
- **Area:** db, domain, contracts, web, admin, worker (queue)
- **Type:** feature
- **Supersedes:** none

## Summary
Merchants can sell to businesses. They give each company a price list; its buyer sends a purchase order on the store; the merchant answers with a sales order (freight, charges, payment terms); the buyer pays in full, in part or on credit; and damaged or missing goods are settled through a claim with a credit note. Owner's flow, ADR-062, plan `docs/B2B-PRICE-LISTS-PLAN.md`.

## Release note
You can now take trade orders. Turn it on in Settings, B2B, add your companies and price lists, and your buyers order at their own prices from their account. You send them a sales order, take full or part payment, and settle claims for damaged goods.

## What changed
- Admin: B2B menu (orders, companies, price lists with CSV import and export) and Settings, B2B.
- Store: Trade orders in the account of invited buyers (`/account/trade`), API `POST /api/storefront/b2b`.
- Domain `packages/domain/src/b2b/`. Migration `0139_b2b` (eleven tenant tables, forced RLS). Queue `b2b.email`. Four team notification events.
- Existing code touched: admin order service takes internal options (higher freight cap, `source`, in-transaction hook); Razorpay settlement and webhook ownership also check the B2B ledger; fulfilment refuses an unpaid B2B order; shoppers cannot cancel or return a B2B order in the retail account.
- Order `payment_status` can now be `partially_paid`.
- Quotes and price-on-request are unchanged and separate.

## Decisions and trade-offs
See ADR-062. Built differently from the plan:
- Buyers order from Trade orders in their account; public product pages and the cart still show retail prices.
- Addresses sit on the company (no separate branches).
- Not built: margin-off-MRP pricing, tax-exclusive price lists, "view as company" and "why this price", sales order PDF, claim photos, carrying a refund to a later order, credit limits.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`, `pnpm build`: pass.
- Fast tests (all packages): pass. Database tests: db 28, domain 3785 (one file rerun after the documented Windows worker crash), platform 185, web 3: pass.
- New: `packages/domain/test/b2b.int.test.ts` (8 journeys and refusals); every `admin.b2b.*` procedure mapped in the isolation suite.
- Local app: trade pages load and the buyer and admin APIs refuse anonymous calls (401).
- **NOT verified:** no signed-in walk-through in a browser of any new screen, on desktop or phone; no Razorpay test payment; buyer emails not delivered locally (no mail service). The owner asked to test these on a live development store after deploy.
- Modern Web Guidance: searched form validation feedback; followed the repository's existing `:user-invalid` pattern (`required-field-feedback`, `validate-input-after-interaction`) and native radio groups. `legacy-scan` of the new web and admin folders: one finding (`js/copying-array-methods`), fixed.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 7, section 29)
- [x] ADR-062
- [x] `DEPLOYMENT.md`: not needed (no new env var or service)
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Walk every screen on the development store, then fix what it shows.
- CA to confirm the claim credit note treatment and GST on freight and packing.
- Owner: which plans include B2B (today the menu shows for every store; buying is off until a store switches it on).
