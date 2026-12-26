# 25 December QA round 1 fixes (Batches 1–6)

- **Date:** 2026-12-25
- **Agent:** antigravity
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `fix/dec-25-round-1`
- **Area:** db, contracts, domain, ui, blocks, web, admin, superadmin
- **Type:** fix
- **Supersedes:** none

## Summary
Implemented every code item listed in `docs/QA-DEC25-FIX-PLAN.md` across Batches 1–6, including the two cross-cutting blockers: `X1` (real order inventory reservations no longer expire after the 30-minute payment hold, and `commitReservation` settles legacy expired holds safely with shortfall order events) and `X2` (`/feeds/google.xml`, `/llms.txt`, and `/sitemap.xml` now refuse whenever `evaluateStorefrontAccess` denies access, covering suspended and provisioning stores). Also fixed the two browser-reproduced issues (`1-F12` Chrome `::picker-icon` double arrow on checkout selects, `7-F3` real HTTP 404 for missing changelog entries via middleware rewrite to `/changelog/_missing/404`) and polished the wardrobe rail (`9-F4`).

## Release note
Fixed stock reservations for cash-on-delivery and staff orders so stock stays held until confirmed or cancelled, and ensured checkout contact details and missing store settings records are saved reliably. Improved phone, address, GSTIN/FSSAI, booking class, abandoned cart, store closure, supplier, lookbook, and changelog screens, including mobile layouts, clearer validation messages, direct CSV exports, real 404 pages for missing updates, and a polished wardrobe rail.

## What changed
- **Step 0 (`bbea0304`):** Merged `fix/qa-3-admin-redesign` into `fix/dec-25-round-1`, resolving `apps/web/src/app/account/register/page.tsx` to retain `PhoneField` with country code and QA-3 accessibility markup (and restoring `FieldLabel` in `b987207d`).
- **Batch 1 (`8ecb02ec`):**
  - `X1`: `packages/domain/src/catalog/inventory-reservations.ts` — `expireTenantOldReservations` only expires holds with `order_id IS NULL` or `orders.number LIKE 'PEND-%'`. `commitReservation` (with `opts.orderId`) settles `expired` rows from `on_hand` without going below zero or `reserved`, writes a `sold` movement when `take > 0`, and records an `inventory.shortfall` `order_events` row when short.
  - `2-F1`: Added `ensureStoreSettings(tx, tenantId)` in `packages/domain/src/admin/store-config.ts` seeded from `tenantDefaults` and used it in `checkout-settings.ts`, `compliance/index.ts`, `order-settings.ts`, `payment-methods.ts`, `return-settings.ts`, `support-access.ts`, `tax-settings.ts`, `wishlist.ts`, `blog/settings.ts`, `notification-settings.ts`, and `digital/assets.ts`.
  - `2-F2`: Added `saveCartContact` in `packages/domain/src/system/cart-recovery.ts`, `apps/web/src/app/api/storefront/checkout/contact/route.ts` (cookie-only cart, rate-limited, returns `{ ok: true }`), and `onBlur` save with `keepalive: true` in `apps/web/src/components/checkout/CheckoutForm.tsx`.
- **Batch 2 (`d8cd809e`):**
  - `1-F1`/`1-F2`/`1-F3`: `packages/domain/src/admin/customers.ts` stores `"home"` on create, normalizes legacy types (e.g. `"shipping"`) to `"other"`, throws `Conflict:` messages without echoing values, and validates new/changed phones via `phoneValueProblem` across customers, draft orders, store settings, B2B companies, and provisioning (`locations` has no phone column). `PhoneInput` in `packages/ui/src/components/address-fields.tsx` widens the dial code button (`w-28`), shows inline blur errors linked via `aria-describedby`, and reports `"Use digits only."`.
  - `1-F4`/`1-F5`: Added `GET /platform/countries` (`packages/contracts/src/platform.ts`, `apps/platform/src/app.ts`), forwarded `country` in `packages/domain/src/saas/owner-invites.ts`, prefixed duplicate slug errors with `Conflict:` in `provisioning.ts`, and added Country selector + disabled unavailable submit in `apps/superadmin/src/pages/stores/StoreCreate.tsx`.
  - `5-F1`/`5-F2`: `packages/contracts/src/bookings.ts`, `packages/domain/src/bookings/admin.ts`, and `apps/admin/src/routes/_store/apps/bookings.tsx` edit by `id`, refuse duplicate active classes with `Conflict:`, restore archived classes (`"Class restored"`), reject new/changed past `startsOn` in store timezone, keep Save enabled with inline validation, and focus the first invalid field.
  - `8-F1`/`8-F2`/`8-F3`/`8.9`: Moved GSTIN helpers to `packages/contracts/src/gst-validation.ts` (re-exported from `packages/domain/src/orders/gst-validation.ts`), added `isFssaiExpired`/`validateFssai` to `packages/contracts/src/compliance.ts`, validated GSTIN/FSSAI/file before `requestUpload` with local `sellsFood` state in `business-details.tsx`, and renamed Super Admin `/compliance` to `/business-documents` with redirect.
