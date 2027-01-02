# Merchant mobile app: plan

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

What is built and how to change it: [`MOBILE-APP.md`](../../MOBILE-APP.md). A native iPhone app is parked (owner, 2026-12-13).

Status: phase 1 live (#409, #410). Push verified on an Android phone 2026-12-13 (test and storefront order alert). Decision records: ADR-063, ADR-064 (Android test app, `apps/mobile/README.md`).

The admin, installed on a phone, covering the essentials. POS is parked by the owner (2026-12-12): it needs tablet and desktop layouts too, and gets its own plan.

## Phase 1 (built)
- Installable app: manifest, icons, service worker, offline page.
- Phone layer: bottom bar (Home, Orders, Products, More), Home with today's and open orders and the latest five, order items readable at 375 px, product list no longer overflowing.
- Push alerts for store events, turned on per device from Home or My account, Notifications.

## Before it works in production (owner)
Done 2026-12-13: the keys are on web and worker. They are needed on both; with them on web only, the worker log says `notification.push_test processed` with `"sent": 0`.

1. Generate one VAPID key pair: `pnpm --filter @bs/domain exec web-push generate-vapid-keys`.
2. Set `PUSH_VAPID_PUBLIC_KEY` and `PUSH_VAPID_PRIVATE_KEY` on **web and worker** in Coolify. Never change them later: every device would have to turn alerts on again.

## Acceptance checks on real phones (not yet done)
- Android (Chrome): install, turn on alerts, "Send a test", place an order with the app closed, tap the alert and land on that order.
- iPhone (iOS 16.4+): add to Home Screen from Safari, then the same checks.

## Later
- Per-store app icon and name (today one BCom icon).
- "Today's sales" amount on Home (needs a day-bounded stats query).
- Mark paid and fulfil shortcuts from the list; camera for product photos; wider phone pass over returns, refunds, customers and inventory.
- POS (separate plan).
