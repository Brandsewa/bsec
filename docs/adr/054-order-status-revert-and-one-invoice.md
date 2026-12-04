# ADR-054: Staff can step an order status back; one tax invoice per order

- **Status:** Accepted
- **Date:** 2026-12-04
- **Plan reference:** PLAN §11.1, §15

## Context
A merchant on a live store could not undo a status set by mistake, and clicking "Create GST invoice" repeatedly issued
three numbered invoices for one order, with no way to download any of them. The state machines allow forward moves only.
Under Indian GST a supply has one tax invoice, numbers are consecutive and never reused, and corrections are credit notes.

## Decision
- A separate service, `revertAdminOrderStatus`, steps an order back: to Unfulfilled or In progress (hand-made shipments
  are cancelled, units become unshipped), or from Delivered to Fulfilled for prepaid orders. The forward transition tables
  are unchanged. Every revert writes `order_events` and `audit_logs`.
- Refused: cancelled and returned orders, orders with any return or an RTO shipment, and delivered orders whose delivery
  recorded the money (cash on delivery collected, or not marked paid), because the ledger has already posted the sale.
- Stock stays committed; cancelling the order is still what returns it.
- `generateInvoice` locks the order and returns the existing tax invoice instead of issuing another. Credit notes are
  unchanged. Invoices download as PDFs rendered on demand.

## Consequences
- Duplicates issued before this change stay: an issued number is never deleted. The admin and the PDF label them.
  For that reason there is no unique index; the row lock is the guard.
- One invoice per order means no separate invoice per parcel of a split shipment.
- A shipping message already sent is not recalled.
- Undoing a collected COD delivery needs ledger reversal entries and is not covered.

## Alternatives considered
- Widening the state machine tables: would also let couriers, jobs and shopper paths move backwards.
- Deleting duplicate invoices: breaks the consecutive number series.
