# Merchant mobile app: setup and upgrade reference

What exists today, how it fits together and how to change it. Decisions: [ADR-063](adr/063-mobile-admin-app-and-push.md)
(web app and web push), [ADR-064](adr/064-android-app-shell.md) (Android app). One-time owner setup:
[`apps/mobile/README.md`](../apps/mobile/README.md). Ideas for later: [`MOBILE-APP-PLAN.md`](MOBILE-APP-PLAN.md).

Last checked against `main` 211d0747 on 2026-12-13.

## 1. The two forms of the app

| | Web app (Add to Home Screen) | Android app (APK) |
|---|---|---|
| What it is | The store admin, installed from the browser | A Capacitor shell that opens `https://admin.bcom.si` |
| Platforms | Android; iPhone on iOS 16.4+ (not tried on one) | Android 8 (API 26) and later |
| Alerts | Web push (VAPID) | Firebase Cloud Messaging |
| Alert sound | The phone's default | Our own (`new_order.mp3`) |
| Google sign-in | As in the browser | The phone's account picker |
| Distribution | Nothing to hand out | APK installed by hand, not on any store |
| Needs a new build for screen changes | No | No: it shows the live admin |

iPhone as a native app is **parked** (owner, 2026-12-13). See section 9.

## 2. What merchants get

- A phone layout: bottom bar (Home, Orders, Products, More); Home with a date filter, revenue against the previous days,
  orders, open orders, abandoned checkouts and the latest orders; readable order detail and product lists.
- Push alerts for store events, turned on per device from Home or My account, Notifications. Alerts follow the in-app
  notification rules and mutes, and tapping one opens the order.
- Signing out, signing out other devices and a password reset remove the device from alerts.
- Only owner and admin roles receive store events, so only they are offered alerts.

## 3. Where the code is

| Area | Files |
|---|---|
| Web app shell | `apps/admin/public/` (manifest, icons, `sw.js`, `offline.html`) |
| Phone screens | `apps/admin/src/components/mobile/` (`mobile-home`, `mobile-tab-bar`, `phone-alerts-card`) |
| Web push in the browser | `apps/admin/src/lib/push.ts` |
| What differs inside the Android app | `apps/admin/src/lib/native.ts`, `lib/google.ts` |
| Sending alerts | `packages/domain/src/notifications/push.ts` (web), `fcm.ts` (Android) |
| Stored devices | Table `push_subscriptions` (migration 0140); an Android token is stored as `fcm:<token>` |
| API | `admin.notifications.pushConfig`, `pushSubscribe`, `pushRegisterApp`, `pushUnsubscribe`, `pushTest` |
| Android project | `apps/mobile/` (`capacitor.config.json`, `android/`) |
| Native code | `MainActivity.java` (sound channel, screen edges), `BsecNativePlugin.java` (Google sign-in) |
| App name, icon, colours | Super Admin, Mobile apps (`apps/superadmin/src/pages/MobileApps.tsx`); table `platform_app_settings` (0145); `packages/domain/src/platform/app-settings.ts` |
| Build | `.github/workflows/android.yml`, `apps/mobile/scripts/apply-settings.mjs` |

Versions: Capacitor 9.2.0 (push plugin 9.0.2), Java 21 in CI, minimum SDK 26, target SDK 37. Package name
`si.bcom.admin`; **never change it**, or phones treat the next build as a different app.

## 4. Accounts and secrets

Names and places only. Never put a value in the repository, Agent Hub or chat.

