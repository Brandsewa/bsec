# Fix BQA-1 to BQA-5 audit faults (BUILD-20)

- **Date:** 2027-01-01
- **Agent:** Antigravity
- **Branch:** `fix/bqa-audit-fixes` (merged in #516, ff7b4d73)
- **Type:** fix
- **Task:** `BUILD-20`
- **Area:** `apps/admin`, `apps/superadmin`, `packages/ui`, `packages/domain/test`

## Summary

Fixes the actionable major and minor faults found during the BQA-1 to BQA-5 audits:

1. **Settings > Markets base market save (HTTP 400):** `market-general-tab.tsx` now omits `pathPrefix` and `rounding` when `market.isBase` (and disables those fields with explanatory hints, matching `currency`), leaving the server rule in `packages/domain/src/markets/service.ts` untouched. Also checked the other market tabs: `market-pricing-tab.tsx` sent `priceAdjustBps` on submit even for the base market, so it now hides the rate/adjustment form and guards `handleSaveRate` when `market.isBase` (while `market-catalog-tab.tsx` and `market-taxes-tab.tsx` only send allowed fields). Added a real-database test in `packages/domain/test/markets.int.test.ts` verifying base-market updates succeed for `{ name, unitSystem, taxDisplay }` and still reject `currency`, `pathPrefix`, and `rounding`.
2. **Super Admin > Branding overflow at 375 px:** Added `flex-wrap` to the `PageHeader` action row in `apps/superadmin/src/pages/Branding.tsx` so `History`, `Reset to defaults`, `Discard`, and `Save branding` wrap cleanly instead of clipping `Save branding` (+86 px overflow eliminated).
3. **Merchant admin top bar at 768×1024:** Adjusted `SearchTrigger` (`packages/ui/src/command/trigger.tsx`) to `sm:w-44 lg:w-56 sm:max-w-full sm:min-w-0` with `shrink-0 whitespace-nowrap` on `<kbd>`, and changed `CentredInWindow` (`apps/admin/src/components/app-shell.tsx`) to `md:justify-start lg:justify-center`. Eliminates the 8 px overlap with `To do` (`overlapPx: -12` gap) and keeps `Ctrl K` on a single line.
4. **Customer account `register`, `forgot-password`, `reset-password` Next.js 16 dev error (`generateMetadata()`):** Reproduced in dev: `RootLayout.generateMetadata()` (`apps/web/src/app/layout.tsx`) calls `await headers()` and uncached `evaluateStorefrontAccess(...)` under `cacheComponents: true`. Because keeping per-store titles, favicons, share images, and `robots` directives requires request host lookup, removing the warning would change caching or SEO behaviour. **Left `apps/web/src/app/layout.tsx` untouched** pending owner decision (as instructed by `BUILD-20`).
5. **`/online-store/blog` card border:** Inspected live — `[data-slot="data-table"]` in `packages/content-admin/src/blog/BlogPostsScreen.tsx` already renders a 1 px solid `--border-soft` (`rgb(236, 236, 236)`) rounded card (`14px`, `#ffffff`), matching the other list pages (`admin-blog-1440.png`). No code change required.
6. **`/settings/checkout` nested bordered boxes:** Removed the 6 nested `rounded-lg border` wrappers inside `<SettingsCard>` in `apps/admin/src/routes/_store/settings/checkout.tsx`, matching the flat switch-row pattern used in `orders.tsx` and `wishlist.tsx` (`docs/MERCHANT-DESIGN-SYSTEM.md`).
7. **Base UI `nativeButton` console errors on `/settings/apps` and `/settings/markets`:** Replaced legacy `<Button asChild>` usages with Base UI's `nativeButton={false} render={...}` pattern in `apps/admin/src/routes/_store/settings/apps.tsx`, `apps/admin/src/routes/_store/settings/markets.tsx`, `apps/admin/src/routes/_store/settings/markets_.$id.tsx`, `apps/admin/src/components/markets/market-shipping-tab.tsx`, and `apps/admin/src/components/markets/market-pricing-tab.tsx`.

## Release note

- **Fixed saving the base market in Settings > Markets:** Updating the base market's name, tax display, or measurement system no longer fails with an error about changing currency or prices.
- **Improved mobile and tablet layouts:** Super Admin Branding action buttons now wrap cleanly on phones instead of getting cut off; the merchant admin Search bar and To do button no longer overlap on tablets, and `Ctrl K` stays on one line.
- **Cleaner Checkout settings:** Removed nested bordered boxes inside Settings cards for a flatter, easier-to-scan layout.
- **Fixed console warnings:** Replaced deprecated button-link wrappers in Apps and Markets settings.

## Verification

- **Live browser (Playwright, Chrome):**
  - Fault 1: Base market `India` → `India QA` → reload → revert `India` on `:5180/settings/markets/01a2a6cc-e352-7ec3-8820-781fe3be326e` (`HTTP 200` save & revert, `updateRulesBtns=0` on Pricing tab).
  - Fault 2: `:5174/branding` overflow `0` at 375 px, 768 px, and 1440 px (`sa-branding-375.png`).
  - Fault 3: `:5180/` top bar at 768×1024 (`overlapPx: -12`, `kbdHeight: 15`, single-line `Ctrl K`; `admin-topbar-768.png`).
  - Fault 4: Reproduced Next.js 16 `cacheComponents` `generateMetadata()` error on `/account/register`, `/account/forgot-password`, and `/account/reset-password/[token]`; left untouched per instructions.
  - Fault 5: `:5180/online-store/blog` verified `1px solid rgb(236, 236, 236)`, `14px` radius card (`admin-blog-1440.png`).
  - Fault 6: `:5180/settings/checkout` verified `0` nested bordered boxes inside cards (`admin-checkout-1440.png`).
  - Fault 7: `:5180/settings/apps` and `:5180/settings/markets` verified `0` Base UI `nativeButton` console errors.
- **Automated checks:** See PR / command outputs (`pnpm gate:quick`, `markets.int.test.ts`, and `modern-web-guidance legacy-scan`).
- **Scope:** No `SKIP_GATE`; no unrelated files modified.

## Open questions

- **Fault 4 (`generateMetadata()` in `apps/web/src/app/layout.tsx`):** Next.js 16 dev flags `headers()` / uncached `evaluateStorefrontAccess(...)` under `cacheComponents: true` on `/account/register`, `/account/forgot-password`, and `/account/reset-password/[token]`. Should we cache host-level store metadata under `"use cache"` (changing caching behaviour) or leave it as-is?
