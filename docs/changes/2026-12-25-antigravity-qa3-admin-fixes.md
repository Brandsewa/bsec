# Fix QA-3 merchant admin redesign findings (batches 1 & 2)

- **Date:** 2026-12-25
- **Agent:** antigravity
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `fix/qa-3-admin-redesign`
- **Area:** admin, ui, content-admin, web, domain, docs
- **Type:** fix
- **Supersedes:** none

## Summary
Fixes the S1 blocker and the bulk of S2, S3, and S4 findings reported in Notion Quality Board task **QA-3** (`Audit: merchant admin redesign, all of it (PRs 491, 493, 494)`), on a separate branch and worktree for independent re-audit.

## Release note
Fixed a batch of layout, contrast, accessibility, and status-handling issues across the merchant admin and sign-in pages: Storage settings now shows a clear message when disabled instead of an error, the top bar no longer overlaps at tablet width, phone Home shows the true open-orders count, analytics conversion rates no longer exceed 100%, dark-mode custom branding preserves input readability, and auth pages have cleaner focus outlines and keyboard order.

## What changed
- **S1 `F1` (`apps/web/src/server/api.ts`, `apps/admin/src/routes/_store/settings/storage.tsx`):** Mapped `FeatureDisabledError` to HTTP `503 SERVICE_UNAVAILABLE` (`code: "FEATURE_DISABLED"`) in `mapAuthError()`, and rendered a calm `"Storage usage is not enabled"` empty state when `settings.storage` is disabled (`default_on = false`).
- **Shell & Responsive `F2`, `F17`, `F18`, `F28b`, `F32` (`apps/admin/src/components/app-shell.tsx`, `apps/admin/src/routes/_store.tsx`):**
  - Switched header layout between `md` and `xl` to flex so `Search` and `To do` no longer overlap at `768px`–`1024px`.
  - Added `aria-label` on collapsed sidebar links/groups.
  - Added `hideBrandOnMobile` when the store switcher is visible to eliminate the truncated `"De..."` duplicate title on `375px`.
  - Used `text-sidebar-foreground/75` in `SidebarFoot` for contrast on dark/custom sidebars.
  - Replaced nested `<main>` inside `<SidebarInset>` with `<div>` so each page has one `<main>` landmark.
