# ADR-064: An Android shell around the live admin, with Firebase alerts

- **Status:** Proposed
- **Date:** 2026-12-13
- **Plan reference:** `docs/MOBILE-APP-PLAN.md`; extends ADR-063

## Context
The installed web app (ADR-063) cannot set a notification sound and has no access to most phone features. The owner asked
for an Android app to test, installed by hand, with a custom order sound and Google sign-in.

## Decision
1. **Capacitor shell (`apps/mobile`) that loads the live admin** (`server.url`). No second UI, no API versioning, and the
   session works exactly as in the browser.
2. **Alerts through Firebase Cloud Messaging** (HTTP v1, signed with `node:crypto`; no Firebase SDK on the server). The
   token is stored in `push_subscriptions` as `fcm:<token>` (no migration), so recipients, mutes, sign-out and password
   reset behave as for browsers. Env `FCM_SERVICE_ACCOUNT` on web and worker; empty switches it off.
3. **The order sound is an Android notification channel** (`orders`) created by the shell. The sound is a file the owner supplied.
4. **Google sign-in uses Android's Credential Manager**, because Google refuses its web flow inside a WebView. The ID token
   goes to the existing One Tap endpoint: same web client ID, existing accounts only, same session guards.
5. **Test builds only.** GitHub Actions builds a debug APK; the Firebase file and signing key are repository secrets.
6. **Name, icon, colours and version are platform settings** (Super Admin, Mobile apps; table `platform_app_settings`).
   The build reads them from `GET /api/app-config/android`; they reach a phone with the next install, not before.

## Consequences
- The app needs internet; only an offline page is bundled.
- The installed app runs whatever the site serves, so anything the native bridge exposes is reachable by the admin's own
  pages. It exposes alerts and the Google account picker, nothing else, and only `admin.bcom.si` is loaded inside the app.
- A Play Store release needs more: a release signing key, a privacy listing, and probably a bundled build, because stores
  frown on apps that only load a website. iPhone is not covered.
- Two more outside dependencies for merchants' alerts: Firebase (free of charge) and the APK builds.

## Alternatives considered
- **Trusted Web Activity:** less work, but no control of the sound or other phone features.
- **Bundling the admin in the APK:** works without the site for first paint, but the app drifts from the API.
- **React Native:** a second UI to build and keep in step.
