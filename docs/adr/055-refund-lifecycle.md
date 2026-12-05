# ADR-055: Refunds have a lifecycle and a log

- **Status:** Accepted (owner, 2026-12-05)
- **Date:** 2026-12-04
- **Plan reference:** PLAN §5.7

## Context
Refunds are written from four places (order screen, order cancellation, and the return flows in `admin/returns.ts` and
`orders/manual-lifecycle.ts`), all as `succeeded`. A gateway answer of "pending" is also stored as succeeded, gateway
refund webhooks are not applied, offline refunds from the order screen carry no method or reference, the gateway is
called inside the database transaction, and no screen lists refunds.

## Decision
- Statuses: `pending` (owed, not yet paid out), `processing` (accepted by the gateway), `succeeded`, `failed`, `cancelled`.
- Online refunds: commit a `processing` row, then call the gateway (the refund id is part of Stripe's idempotency key),
  then record the answer. A refusal (4xx) is `failed`; an unknown outcome stays `processing`. Staff settle it by hand
  after checking the gateway dashboard until phase 4 automates it.
- Offline refunds: created `pending`; "Mark as paid" requires method and date; the transaction ID is optional and can be added later.
- The refundable limit counts `pending`, `processing` and `succeeded`. Order payment status, ledger posting, GST credit
  note and customer email happen only on `succeeded`.
- Only roles with `orders.refund` may act. Every change writes `audit_logs`. No second approval in the first version.

## Phases
1. Refund log: list service, API and admin page. No behaviour change.
2. Lifecycle for the order screen, with the confirmation step and "Mark as paid".
3. Return flows and cancellation use the same service.
4. Gateway webhooks and "Check status" (test mode only).

## Consequences
- Existing rows stay `succeeded`.
- Ledger posting, reconciliation and refund reports use `coalesce(completed_at, created_at)` (migration 0123).
- Cash-on-delivery collections can now be refunded, and an order can take several partial refunds.
- Phases 3 and 4 are built. Cancelling a paid order creates a `pending` refund (owner decision 2026-12-04), so the
  books keep the money until it is paid out. A return refunded by hand is `pending` unless staff say it was already sent.
- Open: the GST credit note is still issued at return time. Accountant to confirm.

## Amendment 2026-12-05 (owner decisions)

- **Large refunds need a store admin.** When everything paid or promised on an order goes above the store's limit (default Rs 5,000 for rupee stores, off for others until set; `order_settings.refundApprovalAbovePaise`, changed only by an admin), a refund by non-admin staff waits as pending until an owner or admin approves it (`refunds.approved_at`). An admin's own refund counts as approved. With a limit set, an order in another currency than the store's always needs approval, because amounts cannot be compared. This replaces "no second approval in the first version".
- **A return never says "Refunded" before the money moves.** It shows "Refund in progress" (pending or processing) or "Refund not sent / not completed" (failed or cancelled).
- **Staff can search by the RF- code** (the last six characters of the refund id).
- **COD payout links: later.** Razorpay and Cashfree offer them; payment-provider work stays under AGENTS.md rule 14.
- **Credit note timing** at return time is left to the separate tax work.
