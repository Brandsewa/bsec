# Refund detail page, gateway status and one flow for returns and cancellations (ADR-055, phases 3 and 4)

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `feat/refund-detail` (merged in #364, `8bb5a334`)
- **Area:** db, payments, domain, contracts, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Each refund now has its own page with the money trail, the order, who did what and when, and the next action.
Gateway refunds can be settled automatically by webhook or with "Check status". Returns and cancellations use the same
lifecycle, so money is only "succeeded" when it has really moved.

## What changed
- `/refunds/$refundId`: money trail, order amounts, timeline, mark paid, send to gateway, check status, retry, cancel,
  notes, resend customer email.
- Refund list: totals, method and date filters, CSV export, short code (`RF-XXXXXX`), waiting time.
- Transaction ID is optional everywhere and can be added or changed later (not for gateway refunds).
- Reason categories on refunds.
- Cancelling a paid order creates a **pending** refund (owner decision 2026-12-04).
- A return refund goes through the gateway for online payments paid back to the original method; otherwise it is
  pending unless staff tick "I have already sent the money".
- Refund webhooks (Razorpay, Stripe) update processing refunds.
- Migration `0124_refund_details` (`refunds.reason_category`, `refunds.bank_reference`).

## Decisions and trade-offs
- The refund email is sent only when the refund succeeds.
- A return's status still becomes "refunded" while its money refund may be pending; the GST credit note is still issued
  at return time (accountant to confirm).
- The short code is derived from the id; it is not a stored sequence and cannot be searched.

## Verification
- Ran: `pnpm typecheck`, `lint`, `docs:check` pass; admin 166, web 328, payments 59, contracts 54, domain fast 864 pass. Domain heavy on a real database: 3389 passed, 15 skipped, 2 failed tests and 2 files that did not start (a migration race on setup). The 2 tests expected the old behaviour and were updated; all 4 files then passed on rerun.
- NOT verified: the screens in a browser (need an admin sign-in); a real gateway (all calls are faked); the gateway
  return path has no dedicated test.
- Modern Web Guidance: reuses the shared kit (tables, dialogs, date range); `legacy-scan` of `apps/admin/src` reports
  nothing in the refund or return screens.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 055
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Merchants must subscribe refund events (Razorpay `refund.processed`, `refund.failed`; Stripe `refund.updated`) in
  their gateway dashboard for automatic status. Stripe's bank reference arrives only through "Check status".
- A gateway call that timed out without a refund id is settled by hand.
- Later: approval for large refunds, COD payout links, instant refunds. Notion not updated.

## Definition of done
Tests added; no secrets or generated files.