- **Branding & Dark Mode `F10`, `F28a` (`apps/admin/src/lib/admin-theme-tokens.ts`, `packages/ui/src/styles/themes/merchant.css`):**
  - Scoped dark-mode form inputs to `var(--surface-sunken)` instead of `var(--canvas)`.
  - Added `--canvas`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground`, `--accent-foreground` overrides in `pageRule` when a chosen page colour opposes the active mode.
  - Set opaque `--popover:var(--sidebar)` in `CHROME`.
  - Removed the lower-specificity `search-trigger` `background-color: var(--card)` override in `merchant.css`.
- **Home, Analytics, Orders & Blog `F3`, `F4`, `F15`, `F19`, `F21`, `F22`, `F23`, `F24`, `F25`, `F26`, `F29`, `F33`:**
  - `apps/admin/src/components/mobile/mobile-home.tsx`: Removed `placedFrom`/`placedTo` date filter from mobile Home `open` orders query; aligned `Abandoned checkouts`/`Total revenue` heading casing and `View all` pill link.
  - `packages/domain/src/analytics/reports.ts`: Capped `conversionRate` and `conversion_funnel` percentages at `100%`; removed internal `"(owner decision 2026-12-16)"` text from `NET_PROFIT_NOTE`.
  - `apps/admin/src/routes/_store/orders.tsx`: Renamed `Total revenue` to `Paid revenue`, added icons to all 5 KPI cards, shortened search placeholder, passed `loading={list.isLoading}` to `Pagination`.
  - `apps/admin/src/routes/_store/quotes.tsx`: Removed duplicate `Export CSV` button from table toolbar.
  - `packages/content-admin/src/pagination.tsx` & `packages/ui/src/components/data-table/pagination.tsx`: Added `loading?: boolean` so `"No results"` does not display during initial load.
  - `apps/admin/src/components/order-parts.tsx`: Added `formatStatusLabel()` to keep `COD`, `RTO`, `POS`, `GST`, `B2B` uppercase in sentence case without CSS `capitalize`.
  - `apps/admin/src/routes/_store/returns.tsx`: Displayed fallback `computedRefundAmount` and created date on mobile return cards.
  - `apps/admin/src/components/order-profit-card.tsx`: Replaced split JSX text nodes with a single template string to prevent `"item s"` spacing.
  - `apps/admin/src/routes/_store/orders_.new.tsx`: Removed nested bordered box padding around `GST Tax` summary lines.
  - `packages/ui/src/layout/page.tsx`: Placed `back` link above title/aside flex row and wrapped `aside` cleanly at `lg` so buttons level with `<h1>` and do not clip at `768px`/`375px`.
  - `packages/content-admin/src/settings-page.tsx`, `apps/admin/src/routes/_store/settings/markets.tsx`, `apps/admin/src/routes/_store/settings/seo.tsx`, `apps/admin/src/routes/_store/products/$id.tsx`: Added `min-w-0 grid-cols-1` containment, `overflow-x-auto` table wrapper, `flex-wrap` on SEO check rows and product header actions.
  - `apps/admin/src/routes/_store/settings/b2b.tsx`: Left-aligned `Default term` beside `+ Add a term`.
  - `packages/content-admin/src/blog/BlogPostsScreen.tsx`: Moved category filter into `TableToolbar`, added `data-slot="data-table"`, removed custom `thead` background/size overrides.
  - Added `nativeButton={false}` on `<Button render={...}>` link usages across `categories.tsx`, `collections.tsx`, `customers_.$customerId.tsx`, `saved-products.tsx`, `segments.tsx`, `segments_.$segmentId.tsx`, `segments_.new.tsx`, and `products/$id.tsx`.
  - `docs/MERCHANT-DESIGN-SYSTEM.md`: Updated Rule 4 to match the Tables section (card-style normal-case headings).
- **Auth & A11y `F12`, `F13`, `F14`, `F16`, `F30`, `F31`:**
  - `apps/admin/src/routes/accept-invite.tsx`: Added `Back to sign in` link on missing-token state, `autoComplete="name"`, centered copy, neutral focus ring, and disabled empty submit.
  - `apps/admin/src/components/floating-input.tsx`, `apps/admin/src/routes/login.tsx`, `apps/admin/src/routes/forgot-password.tsx`, `apps/admin/src/routes/reset-password.tsx`, `apps/admin/src/components/account/account-menu.tsx`: Added neutral `focus-visible` ring styling and prevented `Field` from stretching inline links full width.
  - `apps/web/src/components/account/LoginForm.tsx`, `apps/web/src/app/account/register/page.tsx`, `apps/web/src/app/account/forgot-password/page.tsx`, `apps/web/src/app/account/reset-password/[token]/page.tsx`: Moved `Forgot password?` below `#login-password` for logical Tab order, added `type="tel"` and checkbox `aria-label` on register, and added neutral `focus-visible` rings.
  - `packages/ui/src/layout/auth-shell.tsx`: Added `bg-[var(--muted)]/50` canvas behind `variant="store"` card so light mode is no longer white-on-white.
- **Tests added/updated:**
  - `apps/admin/test/admin-theme-tokens.test.ts` (light-in-dark `--canvas`/`--card-foreground`/`--popover:var(--sidebar)` assertions)
  - `apps/admin/test/order-parts.test.ts` (`formatStatusLabel` acronym casing tests)
