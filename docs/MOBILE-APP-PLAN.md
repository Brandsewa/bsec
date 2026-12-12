# Merchant mobile app: plan

Status: phase 1 live (#409), 2026-12-12; push waits for the keys below. Decision record: ADR-063.

The admin, installed on a phone, covering the essentials. POS is parked by the owner (2026-12-12): it needs tablet and desktop layouts too, and gets its own plan.

## Phase 1 (built)
- Installable app: manifest, icons, service worker, offline page.
- Phone layer: bottom bar (Home, Orders, Products, More), Home with today's and open orders and the latest five, order items readable at 375 px, product list no longer overflowing.
- Push alerts for store events, turned on per device from Home or My account, Notifications.

## Before it works in production (owner)
Not done as of 2026-12-12 (the first live test sent nothing for this reason). Until then the alerts card says phone alerts are not switched on.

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
