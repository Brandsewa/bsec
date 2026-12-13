# Installable admin app with order push alerts

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `feat/mobile-app-push` (merged in #409, aa1eedd8; live 2026-12-12)
- **Area:** db, contracts, domain, web, worker, admin, infra
- **Type:** feature
- **Supersedes:** none

## Summary
The store admin can be installed on a phone, has a phone layout for the essentials and sends a push notification for new orders and other store alerts (ADR-063, `docs/MOBILE-APP-PLAN.md`).

## Release note
Add your store admin to your phone's home screen and turn on order alerts to be notified the moment an order arrives. Turn them on from Home or from My account, Notifications. Orders and products are also easier to read on a phone.

## What changed
- Phone only (owner review): Home has a date filter, revenue with change against the previous days, orders, open orders, abandoned checkouts and the latest orders (no setup checklist or two-step reminder); smaller type; new Orders, order detail and Products layouts; no selection boxes on phone lists. Desktop is unchanged.
- `admin.abandonedCheckouts.stats` takes an optional date range.
- `apps/admin`: `public/` (manifest, icons, `sw.js`, `offline.html`), `components/mobile/` (bottom bar, Home summary, alerts card), `lib/push.ts`; phone fixes on Orders, Products and order detail.
- `packages/domain/src/notifications/push.ts`; the dispatcher pushes newly notified users; sessions revocation removes devices.
- API `admin.notifications.pushConfig|pushSubscribe|pushUnsubscribe|pushTest`; queue `notification.push_test`.
- Migration `0140_push_subscriptions`. Env `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, `PUSH_VAPID_SUBJECT` (web and worker). Dependency `web-push` 3.6.4 (the standard VAPID and payload encryption library).
- `admin.nginx.conf` serves the manifest with its own type.

## Decisions and trade-offs
See ADR-063.

**Merge order:** B2B ordering (#408) took migration 0139 and ADR 062 first, so this migration is 0140 (journal `when` 1797432000000, later than 0139_b2b). Drizzle silently skips a migration whose `when` is not later than the last applied one.

## Verification
- Ran (after merging #408): `pnpm typecheck`, `lint`, `docs:check`, `build`, `turbo run test:fast` (all pass); `test:heavy` serially for db, platform, web (pass) and domain (190 files, 3788 tests pass; one worker crashed natively on Windows loading `ai-access.int.test.ts`, which passes alone, 25 of 25).
- By hand, local demo store at 375 px (and 1280 px where desktop could change): Home, Orders, order detail, Products, menu drawer, date picker. Real Chromium: sign in, service worker ready, manifest, turn alerts on and off, a delivered push shows the notification. The bundled worker (`dist/main.js`) starts.
- NOT verified: a real phone (Android or iPhone); delivery through a real push service (the browser subscription was faked, and the sender is faked in tests); tapping a notification; installing from the browser menu; light and dark on a device; keyboard-only walk of the new phone layouts.
- Modern Web Guidance: `form-factor-adaptation`, `responsive-table` (the card and folded-column pattern was kept instead of a restyled table). `install-web-app` is gated for volatile APIs and was not used; only feature-detected `beforeinstallprompt`. `legacy-scan` of the touched folders: no findings in admin and `packages/ui`; four `ime-safe-enter-submit` findings in `packages/content-admin` files this change does not touch.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR-063
- [x] `DEPLOYMENT.md`
- [x] `progress.md`

## Follow-ups and open questions
- Owner: set the VAPID keys in Coolify; run the phone checks in `docs/MOBILE-APP-PLAN.md`.
