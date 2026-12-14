# Large-refund approval, refund code search, "Refund in progress"

- **Date:** 2026-12-05
- **Agent:** Claude
- **Branch:** `feat/refund-approval` (merged in #373, `45683b7`)
- **Area:** refunds, returns, order settings
- **Type:** feature

## Summary

Owner decisions on ADR-055 (accepted; see its amendment): refunds above the store's limit (Rs 5,000 by default) need a store admin's approval, staff can search by the RF- code, and a return no longer says "Refunded" before the money has moved.

## What changed

- Migration `0127_refund_approval`: nullable `refunds.approved_at`.
- `admin.refunds.approve`; send and mark-as-paid refuse unapproved large refunds for non-admins; large online refunds by staff are held before the gateway.
- Order settings gain the approval limit; only an admin can change it.
- Return screens (admin and shopper) show "Refund in progress" or "Refund not sent / not completed".

## Notes

- Returns are matched to their refund by order and the reason "Return <number>".
- Another session is working on tax and may add a migration numbered 0127; whichever merges second renumbers.
- No tax or credit note logic changed. COD payout links are left for later.

## Web platform

Existing shared kit only (Dialog, labelled Input, Button); no new HTML or CSS patterns.

## Verification

- `pnpm typecheck`, `pnpm lint`: pass.
- Real Postgres: `admin-refund-gateway`, `returns` and `isolation` integration files, 2042 tests passed. Gateways are faked.
- Not done: screens were not checked in a browser; the full heavy suite runs in CI.
