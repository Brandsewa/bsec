# B2B design updates: admin and account screens, drafts, conversation, archive and delete

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/b2b-design-updates` (merged in #425, `46d195b2`; deployed)
- **Area:** db, domain, contracts, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
The owner reviewed the B2B screens and asked for a list of changes (`docs/B2B-DESIGN-CHANGES.md`). The merchant and buyer screens are reorganised, and four things are new: buyer drafts, a conversation on each order, merchant cancel / archive / delete, and readable ids.

## Release note
B2B is easier to work with: date filter, PO column and bulk cancel, archive and delete on orders; a two-column order page with a conversation with your buyer; company pages with a statement tab and a pop-up to create orders; tidier price lists. Buyers get a B2B orders page with drafts and a full statement.

## What changed
- Admin: `/b2b/orders`, the order page, companies, the company page, price lists and the price list page.
- Store: `/account/trade` is three tabs with a create pop-up; `/account/trade/orders` and `/statement` redirect to the tabs; the account sidebar collapses (all customers).
- Migration `0148_b2b_design_updates`: `b2b_messages`; `archived_at`, `entry_no`, `code` columns; status `draft`.
- New admin procedures: `b2b.orders.cancel|archive|delete|message`, `b2b.companies.catalog`; `companies.createOrder` now takes picked lines, charges and an address.
- Removed: "Order from a list" (SKU text or CSV) for buyers and staff, and the "What they see" card.
- Price list items are paged by product.

Second review (same day): off-white cards and tables with paging on the buyer's B2B page; compact statement filters with the shared date range picker; order page in cards with download buttons; the create pop-up starts from the buyer's default saved address and offers saved or new addresses (optional business name); date is the first column; the account sidebar is left aligned.

## Decisions and trade-offs
ADR-062 point 11. A buyer cannot set charges; the pop-up says the seller adds them. Confirmed money does not block cancelling: it becomes due back. Ids of existing records are assigned the first time they are listed.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm build`, fast tests of domain, contracts, db, web, admin and ui; database tests: domain 3889 pass (two files crashed their Windows worker in the full run and passed when rerun alone), db 28, web 3, platform 187.
- Exercised by hand, locally: each changed screen in the admin and the store, a message, a staff-created order, a buyer draft, the collapsed sidebar, a 375 px width.
- NOT verified: emails arriving (no mail locally), delete and cancel clicked through in the browser (covered by database tests), keyboard-only and reduced-motion passes, a production-build CSP check, the e2e suite.
- Modern Web Guidance: `dialog`, `single-line-overflow`; `legacy-scan` 0 findings on the touched folders. The store pop-ups use `ModalDialog`; the admin uses the `@bs/ui` dialog (admin standard).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 29)
- [x] ADR 062
- [ ] `DEPLOYMENT.md` / not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- The buyer lost CSV / SKU-list ordering with the old page; say if the pop-up should offer it.
- Notion: Change Log, Release Notes (draft) and the B2B feature row updated; no Work Item row added.

## Definition of done
Not merged. Gate results above; no secrets or generated files in the diff.
