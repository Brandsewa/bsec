# Android test app with its own order sound and Google sign-in

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/android-app` (merged in #414, 36455a40)
- **Area:** mobile (new), admin, domain, contracts, web API, CI, docs
- **Type:** feature
- **Supersedes:** none

## Summary
The owner wants an Android app to test, installed by hand, with a custom notification sound and the admin's Google sign-in.
`apps/mobile` is a Capacitor shell around the live admin; alerts reach it through Firebase Cloud Messaging.

## Release note
Internal only. A test app for the owner; not offered to merchants.

## What changed
- `apps/mobile`: Android project, order sound (supplied by the owner), icons, notification channel, Google account picker.
- Admin: `lib/native.ts`; inside the app the alerts card and the Google button use the phone's features.
- Server: `notifications/fcm.ts`; `admin.notifications.pushRegisterApp`; `pushConfig` gains `appPush`. No migration.
- Env `FCM_SERVICE_ACCOUNT` (web and worker). CI workflow `android.yml` builds a debug APK.
- Dependencies: `@capacitor/core`, `android`, `cli` 9.2.0 and `push-notifications` 9.0.2; in Android, `androidx.credentials`
  1.6.0 and `googleid` 1.2.1.
- Fix: the admin sign-in page never offered Google in production, because the storefront gate answered
  `/api/public/google-signin` on the root host with "Store Not Found" (`apps/web/src/middleware.ts`).
- Also corrects the now-stale push key notes from #409 and #410.

## Decisions and trade-offs
ADR-064. The app loads the live site, so admin code here must be deployed before the APK can use it.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` pass; admin tests 175 pass; `fcm.test.ts`, `push-alerts.int.test.ts` and
  `isolation.int.test.ts` against real Postgres 2328 pass; `pnpm build`, `pnpm docs:check` and the whole `test:fast` suite pass.
- NOT verified: the Android app has not run on any device or emulator (no Android SDK on this machine); Firebase sending and
  Google sign-in have not run against Google.
- Modern Web Guidance: the screens reuse the existing card and buttons; no new markup or CSS; `legacy-scan` of `apps/admin/src/lib` found one item (`js/promise-with-resolvers`), fixed.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 3, 9)
- [x] ADR 064
- [x] `DEPLOYMENT.md`
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Owner: the one-time setup in `apps/mobile/README.md`, then install and test.
- Not done: Notion rows; iPhone; Play Store release.

## Definition of done
Gate and tests above; no secrets or generated files in the diff. Not met yet: tried on a phone; Notion.