| What | Where it lives |
|---|---|
| `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, optional `PUSH_VAPID_SUBJECT` | Coolify, **web and worker**, same values |
| `FCM_SERVICE_ACCOUNT` (Firebase server key, base64) | Coolify, **web and worker** |
| `GOOGLE_SERVICES_JSON`, `ANDROID_DEBUG_KEYSTORE` | GitHub repository secrets (Actions) |
| Signing key file `bsec-app.keystore` | The owner's computer. **Back it up**: GitHub cannot give the secret back |
| Firebase project `bsec-store-admin` | Owner's first Google account |
| Google Cloud project "Bcom" (web and Android sign-in clients) | Owner's second Google account |

- Changing the VAPID keys silences every web app until each device turns alerts on again.
- Losing the signing key means every phone has to uninstall before the next build, and the Google Android client needs the
  new key's SHA-1 (printed by the build's "Show the signing fingerprint" step).
- The Google OAuth consent screen limited access to listed test users on 2026-12-13. Publish it (Google Auth Platform,
  Audience) before merchants use Google sign-in.

## 5. Change the name, icon or colours

1. Super Admin, Administration, **Mobile apps**, Android: name (about 12 characters show), square PNG of at least 512 px,
   icon style, icon and launch screen colours. **Save.**
2. **Open the build page**, **Run workflow** on `main`.
3. Install the new APK over the old one.

Installed apps do not change by themselves. The preview on the page crops the image as the phone does: only the middle of
a "finished square design" shows, so keep the logo well inside the square. If the settings cannot be read the build uses
the committed defaults and warns; an icon that cannot be downloaded fails the build.

## 6. Build and hand out a new version

1. Optional: set "Version of the next build" in Super Admin. The internal build number is the workflow run number, so a
   later file always installs over an earlier one.
2. GitHub, Actions, **android**, **Run workflow** (it also runs when `apps/mobile/**` changes).
3. Download the `store-admin-android` artifact, unzip, send `app-debug.apk` to the phone, open it.
4. Add a line under **Releases** in Super Admin, Mobile apps.

GitHub deletes artifacts after its retention period (90 days by default), so keep the APK you hand out. While the
repository is public, anyone signed in to GitHub can download the artifact.

## 7. Making upgrades

| Change | What to do |
|---|---|
| A screen, button or text | Change `apps/admin`, merge, deploy. No new APK |
| Name, icon, colours | Section 5 |
| Order sound | Replace `android/app/src/main/res/raw/new_order.mp3` **and** use a new channel id in `MainActivity.java` and `fcm.ts` (Android keeps a channel's first sound). New APK |
| A phone feature (camera, share, scanner) | Add the Capacitor plugin in `apps/mobile`, feature-detect it in `apps/admin/src/lib/native.ts` so older APKs and browsers keep working, new APK. Extend ADR-064 first: everything the native bridge exposes is reachable by the pages the app loads |
| A new alert type | Add it to the notification event catalogue; both kinds of push follow the in-app rows |
| Another app (for example for shoppers) | Add a key to `APP_KEYS` in `packages/contracts/src/platform.ts` and its own Capacitor project |

Deploy the server part **before** handing out an APK that needs it: the app talks to the live site.

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| "Send a test" arrives nowhere, worker log says `"sent": 0` | The keys are missing on **worker** (`PUSH_VAPID_*` or `FCM_SERVICE_ACCOUNT`) |
| No alerts option on Home | The keys are missing on web, or the signed-in role receives no store events |
| No custom sound | The phone is using the web app, not the APK; or the "New orders" category was changed in the phone's settings |
| Google button fails in the app | Android OAuth client (package `si.bcom.admin`, the signing key's SHA-1) in the same Google Cloud project as the web client; consent screen audience; a new client can take a few hours |
| New APK will not install over the old one | It was signed with a different key (see `ANDROID_DEBUG_KEYSTORE`) |
| Test order gives no alert | Orders typed into the admin raise none; place one on the storefront |

## 9. Limits and what is left

**Verified on the owner's Android phone (2026-12-13):** the web app's test and order alerts; the APK installing, password
sign-in and a storefront order alert.

**Not yet verified:** the APK built with the saved name and icon (built, and its log shows them; not yet reported as
installed); Google sign-in in the app; anything on an iPhone.

**Before merchants get the Android app:** a release signing key and a release (not debug) build, a privacy listing and,
for Google Play, probably a bundled build, since a debug APK is for testing only.

**iPhone (parked).** In India an iPhone app cannot be installed from a file. The routes are the web app (free), a free
Apple ID sideload (stops after 7 days, no push), or a paid Apple Developer account with Ad Hoc or TestFlight.

**Other ideas:** log why a push sent nothing; let a repeated test alert sound again; per-store icon and name; "Today's
sales" on Home; mark paid and fulfil from the list; camera for product photos; POS (its own plan).
