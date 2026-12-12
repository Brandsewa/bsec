# ADR-063: The merchant mobile app is the admin as an installable web app, with web push

- **Status:** Proposed
- **Date:** 2026-12-12
- **Plan reference:** `docs/MOBILE-APP-PLAN.md`

## Context
Merchants want their essentials on a phone, and to be alerted of new orders as Shopify's app does. Native apps mean two more codebases, store review and release cycles.

## Decision
1. **No new app.** `apps/admin` becomes installable (manifest, icons, service worker) and gets a phone layer: a bottom bar, a Home summary and card layouts. Same sign-in, permissions and API.
2. **Web push (VAPID), one library (`web-push`).** Without `PUSH_VAPID_PUBLIC_KEY` and `PUSH_VAPID_PRIVATE_KEY` the feature is invisible.
3. **A device belongs to a person, not a store** (`push_subscriptions`, global table like `user_notification_mutes`, no tenant data). Recipients are the store's active members, resolved by the dispatcher at send time, so removing someone stops their alerts.
4. **Push follows the in-app inbox** (ADR-039): a device is pushed only when a new inbox row is inserted for its owner. One set of rules and mutes applies, and a retried job cannot push twice. A store that switches the in-app channel off for an event also switches off its push.
5. **Endpoints are allow-listed** to the browser vendors' push services, because the browser supplies the URL our worker calls.
6. **Signing out, signing out other devices and resetting the password remove subscriptions.** A device that is still signed in re-registers when the app next opens.
7. **The service worker caches no store data**, only an offline page.

## Consequences
- On iPhone and iPad push needs iOS 16.4+ and the app added to the Home Screen.
- A device whose session merely expired keeps receiving alerts (order number, amount, customer name) until it is signed out, signs out other devices, or its owner leaves the store.
- Only roles that receive store events today (owner, admin) are offered alerts.
- Tap to Pay, background sync and offline use are not possible or not built; a native app would be needed for Tap to Pay. POS is a separate, later plan.

## Alternatives considered
- **Native or Expo app:** more capability, far more to build and release. Revisit if Tap to Pay is wanted.
- **A separate `push` channel in the notification rules:** finer control, but migrations on two rule tables and new Super Admin UI for no current need.
