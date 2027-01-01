# Bookings app: plan and acceptance criteria

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Owner request (task log 2026-12-25, item 11). A first-party app (ADR-043), free, off until the merchant switches it on.
Decisions: [ADR-073](../../adr/073-bookings-app.md).

## Scope
Scheduled online classes: one-off or repeating weekly, a date, a time, a length and a number of places. The shopper picks
a date on the product page and pays through the normal checkout. Repeating classes are bought per class or as a monthly
pass paid up front. The merchant pastes their own meeting link (Zoom or any other).

## How it works
- A **class** is attached to one product. Its variants give the price; one variant may be marked as the monthly pass.
  The product ships nothing and tracks no stock.
- A **session** is one dated sitting. Weekly classes create sessions 90 days ahead from a local date and wall-clock time
  in the store's time zone, so the hour stays the same across daylight saving changes.
- A **booking** takes places in one session. Places are taken inside the order transaction by one guarded update
  (`capacity - taken >= places`), released when an unpaid order is dropped, expires or is cancelled.
- A **monthly pass** takes a place in every session of that class for one month from the chosen first date, all or none.
- The joining link is sent and shown only to confirmed bookings.
- Shopper times are in the shopper's time zone (taken from their browser when booking); merchant times in the store's.

## Acceptance criteria
1. With the app off, nothing changes for any store: no product page picker, no admin menu entry, no checkout change.
2. Concurrent checkouts for the last place: exactly one succeeds (real-database test).
3. A dropped or expired unpaid order gives its places back; a paid one is confirmed once.
4. Weekly sessions keep their local start time across a daylight saving change (test).
5. Confirmation and reminder emails carry the date in the shopper's time zone, the joining link and an `.ics` invite.
6. "My bookings" lists bookings; cancel and reschedule work until the merchant's limit and are refused after it.
7. A cancellation of a paid booking asks the merchant to approve a refund, which goes through the existing refund flow.
8. Merchant: create and edit classes, see bookings, a calendar by day, attendees per session, cancel a session.
9. Store A can never see or change store B's classes or bookings.

## Not in this version
- **Automatic recurring card charges** for passes. It needs saved payment mandates with each gateway and the owner's yes.
  Today the shopper gets a renewal reminder and pays again.
- Zoom API (automatic meetings), one-to-one appointments, class packs, waiting lists, in-person venues, several teachers.
- Cash on delivery, admin-entered orders and B2B purchase orders for classes (refused with a clear message).
