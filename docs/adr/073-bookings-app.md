# ADR-073: Bookings app: classes on products, places taken inside the order transaction

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** `docs/BOOKINGS-PLAN.md` (extends ADR-043)

## Context
Merchants such as yoga teachers sell dated online classes with limited places. The store already has products, checkout,
tax, payments and refunds; a second ordering flow would duplicate all of them. A class must never be oversold.

## Decision
- A class is **attached to a product**. Its variants give the price (one may be the monthly pass), so pricing, tax,
  discounts, markets and refunds are unchanged. There is no new product kind: a product with a class ships nothing.
- The chosen dates travel on the **cart line's `properties`**; no cart or order schema change.
- `class_sessions.taken` changes only by **one guarded update** (`capacity - taken >= places`) inside the order's
  transaction. An unpaid order's places are held for the store's stock-hold time and released when it expires, is dropped
  or is cancelled. A payment arriving after that takes the places again, or, if the class is full, goes to the merchant as
  a refund to approve.
- Classes are **paid online**, by a signed-in customer.
- Confirmation, reminders, change notices and renewal reminders are sent by **one pg-boss job a minute**, which also
  repairs anything missed (confirm paid holds, free cancelled orders, generate sessions).
- A monthly pass is **paid up front** for one month. No recurring charge.

## Consequences
- Staff-typed and B2B orders cannot include a class (no place would be held); they are refused.
- A confirmation email arrives within a minute of payment, not instantly.
- A new way of cancelling or deleting orders must call `releaseOrderBookings` (the job covers cancellations; a deleted
  order must release in the same transaction).

## Alternatives considered
- Places as inventory stock (a variant per date): hundreds of variants per class, and no pass or calendar.
- A separate booking checkout: duplicates payments, tax, invoices and refunds.
- Automatic recurring card charges for passes: needs saved mandates with each gateway; a later, owner-approved step.
