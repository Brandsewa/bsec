# Account-first signup, slice 1: /get-started (email, sign in or create, your stores, new store)

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `feat/signup-flow` (merged in #403, 063b30a6; branch and worktree kept for now)
- **Area:** domain, web
- **Type:** feature
- **Supersedes:** none (the old `/signup` wizard still exists until slice S6)

## Summary
First slice of `docs/SIGNUP-FLOW-PLAN.md`. A new `/get-started` page asks for the email first, then sends the visitor to sign in (existing account) or create an account, then shows their stores ("Welcome back") or creates a first store with a placeholder name and address and opens the store admin. A visitor who types an email that already has an account is told so and moved to sign in; the sign-up never ends in an error for that case.

## Release note
Internal only. Not linked from the site yet; the old signup stays live until the offer, payment and checklist slices are built.

## What changed
- `packages/domain/src/saas/owner-account.ts` (new): `ownerEmailExists`, `createOwnerAccount` (user and sign-in method only, with the same rate limit, disposable-email check and Turnstile as the old wizard), `listOwnerStores`, `createStoreForOwner` (placeholder "My Store" at `store-xxxxxx`, 3-store limit kept), `platformAdminUrl`, `AccountExistsError`.
- `provisioning.ts`: `owner.existingUserId` lets a signed-in owner create another store; the membership is **active** (an unsigned existing email is still refused for self-service, and platform-created stores still use "invited").
- `apps/web/src/server/api.ts`: `POST /saas/account/check`, `POST /saas/account/create`, `GET /saas/account/stores`, `POST /saas/store/create`. `middleware.ts`: `/get-started` is marketing-host only like `/signup`.
- `apps/web/src/app/get-started/` (page and loading): own layout and look (two columns, step bar, Google button when enabled, show/hide password, `autocomplete` tokens per the sign-in and sign-up guides).
- Plan doc `docs/SIGNUP-FLOW-PLAN.md` with the owner's decisions of 2026-12-12 (flat intro price on every plan, 1 dollar for international, sign-in beside sign-up).

## Decisions and trade-offs
- Asking for the email first tells a visitor whether it has an account (as other sellers do). Mitigation: lead-capture rate limit on `/saas/account/check`, Turnstile on account creation.
- The store-creation step uses the per-IP signup limit only; the per-email limit is spent on the account step so account plus stores do not lock the owner out.
- Session cookie question (plan Q1) is settled: the marketing site and the admin API share the root domain, so signing in on `/get-started` sets the same staff cookie the admin app uses. Proven locally on `localhost`; production hosts (`bcom.si` and `admin.bcom.si` with the cookie domain) are not tried.

## Verification
- Ran: `pnpm --filter @bs/domain typecheck`, `pnpm --filter @bs/web typecheck`, eslint on the touched web files and new domain files, `pnpm docs:check`: pass. `owner-account.int.test.ts` (new, real Postgres): 5 pass. `provisioning.int.test.ts`: 6 pass (regression for the provisioning change).
- Exercised by hand (local dev, `localhost:3000`): new email, create account, auto sign-in, store created, redirect to the admin URL; back on the page signed in, "Welcome back" list with the store and "On trial" badge; signed out, the same email shows "You already have an account" and the sign-in form.
- NOT verified: Google button (no Google client in local dev), the 2-step-verification hand-off message, phone widths (375 px), production cookie domain, Turnstile (no site key locally), the full gate (`gate:quick`, `test:heavy`), e2e.
- Next.js dev console shows a `generateMetadata` uncached-data error from `app/layout.tsx` (`siteStatus`) on this route; it comes from the root layout, not from this page.
- Modern Web Guidance: followed `autofill-sign-in-form`, `autofill-sign-up-form`; `legacy-scan` on `apps/web/src/app/get-started`: 0 findings. No deviations.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`: not yet (update with the cut-over slice, S6, when `/signup` is replaced)
- [x] Plan: `docs/SIGNUP-FLOW-PLAN.md`
- [ ] `DEPLOYMENT.md`: not needed (no new env vars)
- [x] `progress.md` in-flight line

## Follow-ups and open questions
- S0 (Razorpay test: intro offer on UPI and card, and USD for international), S3 offer and payment screen, S4 country and intent step, S5 dashboard checklist, S6 cut-over and e2e.
- Add a Sign in / Get started pair to the marketing nav at cut-over.

## Update: slices S4 and S5 (same branch)
- **Layout and Google:** 40/60 columns; Google button under the main button on create, sign in and email screens; `/api/saas/google-signin` (same data as `/api/public/google-signin`, but not behind the storefront host check).
- **S4:** migration `0135_store_sells_intent` (`store_settings.sells_physical`, `sells_digital`, both default true, expand-only); `provisionTenant` and `createStoreForOwner` take `sells`; "About your store" screen (physical, digital, country) before the store is created.
- **S5:** `getOnboardingProgress` has three new steps (`store_named`, `business_details`, `plan_active`), total 8, detected from `store_settings` and `subscriptions`; the admin Home checklist shows them.
- Tests: `owner-account.int.test.ts` 7 pass (intent flags, checklist from real data); `settings-overview.test.ts` pass.
- NOT verified: the new admin checklist rows in a browser (the admin dev app was not run), Google, phones.

## Fix after CI (PR 403): intro plan grants
CI's B2 grants test caught that the new `platform_intro_plans` table was writable by the web role. Migration `0137_intro_plans_grants` revokes it (like `platform_razorpay_plans`), `saas-grants.ts` gives `app_saas` SELECT only, and the flat-price Razorpay plan is now created by the Super Admin plan sync (`syncBillingPlans`), not by the web app. Subscribe asks for a sync if it is missing. Tests: intro suite 10 pass, B2 grants 6 pass.

## Update: S3 introductory offer (two Razorpay subscriptions)
- **Migration `0136_intro_offer`:** `platform_billing_settings.intro_enabled/intro_months/intro_price_paise`, `subscriptions.queued_provider_subscription_id`, table `platform_intro_plans`.
- **Domain:** `subscribeToPlan({ intro: true })` creates the real plan's subscription (starts after the intro months) and the intro one (`ensureIntroRazorpayPlan`, 2 charges); `getIntroOffer`; webhook promotes the queued subscription on `subscription.completed`, ignores its `authenticated`, finds it by id on `charged`; `cancelTenantSubscription` and plan replacement cancel both. Super Admin card to switch the offer on and set price and months (audited).
- **Admin:** new route `/start` (offer screen, Skip), dashboard trial banner, `?store=` now picks the store in `_store.tsx` (fixes "Welcome back" opening the wrong store).
- **Tests:** `platform-billing-intro.int.test.ts` 9 pass (settings, start, rollback, refusals, the event sequence, cancel); the 7 existing billing suites still pass (73). `isolation.int.test.ts` mapping added for `admin.planAndBilling.introOffer`.
- **Exercised by hand (local, Razorpay TEST keys given by the owner, passed only through the local server's environment, never saved):** account, about-your-store, store, `/start` page, Subscribe created the 99 rupee plan and both subscriptions in Razorpay's test account, the database recorded the live and the queued id, and Razorpay's window opened with "refundable 5 rupees now, then 99 rupees every month".
- NOT verified: finishing an approval in Razorpay's window, real webhooks from Razorpay, the offer screen on a phone, Super Admin card in a browser, international stores.
- The Razorpay test keys were pasted in chat: rotate them when testing is done.

## Update: S6 cut-over, `/signup` replaced
- `next.config.ts` redirects `/signup` to `/get-started` (query kept); `apps/web/src/app/signup/` (page and loading) deleted; links in `HomePricing`, `BuiltInFooter`, `HomeNav`, `SubdomainAvailabilityChecker` now point to `/get-started`; `/get-started` is themed like the old page (`themed-paths.ts`).
- `createStoreForOwner` takes `planCode`, `promoCode`, `desiredSlug`, `storeName`, `leadId`; the store route passes them; the page reads `?plan=`, `?promo=`, `?slug=`, `?storeName=`, shows a promo field and saves a signup lead at the email step.
- Tests: `owner-account.int.test.ts` 8 pass (plan, address, promo, lead, bad promo creates nothing); `themed-paths`, `middleware-status`, `csp` pass. Browser: `/signup?plan=...&promo=...&slug=...` lands on `/get-started` with the query, the address note and promo field show, an invalid code is caught before creating.
- NOT verified: a valid promo end to end in a browser (no promo in the local database; covered by the real-database test), the e2e suite (CI runs it on `main`; it only calls the unchanged `/api/saas/signup`), block editor default links.
- After merge: the site editor's stored "/signup" button links keep working through the redirect; update them to "/get-started" when convenient.
