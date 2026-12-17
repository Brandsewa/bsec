# Merchant updates 16 Dec, second batch: B2B extra charges, orders list, channel, email change codes, multi-pick conditions

- **Date:** 2026-12-16
- **Agent:** claude
- **Branch:** `fix/email-change-both-codes` (merged in #443, 3221e0d0)
- **Area:** db, contracts, domain, web, admin
- **Type:** feature and fix
- **Supersedes:** none

## Summary
Follow-ups after PR 442: packaging and handling on B2B orders as their own lines, the Orders list and channel filter, B2B website orders marked online, email change confirmed with a code at both addresses, and several categories or collections in one condition.

## Release note
B2B orders now show packaging and other charges as separate lines under Shipping (order page, buyer page, emails, invoice). The Orders list has a new column order, an Order type column (B2B or Retail), name-only customers, no Invoice column and an Online / POS-Offline channel filter. B2B orders placed from the website count as online. Changing your admin email now needs a code from both the new and the old address. Category and collection conditions accept several picks.

## What changed
- Migration `0151_order_extra_charges`; `placeB2bOrder` passes packaging and the other charge; they stay inside `shipping_total` (tax unchanged), split on the admin Summary, `customers/orders.ts`, `OrderDetailLayout`, email templates and `invoice-pdf.ts` (taxable value and tax shared in proportion).
- `createAdminDraftOrder`: channel defaults to online for `source: b2b`.
- `admin.orders.list`: `channel` filter, `channel` and `isB2b` on items; orders list columns reordered.
- `account/email-change.ts`: two codes, both required; two-field dialog.
- `buildRulesCondition`: a rule value may be an array (any of, or none of with "is not"); editor uses `MultiSelect`.

## Decisions and trade-offs
- Extra charges are a breakdown of shipping, not a new money column, so ledger, invoice tax and refunds are untouched. Existing B2B orders keep a combined shipping figure.
- Lost access to the old mailbox blocks a self-service email change; the dialog points to Brand Sewa support.
- Order type is `source = b2b`. Order list search still finds invoice numbers.

## Verification
- Ran: `pnpm typecheck`; real-database tests for B2B, email change and catalog (59 pass); see the PR for the rest.
- NOT verified: no screen opened in a browser; the invoice PDF rows were not rendered or viewed; no test covers the invoice split.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 12, 29, migration 0151)
- [ ] ADR not needed; `DEPLOYMENT.md` not needed
- [x] `progress.md`

## Follow-ups and open questions
- Add a test and a visual check of the invoice with extra charges.