- **Batch 3 (`1328c5f3`, `e67bdc15`, `8c2d44c7`):**
  - `5-F3`/`5-F4` (checkout half): `CartItemRow.tsx` hides `+`/`−` for booked lines with guidance; `CartView.tsx` surfaces PATCH errors in `role="alert"`; `CheckoutForm.tsx` uses booking/digital/purchases copy from `digital/checkout-info.ts`.
  - `1-F8`/`1-F12`: Plain `"Country: <Name>"` text when `countries.length === 1`; unlayered `select.bs-field:not(.bs-select)` `appearance: none` and `select.bs-field::picker-icon { display: none; }` in `apps/web/src/app/globals.css` (Chrome 159 painted `::picker-icon` even with `appearance: none`).
  - `4-F1`/`4-F2`: Shared `collectProductFeed` + `getProductFeedSummary` rendered on Merchant Center card in `connections.tsx`; `apps/web/public/bsc.js` opens consent on load and `hashchange` for `#cookie-settings`.
  - `7-F3`/`7-F4`/`7-F5`: `apps/web/src/app/changelog/not-found.tsx`, `ChangelogNotFound` branch in `app/not-found.tsx` (when `CHANGELOG_HEADER=1`), and middleware rewrite to `/changelog/_missing/404` with status `404` via `status/evaluate?changelog_slug=`; `TryItLink` using admin URL; preserved/toggleable filters + hidden search inputs + `"Clear filters"` in `ChangelogShell.tsx`.
- **Batch 4 (`031c296b`):**
  - `2-F3`/`2-F4`: Raw typed inputs, inline validation, submit blocking, and subject counter in `recovery-steps.tsx` and `settings/checkout.tsx`; desktop sorting on `Abandoned` and `Total` in `abandoned-checkouts.tsx`.
  - `1-F6`/`1-F7`/`1-F10`/`1-F11`/`3-F1`: `flex-wrap` + `hidden xl:table-cell` on `customers.tsx`; read-only single-country text in `address-fields.tsx`; focus restore via `requestAnimationFrame` in `combobox.tsx`; stacked Customer search on `orders_.new.tsx`; `Reserved` before `Location` (`hidden lg:table-cell`) in `inventory/index.tsx`.
  - `6-F1`–`6-F4`: Ref double-click guards + already-closed/open handling, direct CSV downloads (Products/Reviews), capitalized full-stop error messages in `store-closure.ts`, and store switcher on `closed-store.tsx`.
  - `7-F2`/`7-F6`/`7-F7`: Migration `0177_changelog_draft_fixes.sql` (draft rows only: 3 `try_path` fixes, `"Customize"`, `promo-codes-apply-at-payment` area `settings`, bodies for all 13 drafts from `CHANGELOG.md`) + `apps/admin/test/changelog-routes.test.ts`; IST time picker and future-only `"Scheduled"` wording + scrollable tabs/table in `apps/superadmin/src/pages/Changelog.tsx`.
  - `9-F1`/`9-F2`/`9-F3`/`9-F5`/`5-F4` (uninstall)/`10-F2`/`10-F3`: Look 0-product warning, `AxisInput` blur-commit, `useUnsavedGuard(dirty)` in `lookbook_.$id.tsx`; updated uninstall copy in `settings/apps.tsx`; stacked mobile cards and copy/button-variant polish in `supplier-app.tsx`.
