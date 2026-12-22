# ADR-067: Delhivery courier app: per-store account, book-then-record, polled tracking

- **Status:** Accepted
- **Date:** 2026-12-22
- **Plan reference:** `docs/DELHIVERY-PLAN.md` (extends ADR-043, ADR-006, ADR-054)

## Context
Merchants want to book parcels with their own Delhivery account and have tracking update itself. The courier is outside our database: a reply can be lost after the parcel was created, Delhivery limits calls by our server's address (shared by all stores), and its webhooks are set up by hand per merchant. The owner allows test mode only (AGENTS.md rule 14).

## Decision
- A first-party app `delhivery` (ADR-043), seeded private with no allowed stores; Super Admin chooses who sees it.
- Each store's token is encrypted in `tenant_secrets`; there is no platform or environment fallback.
- The only host in the code is Delhivery's test host. There is no setting that changes it.
- Booking writes a `courier_bookings` row first, reserves a tracking number, calls Delhivery outside a transaction, then creates the fulfillment. An unclear reply stays `unknown` until looked up; it is never re-sent.
- Tracking is polled by the worker (`courier.sync_sweep`). Scans are stored once (`tracking_events.external_key`). Status changes go through the existing state machines, forward only; "delivered" also collects cash on delivery.
- Actions that would ignore a live parcel (cancel, revert, delete, address change) are refused while one exists.
- The label is drawn by the admin from our own records (Code 128 in SVG), so no PDF or barcode dependency.

## Consequences
- Easier: a second courier can reuse the booking table, guards and sync.
- Harder: every new order action must ask whether a parcel is live (`shipping/guards.ts`).
- Going live needs a new owner decision, a host change and a review of limits.
- Not built: webhooks, live rates at checkout, failed-delivery actions, reverse pickups, bulk booking, COD remittance matching.

## Alternatives considered
- Call Delhivery from a queued job: the merchant would not learn the result while on the order.
- Webhook-first tracking: needs a manual request per merchant and has no signature.
- Reuse the Shiprocket code path: it moves only the fulfillment and falls back to environment credentials.

## Update 2026-12-22: live mode (owner decision)

The owner accepted that live bookings cost real money and asked for live use. This replaces "the only host is the test host".

- Each store has a Test/Live switch (app setting `environment`), Test by default, with a confirmation to go live.
- Two hosts are fixed in code; no URL comes from settings. Test and live have separate tokens and client names.
- Pickup addresses and bookings record their environment. A parcel is always tracked, cancelled and picked up where it was booked, whatever the switch says later.
- There is no separate Super Admin live switch. While the app is private, Super Admin controls who can go live; **making it public lets every store go live**.
