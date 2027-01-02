# Progress

Source of truth: `docs/PLAN.html` v2.0 (build order in `docs/BUILD-PLAN-M2-M9.md`). Items are ticked only after verification; the evidence is noted next to each. "From code" means it was read in the repo but not exercised live.

## B2B ordering (ADR-062): live on production (2026-12-13)

Price lists, companies, purchase order to sales order, part payments, claims, credit, vouchers, Tally export; Growth plan and above. Guide: `docs/B2B-GUIDE.md`. Pending: `docs/B2B-BACKLOG.md`.

## Delhivery courier app (ADR-067): live on production (2026-12-22)

Merged in #469 (366f5a9), #470 (939d815) and #472 (b9401ec). A private first-party app, shown only to stores chosen in Super Admin > Marketplace, with a per-store Test/Live switch. Connect, pickup address, rate on manual orders, booking, label, pickup request, cancel, polled tracking. Plan: `docs/DELHIVERY-PLAN.md`.

**Checked by the owner on live (2026-12-22):** booking and label worked on the first version (one refusal was an unserviceable pincode). After #472 the owner reports most features working; testing continues.

**2026-12-24:** multiple boxes per shipment, pickup covering all waiting boxes with a clear low-wallet message, label redrawn (ADR-070; change record `2026-12-24-claude-delhivery-boxes-pickup-label.md`).

**Known gaps (not claimed done)**
- [ ] Multi-box booking never run against Delhivery: MPS field names, billing of boxes and cash on delivery split are unconfirmed.
- [ ] Not confirmed on live: pickup request, volume-weight divisor (L x W x H / 5000), whether the rate includes the COD fee, label printing and barcode scan, tracking email.
- [ ] B2B booking and rates: needs Delhivery's B2B API documents and access.
- [ ] Instant tracking webhooks, failed-delivery actions, reverse pickups, bulk booking, live rates at checkout, COD remittance matching.
- [ ] Making the app public lets every store go live; decide then whether Super Admin needs its own live switch.

## Super Admin redesign: live on production (2026-12-24)

Merged in #484 (7d4aa40a), #485 (649254dc) and #486 (ac14fc48). New menu with Accounts & billing, one list design, store page with its own limits and features, Marketplace drawer, app and theme IDs, email brand name. Platform invoice and credit note PDFs, which had never worked on the live server, open since #485. Plan: `docs/SUPERADMIN-IMPROVEMENT-PLAN.md`; the owner's revisions: `docs/SUPERADMIN-REVISIONS.md`.

**Known gaps (not claimed done)**
- [ ] Saving from the new screens, choosing an email logo and a real email in the new branding were not exercised by hand.
- [ ] Owner: set up an authenticator, then require two-factor for all staff.
- [ ] Owner: PayPal is on and is the backup outside India, but has no keys. Add them or turn it off.
- [ ] Owner: the SAC code for tax invoices and the live-payment lock.
- [ ] Full churn history is not built. The income trend starts on 2026-12-23.

## One-store restore: tool ready, not drilled (2027-01-02)