- **Batch 2 fixes:**
  - `packages/ui/src/theme/ThemeProvider.tsx` (`F28c`): Applied `data-theme` synchronously to eliminate `startViewTransition` stale-colour snapshot race with custom `<style data-admin-colors>`.
  - `packages/ui/src/styles/themes/merchant.css` (`F27`): Changed inner soft-fill rule inside `[data-slot="card"]` to `color-mix(in srgb, var(--muted) 55%, var(--card))`.
  - `apps/admin/src/routes/_store/finance_.reports.tsx` (`F27`): Flattened nested bordered export boxes to `bg-muted/40` and removed custom `thead` styling on Trial Balance table.
  - `packages/content-admin/src/settings/PoliciesScreen.tsx` (`F7`, tokens): Added `flex-wrap` and `min-w-0` containment; replaced leftover `emerald`/`amber` palette classes with `success-soft`/`warning-soft` tokens.
  - `apps/admin/src/routes/_store/settings/activity.tsx` (`F7`) & `packages/ui/src/components/scroll-tabs.tsx` (`F8`/`F9`): Added `min-w-0 grid-cols-1` and `max-w-full` containment.
  - `apps/web/src/app/globals.css` (`F13`/`F14`): Added global `prefers-reduced-motion: reduce` safety and soft neutral `--ring: #8b8b93` on customer auth cards.
  - `apps/web/src/components/storefront/CartBadge.tsx` (`F34`): Hid the floating right-edge cart dock on customer auth paths (`/account/login`, `/account/register`, `/account/forgot-password`, `/account/reset-password`, `/account/verify-email`).
  - `apps/admin/src/routes/_store/orders.tsx` & `apps/admin/src/routes/_store/preorders.tsx` (`F21`): Standardised `Export` → `Export CSV`.
  - `apps/admin/src/components/forms/form-builder.tsx` (`legacy-scan`): Added `if (e.nativeEvent.isComposing) return;` before handling `Enter`.

## Decisions and trade-offs
- Kept `<repo>` on `main` untouched and isolated all edits on `fix/qa-3-admin-redesign` in a separate worktree for independent re-audit, per owner direction and `AGENTS.md` Section 5.
- Capped conversion rates in `reports.ts` rather than altering general `pct()`.

## Verification
- Ran:
  - `pnpm --filter @bs/ui test`: 8 passed (84 tests).
  - `pnpm --filter @bs/admin test`: 36 passed (188 tests, including `order-parts.test.ts` and updated `admin-theme-tokens.test.ts`).
  - `pnpm --filter @bs/domain test:fast`: 105 passed (934 tests).
  - Typechecks passed for `@bs/ui`, `@bs/content-admin`, `@bs/admin`, `@bs/domain`, and `@bs/web`.
  - `pnpm docs:check`: `docs:check ok`, `migrations lock ok (164 recorded)`.
- Modern Web Guidance (`AGENTS.md` section 3a): retrieved `platform-controls-dismiss-dialog` and `accessibility`; re-ran `npx.cmd -y modern-web-guidance@latest legacy-scan apps/admin/src/components/forms packages/ui/src/styles --json` (**0 findings** after fixing `form-builder.tsx:397`).
- NOT verified in browser yet: changes live on the separate worktree branch (`fix/qa-3-admin-redesign`), not yet rebuilt/restarted on the `main` local install on port 5180 (ready for independent auditor review).

## Docs updated
- [x] `docs/MERCHANT-DESIGN-SYSTEM.md` (Rule 4 aligned with Tables section)
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed
- [ ] `progress.md`: not updated (awaiting independent audit before merge)

## Follow-ups and open questions (items needing architecture decision or live browser re-check)
- **F5 (S2):** Re-verify `Escape` key dismissal on `Cancel DEMO07?` dialog, `Account menu`, and `375px` phone `Sidebar` drawer in a live browser (all three use native Base UI primitives; no hand-written Escape handlers added per `AGENTS.md` section 3a).
- **F11 (S2):** Next.js 16 dev-mode Cache Components warning (`Next.js encountered uncached data in generateMetadata()`) stems from `await headers()` in `apps/web/src/app/layout.tsx`, which provides per-host store title/favicon/robots — requires owner decision on static vs. dynamic root metadata rather than breaking store SEO.
- **F13 (S2, dark mode on customer auth):** Customer auth intentionally stays light per owner decision (2026-10-20) documented in `apps/web/src/lib/themed-paths.ts`.
- **F20 (S3):** Re-verify computed `SimpleSelect` radius inside `[data-slot="report-filters"]` in a live browser.
- **F25 (S3, hidden inputs):** Base UI renders hidden `<input aria-hidden="true" tabindex="-1">` alongside interactive `role="checkbox"`/`role="radio"` controls for native form submission.

## Definition of done
- Separate worktree and branch (`fix/qa-3-admin-redesign`), no push to `main`, no merge, no secrets or generated files, honest list of what was fixed vs. left open.