- **Batch 5 (`33177bc6`, `e67bdc15`):** `9-F4` wardrobe rail polish in `packages/blocks/src/blocks.css` and `apps/web/src/components/lookbook/WardrobeRailClient.tsx` (metallic bar with CSS end brackets, visible curved hanger hooks, column-bounded images preventing overlap, gentle perspective on front-only items, hang-tag price beside hanger, hidden phone scrollbar, phone arrows cleanly below rail, unclipped theme focus ring, opaque open card from frame 1).
- **Batch 6 (`b86d4a09`, `b987207d`):** `X2` shared `isStorefrontFeedAllowed` + `feedDeniedResponse` in `apps/web/src/server/storefront-feed-access.ts`, used by `/feeds/google.xml`, `/llms.txt`, and `/sitemap.xml` (keeps `Cache-Control: no-store` for closed stores).
- **Follow-up cleanups (`3fd861ef`, `ccceaab1`, `654fa441`, `c1520aa3`, `0e19d33c`):** Removed lint errors (non-null assertions, unused import, redundant `useEffect`, `Date.now()` in render, JSX in `try/catch`), updated `bsc-consent.test.ts` and `middleware-changelog.test.ts`, and added migration `0177` to `docs/ARCHITECTURE.md`.

## Decisions and trade-offs
- **Not bugs (no code changed):** `10-F1`, `1-F9`, `1-F5` port 5173 link (test setup). `7-F1` (What's new dark mode background) did not reproduce on `fix/dec-25-round-1` after merging `fix/qa-3-admin-redesign`: measured `rgb(34, 34, 34)` (`#222`), `opacity: 1`, `backdropFilter: none` at 1440, 768, and 375.
- **No duplicate checkout reminder copy for `2-F2`:** The checkout terms line already mentions `"and a reminder if I leave items in my cart"`.
- **No phone validation on `locations`:** Verified the `locations` table has no phone column.
- **`7-F3` HTTP 404 under Cache Components:** `generateMetadata()` calling `notFound()` still returned a streamed HTTP 200 PPR shell because of `loading.tsx`. Rewriting missing slugs in `middleware.ts` to an unmatched path (`/changelog/_missing/404`) with `status: 404` matches how storefront missing pages work (`/_bs-missing`), and `app/not-found.tsx` renders `ChangelogNotFound` when `CHANGELOG_HEADER=1` without adding client JS.
- **Migration:** Only `0177_changelog_draft_fixes.sql` was added; migrations `0170`–`0176` were not edited.

## Verification
- **Build / static checks:**
  - `pnpm typecheck`: pass (21/21 packages)
  - `pnpm lint`: pass (19/19 packages, 0 errors)
  - `pnpm docs:check`: pass (`docs:check ok`, `migrations lock ok`)
  - `pnpm --filter @bs/web build` (and full `pnpm build` for `db`, `worker`, `platform`, `superadmin`, `admin`): pass
- **Fast unit tests:**
  - `@bs/domain test:fast`: 108 files, 950 passed
  - `@bs/contracts test:fast`: 10 files, 65 passed
  - `@bs/ui test:fast`: 8 files, 84 passed
  - `@bs/blocks test:fast`: 38 files, 340 passed
  - `@bs/admin test:fast`: 38 files, 192 passed
  - `@bs/superadmin test:fast`: 1 file, 3 passed
  - `@bs/web test:fast`: 48/50 passed on initial run; after updating `bsc-consent.test.ts` (3/3) and `middleware-changelog.test.ts` (4/4), all 50 files / 353 tests pass (`closed-store-feeds.test.ts` 10/10, `seo-endpoints.test.ts` 6/6)
- **Real-DB integration & bundle tests (`TEST_PG_ADMIN_URL` local Postgres):**
  - `isolation.int.test.ts`: 2,746 passed
  - `store-closure.int.test.ts`: 14 passed
  - `inventory-reservations.int.test.ts`: 7 passed; X1 regression sweep (`stock|reserv|cod|checkout|order|b2b|quote`): 36 files, 239 passed
  - `checkout-settings.int.test.ts`: 9 passed; `compliance.int.test.ts`: 7 passed; `cart-recovery.int.test.ts`: 14 passed
  - `bookings.int.test.ts`: 15 passed; `provisioning.int.test.ts`: 7 passed; `customers-phase1.int.test.ts`: 27 passed
  - `digital.int.test.ts`: 15 passed; `changelog.int.test.ts`: 6 passed; `consent-settings.int.test.ts`: 6 passed
  - `apps/web/test/perf-budget-bundle.int.test.ts`: 3 passed
- **Browser verification (local `bsec_dec25` stack):**
  - `1-F12`: Verified `#checkout-phone-code` and `#checkout-state` at 375×812 show a single chevron (`appearance: none`, `pickerIconDisplay: none`).
  - `1-F8`: Verified plain text `Country: India` on checkout.
  - `4-F2`: Verified `/#cookie-settings` opens the consent dialog automatically.
  - `7-F3`: Verified `GET /changelog/does-not-exist-test-xyz` returns HTTP `404` with `"Update not found"` and `"All updates"` link, while `/changelog` returns `200`.
  - `9-F4`: Verified wardrobe rail closed & open card at 1440×900 and 375×812 (brackets, hooks, zero overlap, hang tags, phone arrows below rail, unclipped focus ring, solid open card); before/after screenshots saved locally for orchestrator review.
  - `7-F1`: Verified What's new drawer in dark mode at 1440, 768, and 375 has `rgb(34, 34, 34)`, `opacity: 1`.
  - `1-F6`: Verified `/customers` has no horizontal page overflow at 1280, 768, and 375.
  - `3-F1`: Verified `/inventory` at 768 shows `Reserved` at x=549..640 with `Location` hidden below `lg`.
  - `1-F11`: Verified `/orders/new` has no horizontal overflow at 375.
- **NOT verified interactively:**
  - Owner-only admin screens (`settings/close-store`, `settings/business-details`, `settings/connections`, `settings/checkout`, `apps/bookings`, `apps/lookbook`, `apps/supliful`, `apps/roastify`) and Super Admin `/changelog` + `/stores/new` were not clicked through because only `limited.staff@demo.localhost` was listed in the local login notes (no owner password; Super Admin TOTP requires initial setup). They are covered by typecheck, lint, build, and automated tests.
  - `1-F10` (combobox keyboard focus restore on 3 screens) was not clicked through on 3 separate dialogs for the same reason.
- **Modern Web Guidance (`AGENTS.md` section 3a):**
  - Searched and retrieved `carousel` guide for wardrobe rail patterns (native scroll, `overscroll-behavior-x: contain`, `touch-action: manipulation`, `:focus-visible`, reduced motion).
  - `legacy-scan` on `apps/web/src/components/lookbook` and `packages/blocks/src/blocks.css`: 0 findings (38 guides, 52 rules).
  - Deviation: kept free horizontal dragging on the wardrobe rail instead of `scroll-snap-type: x mandatory` and kept existing native `<dialog>` card structure.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (added migration `0177` row to section 7)
- [ ] ADR / not needed (all fixes align with existing ADRs 071–079)
- [ ] `DEPLOYMENT.md` / RUNBOOK / not needed
- [ ] `progress.md` (left untouched per fixer scope; orchestrator integrates into `integration/dec-25`)

## Follow-ups and open questions
- Owner decision: correcting historical wrong stock counts on live stores caused by `X1` before this fix.
- Owner review: copy written in migration `0177_changelog_draft_fixes.sql` for the 13 draft changelog entries.
- Tester retest (after orchestrator review): owner-only admin screens (`close-store`, `business-details`, `bookings`, `lookbook`, `supliful`/`roastify`, `connections`), Super Admin `/changelog` and `/stores/new`, and `1-F10` combobox focus across 3 screens.
- Note: `packages/db/migrations` lock check reported 1 new migration (`0177`); run with `--write` during integration/merge if desired.

## Definition of done
- [x] Gate passes (`typecheck`, `lint`, `docs:check`, `build`, fast tests, `isolation.int.test.ts`, `perf-budget-bundle.int.test.ts`).
- [x] Tests added/updated for changed behaviour.
- [x] No secrets, real keys, or generated files committed.
- [x] Local only: no push, PR, merge to `main`, or deploy.
