# B2B: fixes from the first live test round

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `fix/b2b-test-findings` (merged in #411, 1346a467)
- **Area:** domain, web, admin
- **Type:** fix
- **Supersedes:** none

## Summary
The owner had B2B tested on a development store after PR 408. This fixes what that run found, mostly around money: amounts asked for, prices, and paying for goods that cannot be supplied.

## Release note
Trade orders now ask buyers only for what is actually due, never take payment for out-of-stock items, and issue the GST invoice when the goods are dispatched. Buyers can download invoices and credit notes from the order.

## What changed
- Payment box follows the current amount and never offers a disputed amount; the balance is not "due" or "overdue" before its date.
- A retried Razorpay payment in the same window is picked up (trade orders only; retail checkout unchanged).
- A list's percentage applies below a quantity slab.
- Payment and confirmation are refused when a tracked item is out of stock.
- Trade orders are invoiced at dispatch; buyers download documents (`GET /api/storefront/b2b/documents/[id]`).
- No ordinary return offered for a trade order; totals show charges and included GST; smaller wording and layout fixes.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`: pass.
- Domain database tests: 191 files, 3813 tests pass (four files rerun after the documented Windows worker crash).
- NOT verified: the fixed screens have not been used in a browser; price list CSV import and export still untested.

## Follow-ups
- Trade buyers browsing the normal storefront: proposed in the plan, section 9, awaiting the owner.
