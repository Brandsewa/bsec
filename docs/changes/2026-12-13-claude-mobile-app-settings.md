# Super Admin: settings for the mobile apps (name, icon, colours, release log)

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/app-settings` (merged in #417, 211d0747)
- **Area:** db, domain, contracts, platform API, web API, superadmin, mobile, CI
- **Type:** feature
- **Supersedes:** none

## Summary
The owner wants to change the Android app's icon and name from Super Admin and keep track of versions. A new page,
Administration, Mobile apps, stores these; the Android build reads them.

## Release note
Internal only. Super Admin page for the platform's own apps.

## What changed
- Page `apps/superadmin/src/pages/MobileApps.tsx` (`/mobile-apps`): name, version, icon (media library), icon style, icon
  and launch screen colours, preview, release log. iOS tab keeps values for a future app.
- Migration `0145_platform_app_settings` (platform table; `app_rw` read only). Platform API `mobileApps.list` / `save`
  (save: platform_admin, audited). Public `GET /api/app-config/android` (no notes, no staff data), past the storefront gate.
- `apps/mobile/scripts/apply-settings.mjs` applies them in `android.yml`; the build number is the workflow run number, so a
  new file installs over the old one.
- Docs tidy-up: the merged Android app's in-flight line.

## Decisions and trade-offs
- A name, icon or colour is part of the app file: installed apps change only when a new build is installed. The page says so.
- The build is started by hand from the page's link. A "Build" button would need a GitHub token on the server.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`; `app-settings.int.test.ts` 4, `audit-coverage.int.test.ts` 89 (real Postgres),
  `middleware-status.test.ts` 12, the whole `test:fast` suite, `pnpm docs:check`.
- Exercised by hand, local Super Admin: edit name, add a release, save, open the image picker, 375 px (no sideways scroll).
  The build script against a local test server wrote the name (escaped), colours, icons and version.
- NOT verified: an Android build with saved settings; choosing and saving a real icon (the local media server was not running).
- Modern Web Guidance: native radio group in a fieldset, labelled inputs, existing `@bs/ui` kit; `legacy-scan` of
  `apps/superadmin/src/pages/MobileApps.tsx`: no findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 064 (added a decision)
- [ ] `DEPLOYMENT.md` not needed (no new variables)
- [x] `progress.md`

## Follow-ups and open questions
- Not done: minimum supported version, a build button, Play Store listing fields, Notion rows.

## Definition of done
Gate and tests above; no secrets or generated files. Not met yet: a build with saved settings tried on a phone; Notion.