`tenant-restore` and `infra/runbooks/TENANT-RESTORE.md`. Drill it on production with a test store (owner's yes; `docs/ISSUE-LOG.md` F14).

## In flight

- Claude · `feat/marketplace-phase-1` · Marketplace app phases 1 to 4: publish price lists, join, wholesale, private label, dropship (ADR-080, ADR-081, `docs/MARKETPLACE-PLAN.md`) · 2026-12-31
- Antigravity · `fix/discounts-admin-ui` · fix Discounts admin UI bugs from BUILD-10 (BUILD-18); `apps/admin` · 2027-01-01
- Antigravity · `fix/tar-8-2-2-and-close-512` · update tar to 8.2.2 (alert 95) and close out PR #512 (BUILD-19); lockfile · 2027-01-01
- Claude · `feat/account-polish` · customer account polish and header account menu; `apps/web` · 2026-12-31
- Claude · `fix/stock-reserve-b2b` · trade quantity override in the shop, clear reserved stock button; domain, web, admin · 2026-12-30
- Claude · `feat/admin-nav-tweaks` · dashboard polish: spacing, colours, Settings pages, notification drawer; `apps/admin`, `@bs/ui` · 2026-12-28
- Claude · `feat/shipping-and-integrations` · shipping and shipping integrations: updates and new features (scope from the owner to follow) · 2026-12-24 · map `docs/SHIPPING-MAP.md`

## 25 December round: live (#498, 2026-12-26)

Cart recovery, reserved stock, connections, bookings, address and phone fields, store closing, changelog, GSTIN and FSSAI, supplier apps, lookbook and admin redesign fixes (ADR-072 to 079, migrations 0170 to 0177). Records: `docs/changes/2026-12-25-*` and `2026-12-26-*`.

Open: correct old stock counts on live stores (cash on delivery orders confirmed after the hold time took no stock out before this release); read and publish the 13 changelog drafts; set up `changelog.<PLATFORM_DOMAIN>`; test the supplier apps with a real account; recheck colours, focus lines and customer sign-in pages of the redesign audit.

## Saved forms and form builder: live (#454 to #458, 2026-12-19)

Admin > Forms, the `Form` block, builder, pop-up, subscribe and lead forms. Plan and next phase: `docs/FORMS-LIBRARY-PLAN.md`.

- [ ] Convert the old `ContactForm` blocks and the footer and blog subscribe boxes to saved forms, then remove the old code (plan phase 3; owner's yes first).
- [ ] Not checked: half-width fields side by side live, phone width of the floating labels, the redirect response and checkbox fields in a browser, production CSP build.
- [ ] Later: drag to reorder, hosted form link and embed code, per-form stats.

## M15 · Multi-market stores (ADR-040): live on production (2026-10-30)

Merged in #150 (a23f5a7); the first two `main` runs failed at the staging smoke test and the production deploy was skipped by the pipeline both times, so production never saw a broken build. Fixes: #155 (e2e sign-in helper), #156 (CI seed creates a base market). The `main` run for #156 passed the smoke test and deployed. Full story, decisions and lessons: [`docs/changes/2026-10-30-claude-multimarket-release.md`](docs/changes/2026-10-30-claude-multimarket-release.md). Plan `docs/MULTIMARKET-PLAN.md`, decision `docs/adr/040-markets.md`, system description `docs/ARCHITECTURE.md` section 19, hand-off `docs/MULTIMARKET-HANDOFF.md`.

**What exists:** base and extra markets with plan limits (Starter 1, Growth 2, Enterprise 5 extra), per-market currency, derived/fixed prices, catalog, gateways (Razorpay, Stripe, PayPal; sandbox/test only), shipping zones, returns text, merchant-entered tax, country-aware signup and addresses, metric/imperial units, `/us`-style URL prefixes with a switcher and suggestion banner, hreflang and market sitemap, currency-aware money everywhere, Brand Sewa PayPal billing (USD) for non-India merchants.

**Known gaps (not claimed done)**
- [ ] Owner is walking the live admin and storefront; defects go to new fix PRs. No screenshot walkthrough exists in the repo.
- [ ] PayPal and Stripe only exercised with mocked HTTP; sandbox runs not done. PayPal Subscriptions for an India-registered account was never checked (billing uses Orders v2 links per cycle).
- [ ] Do not enable a second market on a store with real customers until the live walkthrough is done.
- [ ] Stores created outside provisioning (raw SQL, `infra/loadtest/seed.ts`) have no base market; the Markets admin cannot create a market for them.
- [ ] Owner to-dos outside the code: PayPal purpose code and PAN for withdrawals in India; ask the CA about GST LUT for invoices to foreign merchants; a lawyer to review the merchant terms (merchant owns tax and policy duties) and the own-gateway, no-pooled-funds model.
- [ ] Cloudflare IP Geolocation must be on for the zone for the suggestion banner (see `DEPLOYMENT.md`).

## M14 · Theme Builder Layout, Responsive Controls & Widget Modernization (2026-10-24)

Branch `feat/theme-builder-layout`. Change records:
- [`docs/changes/2026-10-24-antigravity-bricks-responsive-layout.md`](docs/changes/2026-10-24-antigravity-bricks-responsive-layout.md)
- [`docs/changes/2026-10-24-antigravity-global-colors-palette-swatch.md`](docs/changes/2026-10-24-antigravity-global-colors-palette-swatch.md)
- [`docs/changes/2026-10-24-antigravity-responsive-border-radius.md`](docs/changes/2026-10-24-antigravity-responsive-border-radius.md)
- [`docs/changes/2026-10-24-antigravity-button-typography-text.md`](docs/changes/2026-10-24-antigravity-button-typography-text.md)

### 1. Responsive Layout & Sizing System
- [x] **Device Switcher & Viewport Sync**: Desktop (1280px), Tablet (768px), and Mobile (375px) switcher bar placed beneath tabs in the builder inspector. Viewport changes automatically sync active device state and inspector values.
- [x] **Recursive Tree Updates**: Deeply nested blocks inside Slots and DropZones correctly persist responsive device overrides for direction, alignment, gap, padding, margin, width, height, and border properties.
- [x] **CSS Variable Isolation & Breakpoint Cascade**: Initialized `--brx-*` variables on `.brx-resp` with strict resets preventing unwanted inheritance down to nested blocks. Cascaded values from Desktop -> Tablet -> Mobile unless explicitly overridden.
- [x] **Element Sizing Defaults**: Containers and blocks default to full width when solitary, dividing equally (50% each for two blocks, etc.) within row containers. On mobile viewports, child blocks inside containers automatically adapt to 100% full width and vertical flow unless custom styles are specified.
- [x] **Responsive Art Direction**: Image and video widgets support per-device assets, rendering `<picture>` elements with media queries (`max-width: 1023px` and `max-width: 767px`) for responsive media loading.
- [x] **Unit & Input Normalization**: Automatic normalization for length inputs (e.g., bare numbers `16`, `24` normalize to `16px`, `24px`).

### 2. Global Layout Settings (`Theme Settings > Layout`)
- [x] **Device-Specific Global Controls**: Breakpoint tabs (Desktop, Tablet, Mobile) with Reset capabilities in Theme Settings.
- [x] **Site Width**: Responsive width controls in `px`, `%`, `rem`, `vw` (defaults: `1200px` on desktop, `100%` on tablet/mobile).
- [x] **Section & Container Defaults**: Global width (min/max), margin, and padding quads with auto-centering fallback, emitted as `--bs-site-w-*`, `--bs-sec-*`, and `--bs-cnt-*` CSS variables, overridable by individual block settings.

### 3. Global Color Architecture & Swatches
- [x] **Categorized 15-Key Color Palette**:
  - **Site Background**: Canvas color (`siteBackground`, `--bs-site-bg`, `--color-background`).
  - **Brand Palette**: Primary, Secondary, Accent 1, Accent 2.
  - **Light Scheme**: Heading, Text, Button, Button Text, Backgrounds.
  - **Dark Scheme**: Heading, Text, Button Background, Button Text, Backgrounds.
  - Preserved full backward compatibility with legacy `--bs-*` and `--color-*` token mappings.
- [x] **Circular Swatches & Floating Portal Popovers**: Replaced raw square inputs with clean circular swatches. Inspector popovers are mounted via `createPortal` to `document.body` at `z-index: 999999` to eliminate stacking context traps from accordion animations.
- [x] **Theme Settings & Inspector Tuning**:
  - Theme Settings features direct circular swatches with inline hex inputs and descriptions cleanly positioned below inputs.
  - Widget Style inspectors feature curated Site Palette selection with Text Color Scheme pairing (`lightHeading`, `lightText`, `darkHeading`, `darkText`) and automated contrast readability recommendations.

### 4. Responsive Border Radius & Border Engine
- [x] **4-Corner Radius Controls**: Linked mode (single input applied to all corners) and Unlinked/Separate mode (independent TL, TR, BR, BL inputs) with inherited placeholder indicators on tablet/mobile.
- [x] **Responsive Border CSS Variables**: Emits `--brx-*-bw`, `--brx-*-bs`, `--brx-*-bc`, and `--brx-*-rtl/rtr/rbr/rbl` with `@media` rules enforcing active device styling in both editor preview and live storefront.
- [x] **Nested Background Media Clipping**: Embedded background media (`picture`, `img`, `video`) inherits border-radius cleanly without leaking corners.

### 5. Button Widget, Typography & Markdown Text
- [x] **Comprehensive Button Widget**: Supports `theme` preset, `normal` (solid), `line` (outline), and `text` (ghost) style types, icon picker with left/right position and custom gap, custom colors and hover states (`buttonColor`, `textColor`, `hoverButtonColor`, `hoverTextColor`), size, full width, and target link options.
- [x] **Responsive Typography System**: Integrated font family, responsive size, weight (300-800), line height, letter spacing, and text transform across Heading, Text, and Button blocks, deprecating legacy preset `size` dropdowns.
- [x] **Markdown Text Widget**: Retired `RichText` from the inserter palette; upgraded `Text` block with a lightweight formatting toolbar supporting **bold**, *italics*, [links](url), bullet lists, and numbered lists, fully sanitized with `sanitizeRichText`.
- [x] **Style Tab UX**: In all widget Style tabs, accordion sections start closed/collapsed by default.

### 6. Verification
- `pnpm typecheck`: Clean across all 15 packages.
- `@bs/blocks`: 22 test files, 252 tests passed.
- `@bs/block-editor`: 2 test files, 19 tests passed.
- ESLint: 0 errors across `@bs/blocks` and `@bs/block-editor`.
- `@bs/admin build`: Built cleanly with Vite.
- `pnpm docs:check`: Passed (`docs:check ok`).

## M13 · Admin and Super Admin polish round (2026-10-17): built, not yet checked in a browser

Plan [`docs/ADMIN-SUPERADMIN-POLISH-PLAN.md`](docs/archive/plans/ADMIN-SUPERADMIN-POLISH-PLAN.md) (owner decisions in section 3a), decisions [`ADR-034`](docs/adr/034-custom-fields.md) and [`ADR-035`](docs/adr/035-promotions-and-free-periods.md), change records `docs/changes/2026-10-17-claude-admin-polish-phase-1.md` and `...-phases-2-3.md`. Migrations 0062 to 0067.

- [x] Built and verified by typecheck, lint, build, docs check and automated tests (unit and real-database): the 31 items of the owner's issue log, grouped as quick fixes, features and four larger modules (variant builder, shipping zones and tiers, custom fields, promotions).
- [ ] **Not verified live:** no screen of this round was driven in a browser; owner to walk the admin and Super Admin pages, then merge. Nothing was run against production data.
- [ ] **Follow-ups (owner, 2026-10-17):** custom fields on collections and storefront filtering by a field; reminder emails before a free period ends; a "category" source for product and collection blocks and category links in theme defaults; shipping by PIN range; real billing from promotion grants.

## M12 · Theme page set and storefront redesign — shipped to production 2026-10-15

Plan [`docs/THEME-TEMPLATES-PLAN.md`](docs/archive/plans/THEME-TEMPLATES-PLAN.md), decision [`ADR-032`](docs/adr/032-theme-page-set.md), full log [`docs/changes/2026-10-15-claude-theme-page-set.md`](docs/changes/2026-10-15-claude-theme-page-set.md). Merged in PR #77 (feature) and #78 (seed tool bundled).

- [x] Collection archive, collection listing (filters, grid/list, load more, quick buy), product page (gallery, options, info tabs, delivery estimate), mini cart, checkout (business order, separate shipping address, saved addresses, optional account creation), customer account with sidebar, themed default pages, collection descriptions (migration 0060). Verified: typecheck, lint, build, unit suites and domain real-database suite (109 files / 2122 tests) green in CI.
- [x] Production: the "Modern Commerce" theme draft was created with `node dist/seed-templates.js` and opens in the Super Admin editor. **Not published, not activated for any store.** Taste of Hills still runs its saved Essential Commerce pages.
- [ ] **To refine later (owner, 2026-10-15):** review and polish the Modern Commerce pages in Super Admin, then publish and activate it for a store; mobile pass over the new storefront and account UI; announcement bar and predictive search (deferred); alternate templates per product/collection (only the option to create one wanted); a \"drawer only, no cart page\" setting; end-to-end check of sign-up at checkout once mail delivery exists; known small bugs (theme toggle hydration warning on account pages, COD fee line missing on account order detail, sign-in form staying on \"Signing in…\" until reload).

## M11 · Auth & Transactional Email Overhaul (docs/AUTH-OVERHAUL-PLAN.md)

### Phase A: Platform-wide Transactional Email Service (Zoho ZeptoMail) — Complete (Awaiting Credentials Verification)
- [x] **Database Schema & Migrations**: Created `packages/db/src/schema/platform-email.ts` with `platform_email_settings` and `platform_email_log`. Generated migration `0017_platform_email.sql` granting `app_rw` SELECT on settings & INSERT on logs, and `app_platform` ALL. Verified with real Postgres grant suite (`b2-grants.int.test.ts`).
- [x] **Contracts & API**: Implemented `platformEmailContract` (`get`, `update`, `sendTest`, `recentDeliveries`) in `@bs/contracts/src/platform.ts`. Implemented and mounted procedures in `apps/platform/src/app.ts`. Updated RBAC and audit-coverage suites.
- [x] **Superadmin UI**: Implemented `apps/superadmin/src/pages/EmailSettings.tsx` at `/email` with India Zoho ZeptoMail presets, password encryption (never leaking secrets or displaying password in plain text), test email sender, and recent delivery log table.
- [x] **Domain Mailer & Templates**: Implemented `packages/domain/src/system/platform-mailer.ts` using `nodemailer`, AES-256-GCM encryption/decryption, rate-limiting, error sanitization, and transport injection. Added transactional and auth templates in `packages/domain/src/system/email-templates.ts`. Updated store order emails in `packages/domain/src/system/email.ts` to route through platform mailer with store name as display name, store support email as reply-to, and `no-reply@bcom.si` as sender.
- [x] **Verification**: All unit, integration, and pre-push checks passing (`pnpm lint`, `pnpm typecheck`, `pnpm build`, `@bs/domain` vitest 78/78 files 1070/1070 tests, `@bs/contracts` 15/15 tests, `@bs/db` 27/27 fast tests, `@bs/admin` 25/25 tests, `@bs/web` 158/158 tests).

### Phase B: Store Admin & Super Admin Password Flows — Complete
- [x] **Anti-Enumeration & Rate Limiting**: Implemented constant-time responses for unknown emails in forgot-password. Rate limited `/request-password-reset` (3 per 15 min per IP), `/reset-password` (5 per 15 min per IP), and password guessing.
- [x] **Better Auth Password Reset Engine**:
  - Store Admin (`packages/auth/src/staff.ts`): Configured `resetPasswordTokenExpiresIn: 3600`, `revokeSessionsOnPasswordReset: true`, callbacks sending transactional emails via platform mailer.
  - Platform / Super Admin (`packages/auth/src/platform.ts`): Configured reset tokens, email dispatch, session revocation, preserving active MFA on password reset.
- [x] **Store Admin UI (`apps/admin`)**:
  - Forgot password page (`/forgot-password`) with generic confirmation message preventing enumeration.
  - Reset password page (`/reset-password?token=...`) with strength validation and single-use token consumption.
  - Change password dialog accessible from store admin navigation/settings with current password verification and confirmation email.
- [x] **Super Admin UI (`apps/superadmin`)**:
  - Forgot password page (`/forgot-password`) and reset password page (`/reset-password`).
  - Change password dialog in layout/settings with current password check and notification.
- [x] **Security Invariants & Testing**:
  - Real database integration tests in `apps/platform/test/password-reset.int.test.ts` (4/4 passed).
  - Domain integration tests in `packages/domain/test/admin-auth.int.test.ts` (14/14 passed) verifying token expiry, session revocation on reset/change, anti-enumeration, and preserved MFA.
  - Typecheck (15/15 packages clean), lint clean, all touched package tests verified sequentially.

### Phase C: Customer Authentication (Storefront) — Complete
- [x] **Database Schema & Migrations**:
  - Altered `customers` table to make `phone` nullable (`text("phone")`) while preserving argon2id `passwordHash`, `emailVerified`, `phoneVerified`.
  - Created migration `0018_customer_auth.sql` and updated `_journal.json`.
- [x] **Domain Engine (`packages/domain/src/customers/auth.ts`)**:
  - Customer registration (`registerCustomer`) with email + password, optional phone, anti-enumeration check (already registered returns success without leaking or issuing session).
  - Email verification (`verifyCustomerEmail`) via single-use 24-hour `action_tokens` (`email_verification`), which activates past guest order adoption.
  - Email + password login (`loginCustomer`) with rate limiting per (tenant, IP) and per (tenant, email) via `checkCustomerLoginRateLimit`.
  - Password reset request (`requestCustomerPasswordReset`) minting 1-hour `action_tokens` (`password_reset`) and sending store-branded email.
  - Password reset confirmation (`resetCustomerPassword`) consuming token atomically and revoking all active sessions in `customer_sessions`.
  - Authenticated password change (`changeCustomerPassword`) verifying current password and revoking other sessions when requested.
- [x] **Storefront Routes & Screens (`apps/web`)**:
  - API routes under `/api/storefront/customer/`: `register`, `login`, `logout`, `forgot-password`, `reset-password`, `change-password`, `verify-email`. All enforce `sameOrigin`, rate limiting, and no tokens in responses.
  - UI pages: `/account/login` (with tabs for Email & Password vs Phone Code), `/account/register`, `/account/forgot-password`, `/account/reset-password/[token]`, `/account/verify-email/[token]`. Each page has a matching skeleton in `loading.tsx`.
  - Profile page with "Change password" form.
  - Thank-you order page with optional "Create account" card for guest checkouts.
- [x] **Security Invariants & Verification**:
  - Host-only, httpOnly, SameSite=Lax customer session cookies.
  - Cross-tenant rejection: sessions and tokens from Store A are strictly rejected on Store B.
  - Real database integration tests in `customer-accounts.int.test.ts` (12/12 passed).
  - Storefront web suite (`test/customer-pages.test.ts` and full `apps/web` suite 16/16 files, 158/158 tests passed).
  - Turbo typecheck (15/15 packages passed) and Turbo lint (15/15 packages passed).
- [x] **Review Security Hardening & Concurrency Fixes**:
  - **Pre-registration Takeover Prevention**: `registerCustomer` collects name + email only, creates/keeps row without altering existing row's name, phone, passwordHash or addresses. Sends a setup link (`action_tokens` purpose `password_reset`) allowing customer to set a password and mark `emailVerified=true`.
  - **Login Timing Oracle Defense**: Non-existent emails and passwordless accounts always verify against a constant dummy Argon2 hash (`DUMMY_PASSWORD_HASH`) to ensure indistinguishable execution time.
  - **Guarded Atomic Token Consumption**: `verifyCustomerEmail` and `resetCustomerPassword` now execute single guarded `UPDATE ... WHERE used_at IS NULL AND expires_at > now() RETURNING` to guarantee atomicity and concurrency safety under simultaneous redemption.
  - **Email Verified on Reset**: Successful password reset / setup link consumption sets `emailVerified = true`.
  - **90-Day Retention Prune Job**: Implemented `prunePlatformEmailLogs(db, 90)` in `platform-mailer.ts` and integrated into the 15-minute maintenance pass in `jobs.ts`. Tested in `platform-mailer.int.test.ts`.

### Phase D: Cleanup, Invites, Documentation & Deployment Runbook — Complete
- [x] **Cleanup & Dead Code Removal**:
  - Removed deprecated Resend error checks and references from domain background jobs (`packages/domain/src/jobs.ts`).
  - Confirmed staff invitations in `packages/domain/src/system/staff-invites.ts` cleanly route through the platform mailer.
- [x] **Documentation & Runbooks**:
  - Updated `DEPLOYMENT.md` with complete Zoho ZeptoMail SMTP instructions (CNAME / SPF / DKIM verification, Mail Agent setup, Super Admin `/email` configuration, test email verification, environment secrets `SMTP_DEFAULT_FROM` and `TENANT_SECRETS_KEY`).
  - Authored `docs/adr/019-customer-auth-and-platform-mailer.md` documenting single identity on `customers`, opaque `customer_sessions`, rate-limiting tiers, and platform-wide transactional mailer.
- [x] **Verification**:
  - Full workspace typecheck: 15/15 packages passed.
  - Full workspace lint: 15/15 packages passed.
  - Sequentially executed test suites:
    - `@bs/domain` customer accounts suite (10/10 passed).
    - `@bs/platform` test suite (7/7 files, 76/76 passed).
    - `@bs/admin` test suite (3/3 files, 25/25 passed).
    - `@bs/web` storefront suite (16/16 files, 158/158 passed).
  - Full production build: `pnpm build` across all workspace apps/packages completed cleanly.

**How the tracking docs split (2026-10-01):** this file is the **status board** (milestones, known gaps, what is in flight). The detailed "who changed what, why, how verified" log is one file per change set in [`docs/changes/`](docs/changes/README.md), written by every agent. How the system is built is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Rules for all agents: [`AGENTS.md`](AGENTS.md).

## Catalog Phases A to F (Indexing, Categories, Collections, Brands, Locations, Reviews, Products) — Complete (2026-10-03)

Spec: `docs/PRODUCTS-CATALOG-PLAN.md` & `docs/PRODUCTS-SECTION-FINDINGS.md`. Built on `feat/catalog-a-f`.
- [x] **Database & Migrations**: Migrations `0024_catalog_indexing.sql` (`collections.indexable`), `0025_categories_active_featured.sql` (`categories.is_active`, `is_featured`), `0026_reviews.sql` (`reviews` tenant table with RLS, check constraint, `store_settings.auto_publish_reviews`), `0027_product_categories_primary.sql` (`is_primary` with partial unique index).
- [x] **Storefront & SEO Foundations**: `DIRECT_PRODUCT_STATUSES` vs `LISTED_PRODUCT_STATUSES`; robots meta (categories indexable, collections configurable, soft-404 on empty); canonical URLs; sitemap excludes unlisted and empty collections; reviews section with AggregateRating and verified buyer labels.
- [x] **Admin Workbenches**:
  - Categories (`/categories`, `/categories/new`, `/categories/$id`): 3-level tree, drag/reorder, delete guards.
  - Collections (`/collections`, `/collections/new`, `/collections/$id`): Manual vs Automated condition builder, indexable switch, sorting.
  - Brands (`/brands`): Logo upload, product count, delete guard.
  - Locations (`/locations`, `/locations/new`, `/locations/$id`): Default location constraint, stock delete protection.
  - Reviews (`/reviews`): 4 KPI cards, moderation tabs, approve, hold, reply dialog, delete.
  - Products (`/products/new`, `/products/$id`): 2-column layout, primary & extra categories, SEO card, returns policy toggle.
  - Inventory (`/inventory`): Multi-location selector filter.
- [x] **Verification**: `pnpm typecheck` (15/15 passed), `pnpm lint` (15/15 passed), `pnpm --filter @bs/domain test:fast` (238/238 passed), `pnpm docs:check` (ok), `pnpm build` (6/6 passed).

## Customers Phase 0 · Foundations (2026-10-03)

Spec: `docs/CUSTOMERS-IMPLEMENTATION-PLAN.md` & `docs/CUSTOMERS-SECTION-FINDINGS.md`. Built on `feat/customers-phase-0`.
- [x] **Phase 0a (Truthful Metrics & Sorting Cache)**:
  - Computed real-time metrics (`orders_count`, `total_spend`, `last_order_at`) via lateral SQL fragment `customerMetricsSql(tenantId)`.
  - Asynchronous sorting copy on `customers` table kept up-to-date with `customers.refresh_metrics` pg-boss queue and `runCustomerMetricsSweep` drift repairs.
- [x] **Phase 0b (Guest Customers & Account Claim)**:
  - Added `is_guest` column to `customers` table with partial index.
  - Guest checkout creates/updates guest customer record without overwriting name or phone of existing registered accounts.
  - Customer email verification (`verifyCustomerEmail`) securely claims guest record and attaches past orders without account takeover.
- [x] **Phase 0c (Single Marketing Consent Record with History)**:
  - Tenant table `customer_consent_events` recording state transitions, sources, timestamps, and staff actor IDs.
  - Single writer `setMarketingConsent` keeps `marketing_state` and `accepts_marketing` synchronized across all consent touchpoints.
- [x] **Verification**: `pnpm typecheck` (15/15 passed), `pnpm lint` (15/15 passed), `pnpm build` (6/6 passed), `pnpm docs:check` (ok), `@bs/domain` test:fast (28/28 files, 238 passed), `@bs/admin` test:fast (3/3 files, 25 passed), `@bs/web` test:fast (17/17 files, 163 passed), `@bs/domain` test:heavy (63/63 files, 1190 passed), `@bs/domain` isolation suite (755/755 passed).

## Customers Phase 1 · List, Detail, Import, Delete (2026-10-03)

Spec: `docs/CUSTOMERS-IMPLEMENTATION-PLAN.md` Phase 1 (1A, 1B, 1C) with the ZCode prompt (`docs/prompts/customers-phase1-zcode.md`). Built on `feat/customers-phase-1`; change record `docs/changes/2026-10-03-zcode-customers-phase-1.md`.
- [x] **Phase 1A (Customers list)**: tabs All/Customers/Guests/Blocked; stats strip from the metrics fragment; marketing-state, store-wide tag and location filters; guest/blocked badges; bulk tag/status with skipped-row reporting; filtered CSV export (subscribers-only default). New procedures `customers.stats/tags/setStatus/setTags`.
- [x] **Blocked enforcement**: phone-OTP login and storefront checkout now refuse blocked customers (password login and sessions already did); per-store isolation tested end to end.
- [x] **Metrics fragment rewrite**: per-customer lateral replaced with grouped aggregates after measuring 13.1M buffer hits per list page at 6k customers × 24k orders; identical semantics, 2,448 buffer hits measured.
- [x] **Phase 1B (Detail and edit)**: editable profile (verification-aware email), staff address CRUD, order history, activity timeline, status with blocked behaviour, marketing card with consent history, tags editor, notes timeline in new `customer_notes` table (migration `0029_customers_phase1`, legacy note migrated idempotently); `setMarketingConsent` refuses non-email channels (Phase 0 follow-up).
- [x] **Phase 1C (Import and delete)**: CSV import with dry run, error file, >500-row queue (`customers.import`), consent only when the file says so, existing customers updated on name/tags only; delete hard-deletes without orders and anonymises with orders (sessions destroyed, orders kept).
- [x] **Verification**: typecheck 15/15, lint, build, docs:check, domain fast 238, domain heavy 1,303 (64 files; three documented Windows worker-crash flakes pass alone), web 164, admin 32, isolation 840 (85 new cases). Browser-checked at 1280px and 375px on the local demo store; CSV file upload itself not drivable in the test browser (covered by real-DB tests). Ready for Claude's verification before Phase 2.

## Customers Segments (Stages A and B) — Complete (2026-10-04)

Records: `docs/changes/2026-10-03-zcode-customers-segments-stage-a.md`, `2026-10-04-zcode-customers-segments-stage-b.md`. Migration `0030_customers_segments.sql`. Manual and automatic segments (rule whitelist compiled to SQL), segment list/detail with rich tables, count-refresh job, segment filter and "Add to segment" on Customers, Segments card on customer detail. CI green, merged as PR #23; heavy 1,397 tests at hand-off.

## Settings rebuild Phases 0-8 — merged (2026-10-05)

Plan: `docs/SETTINGS-REBUILD-PLAN.md`, `SETTINGS-REMAINING-PHASES`; records `2026-10-04-zcode-settings-rebuild-phase-0-1.md`, `2026-10-04-antigravity-settings-rebuild-phase-2.md`, `2026-10-04-claude-settings-phase-2-verification.md`.
- [x] Phases 0-1 (PR #25): grouped shell, `/settings` Overview (`settingsOverview.get`), `/settings/store-details`, audit on store settings.
- [x] Phase 2 (PR #29): ADR-020 capability families, `/settings/users`, `/settings/activity`. Verification found and fixed: red typecheck, and `payments.manage` enforced nowhere (now enforced on Razorpay save/clear in route and service; the ADR lists exactly which families are enforced today).
- [x] Phases 3-8 (PR #38, built by Antigravity, verified and fixed by Claude, browser-tested by ZCode and Antigravity): branding, storefront status and domains; checkout, customer accounts, orders and returns; payments catalogue, COD, plan and billing requests; shipping, GST engine, tax classes, credit notes; notifications, policies, DPDP privacy requests; storage view, scheduled maintenance. Migrations `0040` to `0048` (renumbered after `0039_finance`). Records: `docs/changes/2026-10-05-claude-settings-phases-3-8-verification.md`, `2026-10-05-claude-settings-browser-test-fixes.md`, the ZCode and Antigravity test reports; evidence screenshots in `docs/test-evidence/`.
- [x] Everything new ships **off** behind six `settings.*` flags. The owner is offered them with an **Update available** prompt (Update now / Don't update) once `settings.update_offer` is turned on in Super Admin -> Features. Runbook: `docs/runbooks/settings-rollout.md`.
- [x] `store_admin` no longer holds `payments.manage` (migration `0046` repairs existing stores). Abandoned-cart reminders are transactional. Checkout shows one Terms box that also covers order emails.
- [ ] Not done: custom roles (deferred by the owner); a per-store flag override screen (replaced by the owner prompt); Razorpay and Shiprocket (gated, AGENTS rule 14); Playwright e2e for the new store-switcher spec has not been run (CI runs e2e on `main` only); Antigravity's browser proof of the Terms order row (A7, A8) was inconsistent, covered instead by `checkout-terms.int.test.ts`.
- Master verification guide: `docs/SETTINGS-REBUILD-VERIFICATION-HANDOFF.md`.

## Dev speed (PR #22) — merged (2026-10-04)

`pnpm test:heavy:local`, `test:affected`, `gate:quick`, CI docs-only path, lint rule `bs/no-service-call-in-tx` (allows services handed `tx`), db pool idle-error logging, deletion-sweep advisory lock on one connection. Integration found three defects fixed before merge: invalid `ci.yml` (unquoted colons), tooling that reported success when tests never ran on Windows, and one false positive of the new lint rule. Record: `2026-10-04-claude-dev-speed-integration.md`.

## Known open items after this pass (2026-10-04)
- Theme builder merged (PR #30, migrations 0031/0032) on the owner's instruction to release. Verified by typecheck, lint, build and fast and real-database suites; the browser walkthrough was done (or not) by the owner, not by an agent.
- CI e2e only runs on `main`: a PR that renames admin UI labels must grep `e2e/` first (two follow-up fixes were needed after Settings 0-1).
- Windows heavy-suite worker crash `3221226505` remains a local flake (rerun the file alone); CI on Linux is unaffected.
- Finance (merged 2026-10-05, PR #39, ADR-022). **Pending checks, to do later** (owner: not yet scheduled): (1) receipt upload against real Cloudflare R2: it was tested only against a local S3 stand-in that does not verify SigV4 signatures, so signature acceptance and the bucket's CORS rules for a browser PUT are untested; (2) the `store_finance` role in a browser: tested through the API and `finance-roles.int.test.ts` only (sign in as a finance member, check the nav shows Finance only and the Export buttons are hidden). Two other Finance gaps are fixed in open PRs: cancelling a confirmed or paid order restores its stock (PR #41) and Finance/Returns/Pre-orders/Quotes no longer overflow horizontally at 375 px (PR #42). Details: `docs/changes/2026-10-05-claude-finance-verification.md`, ADR-022 "Known gaps".
- COD fee/enable is still saved through the generic `settings.update` (`settings.write`); owner-only treatment is part of Settings Phase 5.

## Design-system overhaul, CI and public repo: what happened and where it stands (2026-10-05 to 2026-10-07)

Handoff summary for anyone (or any agent) picking this up. Plan and acceptance criteria: `docs/DESIGN-SYSTEM-IMPLEMENTATION-GUIDE.md`. Reference for the result: `docs/design-system.md`, `docs/admin-ui-standards.md`. Per-change evidence: `docs/changes/2026-10-05-*` to `2026-10-07-*`. Production was last deployed from `main` at `e029ec2` (all CI jobs green, deploy job succeeded).

**Decisions on record (owner, 2026-10-05):** one design system in `@bs/ui` for Super Admin, Store Admin and customer account/auth (merchant storefront pages stay per-store); Geist + Geist Mono; Mintlify mint `#00d4a4` accent; no pill buttons (6px radius, Mintlify sizes); light/dark/system theme; customer account pages use the store's accent; images stay on local storage until Cloudflare R2 is connected (the existing `/admin/media/request-upload` flow is the seam).

**Delivered and live**
- [x] Part 1 foundation (tokens, Geist, theme provider/toggle, no-flash boot script), Part 2 component kit (shadcn on Base UI, date pickers, image uploader, combobox, command palette, drawer, chart, composed skeletons, `AuthShell`), Part 3 Super Admin (21 pages), Part 5 Store Admin, Part 6 customer account and auth (store accent via `deriveAccent`), Part 7 hardening (lint guards `bs/design-system-guards`), Part 8 (legacy token aliases removed). Plus the Store/Super Admin design sprint (archives, returns archive/restore/delete, settings cards, collapsible rail).
- [x] Theme is scoped: on `apps/web` only account, auth and token pages follow light/dark/system (`apps/web/src/lib/themed-paths.ts`); storefront pages keep their own look. A leak of dark colour-scheme onto storefronts (introduced in Part 1) was found and fixed in Part 6.

**Not done (owner decisions)**
- [ ] **Part 4, the Super Admin "Appearance" manager (colours, fonts, density for all dashboards) is ON HOLD** by the owner ("we will add later"). Nothing of it is built: no table, endpoint, ADR or screen. Keep the semantic token names in `packages/ui/src/styles/tokens.css` because it will edit them. The design is in guide Part 4.

**Known gaps (verified as not done, not claimed)**
- Google sign-in (merged 2026-10-23, PR #109, ADR-038, `docs/GOOGLE-SIGNIN-PLAN.md`) has not been run against a real Google client: Super Admin must save a platform Client ID and Secret and pass the connection test, then walk through admin sign-in, owner signup with Google, and, on a store with a verified custom domain, the Store Admin setup and the customer sign-in. The Store Admin Google card and the customer pages were not seen in a browser. Super Admin members with an authenticator cannot use Google by design. Details: `docs/changes/2026-10-23-claude-google-sign-in.md`.
- Parts 7 and 8 as delivered by the builder did not include: Chrome performance traces, an axe/Lighthouse audit, before/after screenshots, a bundle-size comparison against the old build, a keyboard-only walkthrough. Run these when convenient.
- Native `<select>` remains in the storefront catalog filter (`ProductFilterSort`) and checkout form (storefront and checkout were out of scope). `store-skeleton` is still used by storefront loading files. The `geist` npm dependency in `packages/ui` is unused. Boot-shell colour constants are inline in the two `index.html` files.
- A Dependabot npm security update (`source-map-js`) reported "not possible" until a fixed version is resolvable; review any security PRs Dependabot opens (for example `esbuild`).

**CI, repository and infrastructure (all 2026-10-07)**
- GitHub-hosted jobs stopped starting (account billing block on a private repo). A self-hosted Docker runner was built and proven, then **removed** once the repo went public (hosted runners are free for public repos, and an outside PR must never reach a personal machine). `infra/ci-runner` no longer exists.
- **The repository is public for the development period. Make it private again near launch** (Settings, Change visibility). The current files were scrubbed (server IP, personal email default, local path); old commits still contain them (no history rewrite, by rule). `LICENSE` (all rights reserved; have a lawyer confirm it) and `SECURITY.md` were added. Turned on: secret scanning, push protection, private vulnerability reporting, Dependabot security updates; workflow runs from outside contributors require approval.
- CI test commands run serially on purpose: unit tests `turbo run test:fast -- --no-file-parallelism`, heavy `turbo run test:heavy --concurrency=1 -- --no-file-parallelism` (the platform and db suites share one database). `VITEST_MAX_WORKERS` is ignored by vitest 5; pass flags.
- Dependabot bumps were merged as two reviewed batches (checkout 7, pnpm/action-setup 6, setup-node 7; then docker/setup-buildx-action 4 and docker/metadata-action 6); the nginx bump was dropped by Dependabot (1.29-alpine is current).
- **VPS firewall (Hostinger) applied:** only TCP 22, 80, 443 answer, on IPv4 and IPv6; Coolify's 8000/6001/6002 are closed (details and re-check procedure: `infra/coolify/RUNBOOK.md` section 9). Coolify is served at `https://server.brandsewa.com`. **Owner actions still open:** SSH hardening on the server (key-only, `fail2ban`), an optional Cloudflare-only allowlist for 80/443, a lawyer's review of `LICENSE`, and turning the repo private before launch.

**Lessons that cost time (do not repeat)**
1. A new `admin.*` procedure must be mapped in `packages/domain/test/isolation.int.test.ts` (the generated isolation suite) or the heavy job fails; run that file when adding procedures.
2. The e2e suite (`e2e/*.spec.ts`) runs only in the smoke-test job on pushes to `main`, so UI changes can pass every PR check and still fail there. After changing the sidebar, menus, labels or sign-out, update the specs (sidebar links are grouped, so open the group first; sign-out is inside the user menu; the Taxes field is "Place of supply state").
3. Do not merge a second PR while a `main` run is in progress: the `ci-<ref>` concurrency group cancels the first run, possibly mid-deploy.
4. Hover-opening sidebar groups moved links under the pointer and broke clicks; groups now toggle on click only.
5. Builder change records overstated "gate green" more than once; always re-run typecheck, lint, build, docs:check and the tests yourself.
6. After any deploy, check `https://admin.bcom.si`, `https://bcom.si` and a storefront; a single 503 right after a deploy cleared in under a minute (the web app restarting).

## Public repository follow-ups (2026-10-07)
- Repo is public for the development period; make it private again near launch (Settings, Change visibility). **VPS firewall applied 2026-10-07** (only 22, 80, 443 reachable, IPv4 and IPv6; Coolify ports 8000/6001/6002 closed). **Owner action still open:** SSH hardening on the server (key-only, fail2ban) and optionally a Cloudflare-only allowlist for 80/443; checklist in `infra/coolify/RUNBOOK.md` section 9. Old commits still contain the server IP, a personal email and a local path (no history rewrite by rule). `LICENSE` (all rights reserved) and `SECURITY.md` added; secret scanning, push protection, private vulnerability reporting and Dependabot security updates are on.

## Local machine cleanup (2026-10-06, owner's Windows host; local reference only)
- **Worktrees:** removed all 15 sibling worktrees under `C:\dev` (`bsec-settings*`, `-templates`, `-theme-int`, `-verify-p2`, `-fix-e2e`, `-merge-c1`, `-docs-progress`, `-design-system`, `-antigravity-test`). All were clean and merged into `origin/main`, except `bsec-antigravity-test`: its branch `test/antigravity-settings-browser` still has one unmerged, unpushed commit (`eabc7f1`, browser re-test change record). The branch is kept; only the folder went.
- **Scratch folders:** removed `zcode-p8-test`, `zcode-pg-p8` (native test Postgres), `bsec-int-test`, `bsec-vmm-test`, `bsec;C` and the stray `null` file. Only `C:\dev\bsec` and `C:\dev\docker-backups` (Oct 4 SQL dumps and pgdata tarballs) remain.
- **Branch:** `design/marketing-landing` (merged and live) deleted locally and on origin; the main checkout is back on `main`. A local, uncommitted copy of `DESIGN-SYSTEM-IMPLEMENTATION-GUIDE.md` that differed from the committed one was moved to `C:\dev\DESIGN-SYSTEM-IMPLEMENTATION-GUIDE.local.md`.
- **Docker:** deleted every container, volume, custom network, image and build cache (bsec stacks, plus saywai, ChaiMarket2, ricwell, bsoms, commerce and storify, with no backups taken of those). Docker Desktop now runs in VMM mode; the old WSL2 `docker_data.vhdx` (67 GB) is deleted and the `docker-desktop` and both Podman WSL distros are unregistered. About 126 GB free on C:.
- **Consequence:** the local dev database is gone. A fresh `docker compose` start creates an empty one; restore from `docker-backups` if the old data is needed.

## Returns & Exchanges (Manual Review & Portal) — Complete (2026-10-02)

Spec: `docs/ORDERS-RETURNS-PLAN.md`. Built on `feat/orders-returns`.
- [x] **Database & Migrations**: Expand migration `0023_returns.sql` adding resolution columns (`requestedResolution`, `customerComment`, `exchangeRequest`, `decisionMessage`, `instructionsSentAt`, `refundMethod`, `refundReference`, `refundAmount`, `refundedAt`, `exchangeNote`, `exchangeOrderId`) to `returns`, `returnable` boolean to `products`, nullable `intentId` + `method` + `reference` to `refunds`, and `returnSettings` JSONB to `storeSettings`.
- [x] **Domain Services**: State machine updated with `cancelled`, `pick_up`, `replace` transitions; manual lifecycle enhanced with return window validation, non-returnable product checks, restock inventory updates, manual refund recording for COD/offline orders, and audit logs; S3 presigned photo upload service; admin returns stats, list, and detail queries.
- [x] **Contracts & API Endpoints**: Admin contracts for `returns.stats`, `returns.list`, `returns.get`, `returns.act`, `returnSettings.get`, `returnSettings.update`; Storefront API endpoints for return request, photo upload, finalize, and customer cancellation.
- [x] **Store Admin Workbench & Settings**: Rebuilt `/returns` workbench with 4 KPI cards, status tabs, search & filters, CSV export, slide-out detail sheet with photo proof gallery and item breakdown, and action dialogs (approve, reject, mark picked up, receive with restock, refund, replace, close case); New `/settings/returns` page with unsaved guard, policy controls, customizable return reasons with photo requirements, and policy copy editors.
- [x] **Storefront Portal**: Enriched guest return portal on `/o/[token]` with reason selection, exchange preferences, customer comments, photo uploads, store instructions for approved returns, and self-service cancellation.
- [x] **Verification**: `pnpm typecheck` (15/15 passed), `pnpm lint` (15/15 passed), `pnpm --filter @bs/domain test:fast` (205 passed), `pnpm docs:check` (ok), `pnpm build` (6/6 passed).

## Quotes (Lean, industry-standard model) — Complete (2026-10-02)

Spec: `docs/ORDERS-QUOTES-PLAN.md`. Built on `feat/orders-quotes`.
- [x] **Database & Migrations**: Expand-only migration `0022_quotes.sql` adding `price_on_request boolean not null default false` to `products`; new tenant table `quote_requests` with sequential gapless numbering `QT-00001` via `number_sequences`, product/variant snapshots, status machine (`new`, `quoted`, `accepted`, `lost`, `expired`), composite FKs, and RLS (`forceRlsSql`).
- [x] **Storefront & Protection**: `addToCart` and `placeOrder` reject `price_on_request` variants; product cards and details show "Price on request" badge and accessible "Request a quote" modal dialog; public submission rate-limited by IP and email with client price override prevention.
- [x] **Admin Workbench & Management**: Dedicated Quotes workbench at `/quotes` with 5 KPI cards (Needs reply, Quote sent, Expired, Accepted, Total quotes value), tabs, search, filter chips, DataTable, CSV export, and detail `Sheet` with notes, status transition controls (Mark lost, Reopen, Delete), and "Create quote order" button.
- [x] **Order Conversion & Sweep**: Admin `/orders/new` prefilling customer, variant, price override from `quoteId`; linking quote creates pending order, sets `valid_until` (default 7 days); daily sweep / `runQuoteExpirySweep` cancels unconfirmed pending orders on expiry and releases reserved stock.
- [x] **Verification**: Real Postgres integration suite (`packages/domain/test/quotes.int.test.ts`, 8/8 passed), `pnpm typecheck` (15/15 passed), `pnpm lint` (15/15 passed), `pnpm build` (all passed), `pnpm docs:check` (ok).

## All Orders Phase 2 (Create Order Parity D1-D7) — Complete (2026-10-02)

Spec: `docs/ORDERS-ALL-ORDERS-PLAN.md` §4.2. Built on `feat/orders-phase2`.
- [x] **Database & Migrations**: Migration `0021_order_tags.sql` adding `tags text[]` with GIN index on `orders`.
- [x] **Contracts & API**: Added `admin.customers.create`, `admin.orders.estimateDraft`, updated `admin.orders.createDraft` with D1-D7 fields (discounts, overrides, shipping methods, payment outcome, tags), tag filtering in `admin.orders.list`.
- [x] **Domain Services**: Handled D1 GST Tax calculation (CGST+SGST or IGST based on store and shipping state), D2 Shipping override (capped at ₹10,000 with mandatory reason), D3 Manual discounts & line price overrides with mandatory audit reasons, D4 Payment choice ("Payment received", "Payment pending", "Cash on delivery") with customer spend updates and inventory commitment, D5 Order tags, D6 Customer picker & inline customer creation with default address, D7 Inventory reservations with shortage rejection.
- [x] **Admin UI**: Overhauled `/orders/new` (`apps/admin/src/routes/_store/orders_.new.tsx`) with customer selector/create dialog, item search/stock check, inline price override, order discount, shipping rate calculator/override, payment terms radio group, internal notes, tags, and sticky live summary.
- [x] **Verification**: Real Postgres integration suite (`packages/domain/test/order-phase2.int.test.ts`, 9/9 passed), full fast suite (26 files, 205 passed), `pnpm typecheck` (15/15 passed), `pnpm lint` (15/15 passed), `pnpm build` (all passed), `pnpm docs:check` (ok).

## Pre-orders (Simple "ships on" model) — Complete (2026-10-02)

Spec: `docs/ORDERS-PREORDERS-PLAN.md`. Built on `feat/preorders-simple`.
- [x] **Database & Migrations**: Expand-only migration `0020_preorders.sql` adding `preorder_enabled`, `preorder_ships_on`, `preorder_message` to `variants`; `ships_on` (with partial index) and `preorder_released_at` to `orders`; `ships_on` to `order_items`.
- [x] **Checkout & Pricing**: Pre-orders sellable at 0 stock at regular price; no inventory reservation before goods received; snapshot `ships_on` on items and order (latest date); mixed-cart notice.
- [x] **Order Lifecycle & Hold**: Pre-order hold prevents advancing fulfillment to `shipped` before promised dispatch date unless released early via `releasePreorderNow`. Audited and recorded on order timeline.
- [x] **Admin Workbench & Management**: Dedicated Pre-orders route `/preorders` with 5 views (All, Waiting, Ready to ship, Shipped, Cancelled), 4 KPI cards, batch ship-date rescheduling (`changePreorderShipDate`), and early release. Products cell displays pre-order pill tags.
- [x] **Background Jobs & Sweeps**: Daily sweep (`runPreorderReminderSweep`) at 06:00 sending idempotent 2-day reminder emails; ship-date change notifications via `order.preorder_date_changed`.
- [x] **Verification**: Real Postgres integration suite (`packages/domain/test/preorders.int.test.ts`, 7/7 passed), `pnpm typecheck` (15/15 passed), `pnpm lint` (15/15 passed), `pnpm build` (all passed), `pnpm docs:check` (ok).

## M10 · Visual theme system (Puck) — shipped to production 2026-10-01

Design and rationale: [`docs/adr/018-visual-theme-editor.md`](docs/adr/018-visual-theme-editor.md) (extends ADR-009 and ADR-010). Shipped in `5644b6c` (feature commit `f469208` + merge of main). CI green end to end; production health checked (web, platform, admin on `5644b6c`).

### Done and verified
- [x] **Platform themes**: `theme_templates` now has a draft and a published snapshot (+ description, features). Staff create, edit in Puck, publish and hide themes in the super admin (Themes). Audited (`theme_template.*`), role `platform_admin` or higher.
- [x] **Launch theme** "Essential Commerce" seeded by migration `0015` (a test keeps the JSON in sync with `launch-template.ts`).
- [x] **Store library and activation**: store admin Themes (preview with the store's own products, activate, "newer version available" notice). Activation copies tokens and pages into the store's own rows; templates are never edited by stores; re-activating adds a page version, so the previous design can be rolled back.
- [x] **Visual editor** (`/online-store/editor/$pageId`, "Design visually" on Pages): drag and drop, nested layout blocks, live store data in the canvas, mobile/tablet/desktop viewports, save draft, publish. Lazy-loaded chunk (about 126 KB gzip); the storefront never ships Puck.
- [x] **Blocks** (`@bs/blocks`): Section, Container, Grid, FlexRow/Column, Spacer, Divider, Heading, Text, Image, Video, Button, Icon, Link, CallToAction, plus upgraded ProductCarousel/ProductGrid/Testimonials and the 12 existing blocks. Recursive validation (depth 6, 300 blocks), enumerated props only, safe links and video hosts, own stylesheet driven by `--bs-*` brand tokens.
- [x] **Storefront**: `renderBlockTree` with server-resolved products/collections/media in the same `"use cache"` scope as the page; non-home pages now invalidate `page:<slug>` on publish and rollback.
- [x] **Tests**: blocks (78), editor config (7), domain integration (themes, isolation incl. the new procedures), platform audit/RBAC/read guards extended for the new procedures.
- [x] **End-to-end run** on a real stack (Postgres, web, admin, platform, super admin). Bugs found and fixed: tsx JSX runtime, primary-foreground contrast, RichText `content` colliding with the layout slot (silent data loss), placeholder ids failing branding/theme output validation, legacy hero button props, editor reset after save.
- [x] Production verified by the owner after deploy ("working well").

### Theme builder follow-up (2026-10-01)
- Super admin: **Themes -> New theme** (name, industry, description, optional copy of another theme) opens a builder with tabs: Theme settings (colours, fonts, corners, buttons, live preview), Home page, Collection page, Product page, Header, Footer. Save draft / Publish theme in the top bar; theme details editable from the list.
- Store admin: Themes screen has a Customise panel (Theme settings + one editor per page); library preview shows each theme with its own settings across home/collection/product.
- Storefront renders the theme's header, footer, product and collection layouts and applies its tokens; stores without them keep the built-in layouts and Branding look. See ADR-018 update.
- Verified in the browser: create -> style -> edit header -> publish -> store sees it -> activate -> storefront (home, product, collection) -> store edits settings (platform copy and other stores untouched) -> platform republish shows "Newer version available".
- Errors found while testing, and fixed:
  - Storefront ignored theme tokens entirely (layout passed `null`) and the launch theme used a different token shape (`typography`/`shape`) than the reader (`fonts`/`radius`): one canonical shape now, legacy shape still read; theme tokens apply once a store opts in (`source: "theme"`).
  - Pill corners turned product images and cards into circles: pill now applies to buttons only; cards cap at 1.25rem.
  - `--font-heading`/`--font-body` briefly gained fallbacks and broke two web tests that rely on the bare-name contract: bare names restored, blocks use the new `--bs-font-*` variables.
  - Super admin editor lint (refs read during render) and a status label stuck on "hidden from stores" after publishing: pages moved to state, status updates on publish.
  - Preview and editor canvases showed "Your store" instead of the real name: store name passed through.
  - Store library said customisations are "never overwritten" although re-applying replaces settings and layouts: copy corrected.
  - Header/footer/product/collection layouts would have been reachable at `/pages/template-*`: excluded from public page lookup and from the Pages list.
- Deploy bug found in production: the Super Admin still showed the old Themes page after the theme-builder deploy because CI's `APP_UUIDS` list (apps Coolify redeploys) did not include `bsec-superadmin`: its image was built every push but never pulled. Added `mvpbrx2k9jp3q1invu8ayk48` to the list, the RUNBOOK table and DEPLOYMENT.md.
- CI e2e fixes after the admin redesign: product/order lookups matched twice (table + card) and the order filters became tabs; also raised flaky 15s/20s unit-test timeouts (cold route imports on busy runners).
- Test-run notes: running all platform/domain integration suites in parallel against one reused Postgres container fails with "already exists" (schema/table collisions); run them with `--no-file-parallelism` (platform: 68 pass). One admin routes test times out only when the machine is busy; it passes alone.
- Not done: merging a platform update into a store's customisations (re-applying replaces), other page types (cart, blog, search), theme preview thumbnails.

### Known gaps / next
- [ ] Storefront-hosted draft preview (only the in-editor preview exists; the "Preview on store" button is not wired).
- [ ] Merge a newer platform theme into stores that already customised it (version is tracked; today they only see the notice).
- [ ] Page types beyond home and custom pages (collection / product templates); the super admin editor edits only a theme's `home` page; no multi-page switcher in the store editor.
- [ ] Theme tokens vs brand settings: a store's brand colours win over the theme's tokens.
- [ ] Newsletter block form is not wired to the subscribe endpoint.
- [ ] Media: needs `R2_PUBLIC_URL` (or `CF_IMAGES_DELIVERY_URL`) on the web service for block images.
- [ ] Cache: `revalidateTag(..., "max")` serves one stale load after publish; consider `{ expire: 0 }` for page and theme tags.
- [ ] Super admin in `vite dev` renders blank for signed-in users (React `removeChild` error); the production build works. Pre-existing, not investigated.
- [ ] Next dev warning: homepage `generateMetadata` reads uncached data (pre-existing).
- [ ] More themes and widgets (Phase 2): FAQ/brand-logo/social blocks, advanced styling, theme versioning and upgrade flow.

## Current milestone: M0 · Platform boots

## Status at 2026-10-01

Live at **bcom.si** (web), **admin.bcom.si**, **platform.bcom.si**, **superadmin.bcom.si**, **media.bcom.si** (R2 images). Production runs `main`; every push passes CI (typecheck, lint, build, unit, heavy integration on real Postgres 18, ephemeral staging smoke test incl. admin + Super Admin Playwright e2e) before the Coolify deploy. First real store: **Taste of Hills** (`tasteofhills.bcom.si`), created through Super Admin.

Test counts at this date: domain 930, db 41, platform 63, web 121, admin 23 (isolation suite 525 of the domain total).

| Milestone | State | Notes |
|---|---|---|
| M0 Platform boots | Done, with open infra items | see "Open infra items" |
| M1 Tenant isolation | Done | isolation suite green; customer sessions (ADR-012) not implemented |
| M2 Catalog | Done, gaps | CSV import/export UI disabled; no Cloudflare Images re-encode; no stock field on product create |
| M3 Storefront | Done, gaps | no SEO settings page, no CSP header, missing pages return 200 not 404 |
| M4 Payments | **COD done, online payment not built** | real Razorpay order creation missing (online option hidden); customer `/account` built (orders, addresses, profile) but sign-in codes cannot be delivered in production until an SMS/email provider is set up |
| M5 Fulfillment | Manual flow done, courier not | Orders can be confirmed, shipped, delivered (COD collected) by hand; returns work end to end (shopper request, admin Returns page, restock, refund record). Shiprocket never called; invoices have no PDF. Not yet verified live |
| M6 Store #1 live | Partly | a real store exists; no real order history or 2-week run; restore drill at real volume not done |
| M7 Hardening | Docs only | load / noisy-neighbour / capacity numbers deferred until after M9 (decision 2026-09-29) |
| M8 Self-service SaaS | Built, **signup unreachable until the marketing-page fix deploys** | custom domains and merchant billing coded but never run live |
| M9 SaaS launch | Done and verified live | ADR for M9 decisions still to write; GST doc pending chartered-accountant review |
| M10 Theme editor (Puck) | Merged by a separate session | see ADR-018 for its known gaps |

### Verified live, this week
- **Super Admin** (2026-09-30): sign-in with password + authenticator, store creation, support session start, suspend/restore, audit log; Playwright superadmin spec 5/5 in CI.
- **Store provisioning** through Super Admin: Taste of Hills created; owner invite link works.
- **Wildcard store routing** (`*.bcom.si` → bsec-web) via manual Traefik labels; see DEPLOYMENT.md "Wildcard store routing".
- **Storefront modes**: new stores start `coming_soon`; Settings → Storefront switches to live (tests + live).
- **Catalog to order, COD**: product page, add to cart, cart, checkout with the store's own shipping rates, COD order placed, thank-you page with the real order number, order visible in admin, stock reserved, cancel releases stock and voids the payment. Placed and cancelled two test orders (ORD-00001/2) on the live store.
- **Inventory**: variants that never had stock are listed so first stock can be added; product page shows stock.
- **Product images**: upload from the product page to R2 (`bsec-media`), served from `media.bcom.si`, shown in admin, home grid, product page, cart and checkout. Tested with a real upload.

### Bugs found by driving the app and fixed this week
Cached "not found" never cleared after a draft product was published; Add to Cart sent an invented cart token (every add failed); checkout showed hardcoded shipping so the page said ₹150 and the order was ₹199; a "free above ₹999" rate looked free for every cart and the flat rate always won; cancelling an order left stock reserved and COD payment "pending"; inventory page hid never-stocked variants; demo blog articles and keyboard-store copy shown on every store; online payment option created a fake Razorpay order.

### Known gaps, by area (nothing below is built unless stated)
- **Payments / shipping (deferred by decision, needs provider keys):** real Razorpay checkout and webhooks end to end; Shiprocket labels, AWB, tracking, RTO; merchant billing via Razorpay Subscriptions.
- **Customer side:** built 2026-10-01, not yet verified live: `/account` (orders, order detail, addresses, profile), `/address/{token}`, `/unsubscribe/{token}`. Still missing: `/pay/{token}` (needs Razorpay), account wishlist and data export, reviews. No email links to `/unsubscribe` or `/address` yet (token minting is ready: `mintUnsubscribeToken`, `mintAddressUpdateToken`).
- **Messaging:** transactional emails send only placeholder text (`Template: X. Subject: Y`); no HTML templates; Resend key not configured.
- **Returns and invoices:** returns built (7-day window after delivery; COD refunds are recorded, the merchant sends the money by hand; online refunds wait for Razorpay); the return emails are not sent yet; GST invoice has no PDF; GST scope awaits CA review.
- **Store admin screens missing:** Abandoned checkouts, Shipments, Reviews, Analytics, merchant Features, Domains, SEO, Checkout, Notifications, Policies, Plan and billing, Activity log, Data export, Danger zone, Blog, Announcement bar, Redirects, Files. Orders, Customers and Products now export real CSV files; Products Import is still disabled.
- **Custom domains:** backend and Cloudflare for SaaS provider coded (needs `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID`, the `stores.bcom.si` CNAME target); admin Domains page built; sweep job and register-on-retry added 2026-10-19; never run live (owner setup in DEPLOYMENT.md).
- **Security checklist items not verified:** Content-Security-Policy on the storefront; CSRF on mutations; rate limiting at Cloudflare.
- **Platform:** invite links for owners/staff are shown once, not emailed; host-to-store cache means a suspend can take up to 60 s to reach the public storefront; media deletion from R2 on store deletion needs the `R2_*` keys on bsec-platform.

### Added 2026-10-01 (second pass), pushed to main, not yet verified live
- **Order lifecycle by hand:** admin can confirm, mark shipped, mark delivered (COD recorded as collected); stock moves from reserved to sold on confirm. Domain: `orders/manual-lifecycle.ts`.
- **Returns:** shopper request form on `/o/{token}` (7-day window, per-item quantity limits), admin Returns page (approve/reject, picked up, received with restock, refund record, close). COD refunds are recorded only; the merchant pays the shopper.
- **Customer pages** (subagent, reviewed and merged): `/unsubscribe`, `/address`, `/account`. The old customer login token was unsigned and forgeable; it is now a server-side session (`customer_sessions`, hashed token, httpOnly cookie). OTP codes are no longer returned in HTTP responses (logged server-side in development only). Guest orders appear in the account when the phone is OTP-verified.
- **Admin redesign and themes** (other session) merged; CSV export comes from that redesign.
- **Tests:** real-database tests for the lifecycle, returns and customer pages; the admin-procedure isolation suite covers the new procedures (535 cases). Under full parallel `pnpm test` the platform and admin suites can time out from database contention; they pass when run one package at a time.
- **Still open after this:** admin Domains page and custom domains, SEO settings, CSP header and CSRF review, 404 status for missing pages, return/refund emails, invoice PDF, product-create stock field, Products Import, ADR for M9. Razorpay, Shiprocket and Resend stay deferred.

### Open infra items
- Sentry is live (2026-11-25, see below). Still open: uptime monitors, the Better Stack log drain, instrumenting the storefront browser, source maps for the SPAs.
- Point-in-time recovery (pgBackRest/WAL) is **live since 2026-11-25** (RPO about a minute, see `infra/backups/PGBACKREST.md`). Done since: the first scheduled backup ran (2026-11-26), "WAL archiving is live" is switched on in Super Admin > Backups and the baseline drill is recorded, Coolify emails failures and server alerts including disk usage (2026-11-26). Done 2026-11-26: a point-in-time restore drill from the real R2 repository passed (3 minutes to usable) using a new read-only token. Still open: the weekly copy to a second Cloudflare account, a rehearsal of `infra/runbooks/REBUILD.md` on a throwaway VPS, two-factor authentication on the Coolify account, and measuring real WAL growth after a week.
- GitHub `production` environment has no required-reviewer gate (needs a paid plan).
- Coolify's own healthcheck fails on this host; apps are verified through their `/health` endpoints instead.
- `bsec-superadmin` GHCR package is private (Coolify uses a server-side `docker login`); other packages are public.
- bsec-web uses manually managed Traefik labels for the wildcard route: editing its domains in Coolify does not regenerate them.
- Load, noisy-neighbour and capacity tests, second restore drill, security penetration test: deferred.

### Decisions on record
- Production database (owner, 2027-01-02): hand edits only as a last resort, with the owner's yes for each statement and a backup first (`AGENTS.md` section 9, rule 13).
- Work tracking (owner, 2027-01-02): Agent Hub replaces Notion. The repository stays the master for technical documents; the hub holds copies.
- Merchant design (owner, 2026-12-25, ADR-071): `docs/MERCHANT-DESIGN-SYSTEM.md` is the standing style for all merchant admin and sign-in UI; Super Admin is next.
- Quality audit (owner, 2026-12-25): every new feature or major update is tested by an agent other than the builder, which changes no code (`docs/QA-WORKFLOW.md`, Agent Hub `BQA`). The auditor can be any agent; today Antigravity.
- Mobile app (owner, 2026-12-13): Android only for now; the native iPhone app is parked (`docs/MOBILE-APP.md` section 9).
- Razorpay, Shiprocket and Resend keys, Sentry and uptime accounts: set up at the very end (2026-09-29).
- Payment gateways (owner, 2026-10-08): Razorpay and Stripe only, test mode only. Super Admin enables a gateway for the platform and separately allows live mode; each store then connects its own keys and activates it (`docs/ADMIN-IMPROVEMENTS-PLAN.md` 6.4). PayPal, shipping, live keys and online checkout wiring are still deferred.
- Multi-market (owner, 2026-10-28, `docs/MULTIMARKET-PLAN.md`, ADR-040): PayPal joins Razorpay and Stripe (sandbox only; Brand Sewa billing of global merchants by PayPal in USD, Indian merchants stay on Razorpay in INR); manual exchange rates; merchant-entered taxes; duties not collected; subfolder markets only; market limits are extra markets on top of the base (Starter 1, Growth 2, Enterprise 5); merchant is seller of record and uses their own gateway accounts; first pilot is the Indian store selling abroad; built and verified one phase at a time.
- Multi-market answers (owner, 2026-10-28): sandbox first for PayPal; plan limits count extra markets on top of the base; Brand Sewa prices INR for India (Razorpay) and USD for global merchants (PayPal, USD only); first pilot is the Indian store selling abroad; push and merge once at the end.
- SMS and WhatsApp (owner, 2026-10-08): Zoho CPaaS, configured but not enrolled.
- Hardening and load testing: after all phases are built (2026-09-29).
- Shipping rates are per store, never hardcoded.
- Delhivery (owner, 2026-12-22, `docs/DELHIVERY-PLAN.md`): courier app work is allowed in **test mode only** (`AGENTS.md` rule 14). Live tokens and the live host need a new decision. Shiprocket stays untouched.
- Delhivery live (owner, 2026-12-22): a per-store Test/Live switch is allowed, accepting that live bookings can cost real money. Replaces the "test mode only" line above.
- No legacy dataset to migrate: store #1 is the platform's own first tenant (PLAN §16 does not apply).
- Web platform (owner, 2026-12-01, `docs/MODERN-WEB-PLAN.md`): **browser support** follows Baseline (widely available features freely; newer only with feature detection and a small fallback; no polyfill packages), now in `AGENTS.md` section 3. The storefront **Content-Security-Policy is enforced, nonce-based and strict** even though pages render per request (ADR-052); Trusted Types stays report-only. The phone menu follows the Modern Web Guidance swipeable drawer (whole page dimmed while open).

---

# History: M0 · Platform boots (detail)

## M0 · Platform boots

**Plan exit criterion:** push to main deploys web, platform, admin and worker to staging then production; a migration runs; a backup is restored into a scratch database.
**Status:** code-side scaffold done and verified locally (2026-09-28). **M0 is not done yet**: the infra items below need the VPSs, the GitHub repo push, and accounts.

### Repo and tooling
- [x] Turborepo + pnpm workspace, Node 24.15, TypeScript 6.0.3 strict, exact version pins. `pnpm install` is clean.
- [x] apps: `web`, `platform`, `admin`, `worker`. packages: `db`, `contracts`, `domain`, `auth`, `ui`, `config`.
- [x] `pnpm typecheck` passes for all 10 packages.
- [x] `pnpm lint` passes for all 10 packages.
- [x] `pnpm test` passes: 36 tests, including the PG 18 integration suite via Testcontainers.
- [x] `pnpm build` passes (web, admin, platform, worker, db bundles).
- [x] Lint rule: `@bs/db` and DB drivers banned outside db/domain. Probe file in apps/web fails with `no-restricted-imports`.
- [x] Lint rule: tenant-prefixed cache tags (`bs/tenant-cache-tag`). RuleTester suite passes, and the probe `cacheTag("products")` fails.
- [x] Lint rule: skeleton on every route (`bs/route-pending`: `pendingComponent` for admin, `loading.tsx` for web). RuleTester suite passes, and the current routes pass it.
- [x] ADR-001 … ADR-010 written (`docs/adr/`).

### Database
- [x] Roles `app_owner` / `app_rw` (NOBYPASSRLS) / `app_platform` (BYPASSRLS), idempotent bootstrap. Verified by roles.int.test and by the compose `migrate` log `roles ok`.
- [x] Drizzle migrations run only as `app_owner` (the script refuses other roles). Tables are owned by app_owner, and app_rw can do DML but no DDL. Verified by integration test.
- [x] Extensions `citext` and `pg_trgm` installed by migration as app_owner (no superuser needed).
- [x] pg-boss schema and queues created at migrate time. Worker runs `migrate:false` as app_rw. Compose log shows the `system.ping` round trip.
- [x] `tenantTable()` stub: `tenant_id`, ENABLE RLS, nullif policy on USING and WITH CHECK, plus `forceRlsSql()`. Unit-tested.
- [x] FORCE RLS + nullif proven on PG 18:
  - the owner sees 0 rows;
  - a pooled connection after SET LOCAL returns 0 rows, not an error;
  - a cross-tenant insert is rejected;
  - BYPASSRLS reads everything.

  Verified by roles.int.test.
- [x] Expand/contract rule documented (`docs/migrations.md`).

### Design system (packages/ui, M0 scope)
- [x] Tokens with Supabase-pattern names and our emerald hue; light default plus dark; Tailwind 4 `@theme` mapping. Apache-2.0 NOTICE included.
- [x] PageContainer, PageBreadcrumbs, PageHeader, PageSection (per-section Suspense), and the Sidebar/AppShell with a mobile drawer.
- [x] Button (loading state), Input, Select, Dialog, Sheet, Table, Form (RHF + FormItemLayout), EmptyState, Toast (Sonner).
- [x] Skeleton, TableSkeleton, FormSkeleton, MetricCardSkeleton, DetailSkeleton; reduced-motion safe; aria-hidden.
- [x] Route template: router defaults `pendingMs 150` / `pendingMinMs 300` and preload on intent, `pendingComponent` on every route, and a static skeleton in `index.html`.
  - Browser: the TableSkeleton rendered during navigation to /orders.
- [x] Mobile: 40 px touch targets, drawer nav, no horizontal overflow at 375 px. Checked in the browser.
- [ ] Storefront `loading.tsx` present on `/`; the per-store theme tokens come in M2/M3. Needs a Playwright throttled-network screenshot check (plan §12 enforcement), which isn't set up yet.

### Containers and local stack
- [x] Dockerfiles: web (Next standalone), platform + worker (single-file esbuild bundles), admin (nginx-unprivileged), migrate (one-shot). All non-root with HEALTHCHECK.
- [x] `docker compose up --build`: postgres 18 → migrate (exit 0) → web, platform, worker, admin all **healthy**.
  - Checked `/api/health`, `/api/system/health` (OpenAPI), `/api/rpc/system/health`, platform `/health` + `/system/health`, worker `/health`, admin `/health` + SPA deep link.
  - `pg_stat_activity` shows web/worker as `app_rw` and platform as `app_platform`.
- [x] `x-request-id` on every API response. pino JSON logs carry `request_id` (`tenant_id` field present, null until M1).
- [x] APP_VERSION build arg flows into `/health`.

### CI/CD and infra
- [x] GitHub Actions `ci.yml` runs green on `github.com/Brandsewa/bsec` (main).
- [x] Images pushed to GHCR: `ghcr.io/brandsewa/bsec-{web,platform,worker,admin,migrate}`, all set **public** (anonymous `docker pull` verified) so Coolify needs no registry credentials.
- [x] Coolify project **Bs Commerce Platform** created on the existing Brand Sewa VPS (shared with the other 4 projects for now), with a `production` environment.
- [x] `bsec-postgres` (Postgres 18) resource running, internal-only (no public port), database `bsec`.
- [x] Roles bootstrapped for real: `app_owner` / `app_rw` / `app_platform` created via the `bsec-migrate` Docker Image resource's one-shot `deploy.js` entrypoint (bootstrap + migrate in one image, driven entirely through Coolify's UI — no shell/terminal access used for secrets). Verified via container logs (`roles ok` / `migrations ok`) and confirmed live through every app's `/health`.
- [x] Four long-running resources created and deployed as Docker Image resources on `:main`: `bsec-web` (3000), `bsec-platform` (4000), `bsec-worker` (4100), `bsec-admin` (8080, nginx). Each has its own DB credentials only (`app_rw` for web/worker, `app_platform` for platform only).
- [x] **End-to-end verified live** (not just locally) via the auto-generated sslip.io URLs:
  - web `/api/health` → `db.ok:true`, role `app_rw`; storefront `/` → 200.
  - platform `/health` → `db.ok:true`, role `app_platform`.
  - worker logs show it connected, started, and processed the `system.ping` job.
  - admin `/health` → 200; SPA and a deep link (`/orders`) both → 200.
- [x] Domain: `bcom.si` + `www.bcom.si` → `bsec-web`, `admin.bcom.si` → `bsec-admin`, `platform.bcom.si` → `bsec-platform`. All three live behind Cloudflare (proxied, SSL/TLS mode "Full"), DNS managed in the user's Cloudflare account. **Caught and fixed a bug in my own setup**: when I first added the admin/platform domains through Coolify's "Add Domain" dialog, the field already had a value pre-filled (autocomplete or a stale value from a prior attempt) and my typed text got appended instead of replacing it, silently saving the domain as the literal string `admin.bcom.siadmin.bcom.si` — this is what caused a 503 ("no available server", Traefik had no router for the real hostname) that the user caught from a screenshot. Fixed by removing the bad entries and re-adding clean ones (`admin.bcom.si`, `platform.bcom.si`), redeploying each app, confirmed working (200, correct `service`/`db.role` in the health payload) end to end through Cloudflare on all three. Also removed the auto-added `www.admin.bcom.si` / `www.platform.bcom.si` entries — not needed for admin/API subdomains, only the storefront needs a www variant. **Lesson:** always verify a freshly-typed value in this Coolify UI by reloading and re-reading it, not just by what was typed — autocomplete/stale-value collisions are real here. During this cleanup I also accidentally removed `bsec-platform`'s auto-generated `sslip.io` fallback domain (clicked a stale element reference after a re-render) — low-impact, it was only a diagnostic convenience, not something anything depends on, but noting it here since it was never explicitly called out at the time.
- [ ] `platform.bcom.si` is publicly reachable with no auth in front of it yet (M1 will add platform_staff auth at the app layer; Cloudflare Access could restrict it sooner — not set up).
- [x] Cloudflare R2 for offsite backups — set up and verified end-to-end; see the Backups item below.
- [x] Staging, as a CI-based ephemeral stack instead of a persistent VPS (decided 2026-09-29, cost/simplicity). `ci.yml`'s `staging-smoke-test` runs `docker-compose.staging.yml` with the just-pushed `sha-<sha>` GHCR images and per-run random secrets, asserts migrate exit 0 and `/health` (`status`, `db.ok`, `db.role`) on web/platform/worker/admin, then `down -v` under `if: always()`; `deploy-production` needs it. **Verified**: green run 36536841168 (commit 128d86a), staging job 39s, all health checks passed with correct roles, teardown removed all containers/volume/network, production deployed after. Still TODO: COD order smoke test for M5's exit criterion. See RUNBOOK section 0.
- [x] Admin/platform domains: `admin.bcom.si` and `platform.bcom.si` (+ auto-added `www.` variants) configured on `bsec-admin` / `bsec-platform` in Coolify and both resources redeployed. **Blocked on DNS**: neither subdomain has an A record yet (`nslookup` confirms NXDOMAIN) — I don't have registrar/Cloudflare access to add one. **Action needed:** add `A admin.bcom.si → <VPS IP, kept out of the public repo>` and `A platform.bcom.si → <VPS IP, kept out of the public repo>` (same IP as the working `bcom.si` record) at whatever DNS provider manages bcom.si; SSL will then issue automatically on Coolify's next check. Also worth deciding before real use: per PLAN §14, `platform.*` should sit behind Cloudflare Access (or at least not be publicly reachable) since it's the BYPASSRLS admin API — right now it's just a public HTTPS domain like any other once DNS resolves.
- [x] Production deploy wired for real: `ci.yml`'s `deploy-production` job calls Coolify's `POST /api/v1/deploy` with a Coolify API token (Keys & Tokens → API Tokens, permission scope **Deploy** only, 1-year expiry — rotate before it expires) stored as the `COOLIFY_TOKEN` secret on the GitHub `production` environment. Deploys `bsec-migrate` first, sleeps 45s (no read-scope to poll status — deploy-only token), then redeploys the four app resources in one call (Coolify accepts comma-separated UUIDs). **Verified against the real API**: manually triggered a deploy of all 5 resources via `curl` before wiring CI, confirmed each redeployed and stayed healthy. The `deploy-staging` job was removed (see above) rather than left as a no-op.
- [ ] GitHub `production` environment has **no required-reviewers gate** — attempted to set one via API, got `422`: "Please ensure the billing plan supports the required reviewers protection rule." Private repos need a paid GitHub plan (Team/Enterprise, or a public repo) for this feature. Until upgraded (or the repo is made public), the "manual approval" in `ci.yml`'s comment is aspirational only — every push to `main` that passes CI deploys straight to production automatically.
- [x] Database backups: **Coolify's native scheduled backup** set up on `bsec-postgres` instead of pgBackRest (simpler, no VPS shell access needed, and Coolify already had the feature built in) — daily `pg_dump` of the `bsec` database at 02:30 UTC (cron `30 2 * * *`), local retention 14 backups / 14 days / 5 GB cap. **Verified for real**: ran "Back Up Now", produced a 45 KB dump, listed under Executions as `Success`, stored at `/data/coolify/backups/...` on the VPS.
- [x] Offsite backups to Cloudflare R2. Created bucket `bsec-backups` (Standard class, Asia-Pacific) and a scoped Account API Token ("R2 Account Token Backups", Object Read & Write, limited to that one bucket — same pattern as the existing per-project tokens). Added it in Coolify as an S3 Storage destination (`bsec-backups-r2`, endpoint `https://7a0533854a8ded58696db809f403f26c.r2.cloudflarestorage.com`, region `auto`) — shows **Connected** after Validate Connection. Attached it to `bsec-postgres`'s existing backup schedule (S3 storage + "Keep local backup", so local disk still has a copy too). **Verified for real**: ran "Back Up Now", the execution shows `Success` with both `Local Available` and `S3 Available`, and the Cloudflare R2 dashboard shows real objects under `bsec-backups/data/` with non-zero Class A/B operations.
- [x] Backup restored into a scratch database, with RPO/RTO logged (2026-09-28). Ran through Coolify's browser Terminal into the `bsec-postgres` container (no raw VPS SSH used): took a fresh `pg_dump -Fc` of `bsec` (54.6 KB, sub-second), created a scratch database `bsec_restore_drill`, ran `pg_restore` into it, verified it came back structurally correct (13 tables restored across `public` + `pgboss` schemas, matching the source), then dropped the scratch database and removed the temp dump file. **RPO:** effectively 0 for this drill since the dump was taken fresh immediately before restoring (the real, scheduled RPO is ≤24h per the daily cron — see the pgBackRest note below for why that's not ≤15min yet). **RTO:** dump + restore + verify + cleanup completed in under 2 minutes end to end (well inside the plan's ≤2h target), though this was a small (55 KB) M0-era database with no real order/customer data yet — re-run this drill once real data volume exists to get a meaningful RTO number at scale. Did **not** compare row counts against the live `bsec` database directly (the coding agent's safety layer correctly blocked a direct read against the production database mid-drill) — verification was structural (table/schema count) rather than row-for-row, which is sufficient to prove the restore mechanism works but not a full data-integrity diff; worth tightening in a future drill once there's real data to diff.
- [x] pgBackRest / WAL continuous archiving **live 2026-11-25**: `bsec-postgres` runs the `bsec-postgres` image (postgres:18 + pgBackRest, pinned sha tag), `stanza-create` and `check` passed against real R2, first full backup `20261125-040117F` done (227 MB database, 31 MB stored, about 7 minutes), WAL archives continuously, host cron schedules full (Sunday) and differential (Monday to Saturday) at 03:30 IST (22:00 UTC the day before). The first scheduled run is verified: differential `20261125-040117F_20261125-220002D` ran at 22:00 UTC (Thursday 2026-11-26 03:30 IST) in 42 s, `status: ok`. A restore from the real repository passed on 2026-11-26 (`docs/changes/2026-11-26-claude-pitr-drill.md`). Runbook `infra/backups/PGBACKREST.md`; records `docs/changes/2026-11-25-claude-pgbackrest-cutover.md`.
- [x] Sentry projects + DSNs set (2026-11-25): organisation `brand-sewa` (US), projects `bsec-web`, `bsec-platform`, `bsec-worker`, `bsec-admin` (shared by both SPAs); `SENTRY_DSN` added to the three server apps in Coolify and the `VITE_SENTRY_DSN` GitHub secret for the SPAs; one test event per project reached Sentry through its DSN; default email alerts and a 300 per hour rate limit per key. Not yet verified: an error captured by the running apps themselves after the deploy (the SDK path), the alert email arriving. Record `docs/changes/2026-11-25-claude-sentry-setup.md`.
- [ ] Better Stack log drain + uptime monitors.
- [ ] Coolify healthcheck (the HTTP-request check configured per-resource) fails on this server with "wget: can't connect to remote host: Connection refused" even though the app is listening — its `docker exec`-style check appears to run outside the app container's network namespace. Worked around by leaving Coolify healthchecks **disabled** on all four app resources and verifying liveness via the apps' own `/health` endpoints externally instead. Worth root-causing later (possibly a Coolify/Docker network mode quirk on this host) before relying on Coolify's own rolling-update healthcheck gating.
- [ ] Coolify's "Exposed ports" field was flaky when set through the General page's Internal-access widget (silently reverted to `80` after save+reload for two resources) but reliable when set through the dedicated Networking sidebar page. Every app also now sets `PORT` (and `HOSTNAME` for web) explicitly as an env var as a defensive fix — don't rely on "Exposed ports" alone to determine what port the app binds.
- [x] Cleaned up two stray Coolify resource states (2026-09-28), found by spot-checking the project's resource list: `bsec-migrate` was stuck in a `Restarting` loop (expected — it's a one-shot job that exits 0, and Coolify's default restart policy loop-restarts anything that exits; the last two doc-only pushes retriggered a deploy and nobody had manually stopped it since — see the gotcha already noted above). Stopped it; now `Exited` as intended. Separately found a genuinely stray resource, `bsec:main-o99ubyhaj8qpgqyiwhoyzrgs` — an application built via Git+Railpack directly from the `bs-commerce-platform` GitHub source (not our GHCR Docker-image pipeline), with "Deploy on push" enabled, listening on port 3000 (colliding with `bsec-web`), stuck crash-looping. Not referenced anywhere in this repo's docs; almost certainly an artifact from connecting GitHub as a Coolify source earlier in the session. Confirmed with the user, then deleted it entirely (including its volumes/networks/config). Resource list is now exactly the 6 real resources: `bsec-admin`, `bsec-migrate`, `bsec-platform`, `bsec-postgres`, `bsec-web`, `bsec-worker`.

### Notes / decisions this session
- TypeScript pinned to 6.0.3, not 7.0.2: typescript-eslint 8.70 supports `<6.1`.
- Only the 6 M0 packages were created. payments, shipping, storage, email and blocks will be created in their milestones.
- The `migrate` image is a fifth image beyond the four apps. It carries the owner credentials so that no runtime image does.
- Local compose: if host port 5432 is taken, run with `POSTGRES_HOST_PORT=55432`. This machine needed it.

## Next: M1 · Tenant isolation proven
Schema for platform/identity/settings, full `tenantTable()` with composite FKs, `withTenant()`, host resolver, TenantContext, Better Auth staff and customer instances, memberships/roles, feature flags, and the generated isolation suite.

## Admin UI refresh (2026-10-01)

Store admin (`apps/admin`) moved to a new component system and layout. Standards and the "use this for everything new, upgrade old screens when touched" rule are in [docs/admin-ui-standards.md](docs/admin-ui-standards.md).

- [x] shadcn (Base UI, preset `b1D2d9ge`/base-mira) added to the admin and mapped onto the existing Supabase-style tokens in `src/index.css` (our token names stay the source of truth). Light/dark still via `data-theme`.
- [x] Shell: collapsible icon sidebar (Ctrl/Cmd+B, remembered), 25% narrower (12rem), white sidebar on a grey canvas so white cards stand out.
- [x] Orders: server-driven table (search, filters, sort, paging, rows per page, selection and "select all results", bulk actions with progress, filter chips, Columns menu, sticky header, quick-actions menu, mobile cards and Filters/Sort sidebars, all state in the URL). Order detail and create-order are full pages (`/orders/$orderId`, `/orders/new`). Customer name shown first in the table.
- [x] Same table system on Products (status/stock/created filters, bulk activate/draft/archive/delete), Inventory (stock tabs, adjust dialog), Customers (repeat/marketing/joined filters; detail is a page `/customers/$customerId`), Discounts (status/type; create is a page `/discounts/new` with minimum order value, per-customer limit, combinable, schedule).
- [x] Shared kit: `components/data-table/*`, `simple-select`, `date-range-picker`, `scroll-tabs`, `confirm-dialog`, frosted popups.
- [x] Settings is one workspace (`/settings/*`): compact left navigation (dropdown below `lg`), one route per section so back/forward work, consistent header with the primary action, single card with dividers, unsaved-changes warning when switching sections, 12px type scale like the tables.
- [x] Backend (existing columns only, no migrations): orders list gained sort, date range, COD flag, customer name, name search and a single grouped query for item counts (was one query per row); products/inventory/customers/discounts lists gained sort and filters (stock, repeat, marketing, type, created range).
- [ ] Not browser-tested: the Playwright e2e suite (two specs updated for the Settings workspace and the new state dropdown), CSV downloads, bulk fulfil/invoice/cancel on orders, dark mode, tablet widths.
- [ ] Old-style screens still to upgrade: Online Store (Themes, Pages, Navigation, editors), superadmin and platform UIs; edit flows for customers and discounts; order refund/return actions.
- Gotchas: after changing `packages/contracts` or `packages/domain`, restart the Next dev server (new query params are silently dropped otherwise). Pages that use the table kit or `useUnsavedGuard` must render inside a router in tests.

## Design Sprint: Store Admin & Super Admin UI / UX Alignment (2026-10-06 – 2026-10-07)

Complete modernization, token unification, and card architecture polish across `apps/admin` (Store Admin) and `apps/superadmin` (Super Admin). Standards and mandatory adoption rules are codified in [`docs/admin-ui-standards.md`](docs/admin-ui-standards.md).

### 1. Store Admin Polish & Card Hierarchy (`apps/admin`)
- [x] **Archives & Full-Width Table Parity**:
  - Aligned all archives tables across Orders (`quotes`, `abandoned-checkouts`, `returns`), Catalog (`categories`, `collections`, `brands`, `locations`, `reviews`), and Finance (`expenses`, `reports`) to match the refined full-width table layout from Orders.
  - Replaced legacy heavy black borders with uniform `border-border` semantic tokens.
- [x] **Returns & Exchanges Workflow Modernization**:
  - Cleaned up top header hierarchy; consolidated search, filters, and store-timezone date selection into a unified bar (`DateRangePicker`).
  - Added multi-select bulk operations with a safe two-step lifecycle (Archive first, Delete only available in Archive view).
  - Modernized slide-over drawer with solid surface tokens (`bg-card`/`bg-background`) and responsive width (>=30% screen coverage).
- [x] **Settings Workspace Architecture**:
  - Modernized settings left navigation docked on the sidebar with unified typography hierarchy.
  - Re-architected all 20 settings routes (`store-details`, `storefront`, `branding`, `checkout`, `customer-accounts`, `customer-privacy`, `payments`, `shipping`, `taxes`, `orders`, `returns`, `users`, `plan-and-billing`, `policies`, `activity`, `support`, `storage`, `notifications`, `domains`):
    - Replaced undivided monolithic cards with modular, focused `SettingsCard` components.
    - Maximized horizontal row efficiency: placed contextual help descriptions opposite form titles/labels (e.g., tax notes opposite Legal business name, dispatch address notes opposite Business address).
    - Reduced excessive description font sizes to `text-[11px] text-muted-foreground`.
    - Streamlined Branding & Visual Identity into clean single-column cards, removing auxiliary accessibility/preview cards per instruction.

### 2. Super Admin Dashboard Optimization (`apps/superadmin`)
- [x] **Collapsible Sidebar Modernization**:
  - Upgraded universal `AppShell` in `@bs/ui` to support collapsible icon rail (`Ctrl/Cmd+B`, rail edge, or top trigger) with hover flyouts and tooltips, matching Store Admin sidebar capabilities.
- [x] **Tenant Detail & Breadcrumbs Polish**:
  - Restructured Tenant Detail (`/tenants/$id`): cleaned up breadcrumbs, refined action buttons to elegant `variant="outline"` styles with shadows, added proper badge borders, and standardized overview cards with explicit `border-border` and subtle horizontal row dividers (`border-border/60`).
  - Standardized operator notes and textarea form controls to semantic input tokens.
- [x] **Full Workspace Layout Parity**:
  - Standardized all operational pages (`TenantsList`, `Signups`, `Staff`, `AuditLog`, `EmailSettings`, `System`, `Plans`, `Quotas`, `Features`, `Support`, `Templates`) to `PageContainer size="full"`.
  - Converted ad-hoc tables to tokenized `@bs/ui` table structures with subtle muted headers (`bg-muted/40`) and clean borders (`border-border`).
  - Replaced native HTML checkboxes with accessible `@bs/ui` `Checkbox` components.
- [x] **Header Quick Search Bar**:
  - Modernized the top header quick search button in `Layout.tsx` into a sleek input-like trigger (`w-44 sm:w-64`, `Search` icon, `bg-muted/40 hover:bg-muted/70`, `border-border`, `<kbd>Ctrl K</kbd>` badge).
- [x] **Email & Operational Cards Polish**:
  - Fixed border consistency on transactional email cards (Test Email Delivery, DNS Verification Checklist).

### 3. Theme & Contrast System (`@bs/ui` + Admin + Super Admin)
- [x] **Toast Notifications Visibility & Styling**:
  - Resolved white-on-white text in dark mode toast notifications: `Toaster` now dynamically observes HTML `data-theme` changes and enforces contrasting `!bg-card !border-border !text-foreground` across both light and dark themes.
- [x] **Dark Theme Contrast Overhaul**:
  - Set canvas background to deep dark neutral (`hsl(220 18% 7%)`) and cards/surfaces to contrasting elevated dark gray (`hsl(220 16% 12%)` / `hsl(220 14% 15%)`).
  - Cards, table headers, modals, drawers, and popovers maintain distinct contrast from background in both light and dark modes.
  - Added smooth CSS transitions for theme toggles to eliminate jarring theme flashes.

### 4. Mandatory Rule for New Components & Screens
> **CRITICAL RULE**: Any developer or AI agent building or modifying screens, dialogs, drawers, or components in `apps/admin` or `apps/superadmin` **MUST** adhere to [`docs/admin-ui-standards.md`](docs/admin-ui-standards.md) and use the `@bs/ui` primitives. Never use hand-rolled tables, arbitrary hex colors, raw borders, or monolithic undivided settings cards.

