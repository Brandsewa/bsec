# Signup flow plan: account first, store second, pay or skip, dashboard checklist

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: plan (2026-12-12). Builder: Claude Code. Owner request: copy Shopify's short signup (auth, store list, offer and payment, one question, dashboard). Related: `EMBEDDED-CHECKOUT-PLAN.md` (Razorpay stays in its pop-up window, owner decision 2026-11-15), ADR-035 (promotions), `MERCHANT-JOURNEY-PLAN.md`, `AUTH-OVERHAUL-PLAN.md`.

## 1. Goal

A visitor who clicks "Get started" reaches a store dashboard in about four screens instead of a four-step form that ends in a plan list:

1. **Account**: email (continue), Google, or sign in.
2. **Your stores**: shown only if this email already owns stores (active or inactive). "Create a new store" is always the first row.
3. **Offer and payment**: "7 days free, then 2 months at 99 rupees a month, then your plan". Pay now, or **Skip** (prominent). Skip keeps the plain 7-day trial and the dashboard nudges later.
4. **One question**: country, and "what will you sell": online, physical products, digital products.
5. **Dashboard** with a setup checklist. Business name, address, GST, products and so on move here.

## 2. What exists today (read from code)

| Area | State |
|---|---|
| Signup | `apps/web/src/app/signup/page.tsx`, a 4-step client wizard (address, account, business, plan). `POST /api/saas/signup` runs `completeSignup` then `provisionTenant`, which creates org, user, tenant, domain, roles, settings, template and a `trialing` subscription in one transaction. |
| Existing email | `provisionTenant` **refuses** an email that already has a user for self-service ("sign in instead"). So a second store for the same owner is not possible from signup today. |
| Abuse guards | IP and email rate limit, disposable email check, Turnstile, max 3 trial stores per email, slug reservation. All stay. |
| Google | `/api/saas/google/*` gives a signup ticket that replaces the password. |
| Trial | Platform setting (`platform_billing_settings.trial_enabled/trial_days`), public `GET /api/saas/trial`. Today default 14. Set to 7 in Super Admin; no code. |
| Billing | `subscribeToPlan` (admin) opens Razorpay's hosted `short_url`, or Cashfree SDK. First charge waits for the trial end (`startAt`). `firstPaymentCoupon` discounts the first payment only. Plans change only after the payment webhook. |
| Admin app | Has login, store switcher (`?store=`), `ActivateStore` (pay before opening when trial is off) and an onboarding checklist (`getOnboardingProgress`: store, product, payment, domain, first order). |

## 3. Decisions made in this plan (change them if you disagree)

1. **The store is created before payment, with placeholders.** Name "My Store" and a generated address (`store-xxxxxx.bcom.si`) so nobody waits on name and subdomain choice. The owner renames and picks the address from the checklist. The platform-address redirect (#385) already handles a later change.
2. **Payment is never required to reach the dashboard.** Skip, close the tab, or fail payment: the 7-day trial runs. A paid mandate only decides what happens at day 7.
3. **Razorpay stays in its pop-up** (owner decision 2026-11-15). We build Shopify's *surroundings*: our own left panel (timeline), our own Card/UPI switch, UPI ID field and "Subscribe for 99 rupees" button; the button opens Razorpay Standard Checkout with `method` pre-selected, `prefill.vpa`, our logo, name and a dark theme colour. Fully inline card fields would be Razorpay's custom-UI product: more PCI scope and onboarding, so not proposed.
4. **Intent is stored, not enforced yet.** Section 6.
5. **Rupee pricing only now.** Dollar pricing comes with multi-currency. Non-India countries keep today's path (trial, no intro offer) until then.

## 4. The offer: 7 days free, 99 rupees a month for 2 months, then the plan

**Constraint found (Razorpay docs, 2026-12-12):** a subscription authorised by **UPI** (the default in the screen you shared) cannot be updated through the API (`subscriptions cannot be updated when payment mode is UPI`; same for e-mandate). So "start on a 99 rupee plan and switch to the real plan after 2 cycles" works for cards only.

Options:

- **A. Razorpay Offer on the real plan** (discount on the first N cycles). Works for every method if Razorpay supports a multi-cycle fixed discount on subscriptions. **Not confirmed**: docs I found do not say how many cycles an offer can cover. Needs a test-mode spike (slice S0).
- **B. Two subscriptions.** A 99 rupee plan with a total count of 2, then a second subscription for the plan, which needs a **second authorisation** from the merchant at month 3 (a reminder email and dashboard nudge). Works everywhere, but the merchant must act again, so some will lapse.
- **C. Our own ledger.** Mandate on the real plan, our own refund or credit for the difference in months 1 and 2. Rejected: money moves both ways, refund fees, accounting noise.

**Recommendation: spike A in S0. If A works, use it. If not, use B**, with a clear "this renews at the full price on <date>" line, a reminder 5 days before, and the existing `ActivateStore`-style pay screen for the second authorisation. Cashfree (backup gateway) has one fixed amount per cycle, so it only gets the first-payment discount (`firstPaymentPaise`) as today.

The offer values (enabled, trial days, intro price, intro months) live in Super Admin > Platform billing next to the trial setting, not in code. The signup screen reads them from a public `GET /api/saas/offer` (the existing `/api/saas/trial` grows or is joined by it).

## 5. Slices (each its own PR, each behind the old flow until the last)

| Slice | Content | Needs |
|---|---|---|
| **S0** Spike | Razorpay test mode: can an offer cover 2 cycles on a subscription authorised by UPI and by card? Record the result in a change record. Pick A or B. | Razorpay test keys (already in the platform) |
| **S1** Account first | New `/get-started` page on the marketing host. Email step: existing user, then sign in (password or Google); new, then create the password (or Google). New domain function `createOwnerAccount` (user + credential, rate limit, disposable check, Turnstile) separate from store creation. Session cookie must work on the admin host; verify how Better Auth cookies are scoped (open question Q1). | Q1 |
| **S2** Stores and create | Welcome-back list (the user's stores with Active / Inactive / Trial-ended badge, "Create a new store" first) from `me.stores`. New `createStoreForOwner` (signed-in): placeholder name and address, `provisionTenant` split so an existing signed-in owner gets an **active** membership (today an existing user gets `invited`, for the support path). Keep the 3-trial-store limit. | S1 |
| **S3** Offer and pay | Page from the screenshot. Server: `subscribeToPlan` already supports `startAt` and Razorpay's window (`openRazorpaySubscriptionCheckout`); add the offer, the `method` and `vpa` hints, theme, and **Skip**. Default plan: the plan flagged `is_default_signup` (open question Q2). Skip lands on S4 with a `subscription_nudge` flag; the dashboard shows a banner with the trial days left. | S0, S2 |
| **S4** One question | Country (default from Cloudflare country header, already used for state pricing) and intent checkboxes. Saves country, currency and timezone on the store (create-time) and `store_settings.sells_physical`, `sells_digital` (migration, expand only). | S2 |
| **S5** Dashboard checklist | Extend `getOnboardingProgress` with: name your store, pick your address, add business details (legal name, address, GST), subscribe (hidden once paid), plus the existing product, payment, domain, first order. Business details form comes out of signup into Settings with a prompt on the checklist. | S4 |
| **S6** Cut over | `/signup` redirects to `/get-started`; delete the old wizard and unused lead steps (keep `signup_leads` writes for the email step so abandoned emails are still captured). Update e2e selectors, `ARCHITECTURE.md`, `DEPLOYMENT.md` if env changes. | S1 to S5 |

Later (parked, as requested): turning features on and off from intent (digital downloads and shipping settings hidden when the store only sells the other kind). S4 stores the answers so this needs no new question.

## 6. Intent later: how it will work

`store_settings.sells_physical` and `sells_digital` (both true by default for existing stores, so nothing changes for them). Admin reads them to hide shipping setup, product weight and the shipping checklist step when physical is off, and the digital-file section and downloads page when digital is off. Both stay switchable in Settings so a wrong answer is never a dead end. Not built in this plan.

## 7. Risks and notes

- **Email enumeration.** Asking for the email first reveals whether it has an account (Shopify does the same). Mitigation: reuse the existing IP and email rate limits and Turnstile on the email step.
- **Money rules (AGENTS.md rules 12 and 14).** Prices computed on the server; Razorpay test or sandbox keys until the owner says live; no live keys added by this work.
- **Promotions interplay (ADR-035).** A merchant with a free-months or percent promo should not also get the intro offer; the offer is skipped when an active promotion exists.
- **Trial abuse.** The 3-stores-per-email limit stays; the offer is once per owner account (checked by "has any paid invoice or mandate").
- **Cookie and host.** Marketing host, admin host and platform domain are different origins; the sign-in hand-off is the first thing S1 must prove.
- **Tests.** Real-database tests for `createOwnerAccount`, `createStoreForOwner` (membership active, limit, rate limit), the offer rule; e2e for the new path; isolation suite mapping for any new `admin.*` procedure.

## 8. Open questions for the owner

- **Q1 (engineering, I resolve in S1):** session cookie scope between the marketing host and the admin host.
- **Q2 (answered 2026-12-12):** the intro price is a flat base for every plan, whichever plan the merchant picks later: 99 rupees a month for 2 months in India, **1 US dollar a month for 2 months for every international store**, after 7 free days. Then the chosen plan's normal price. The plan is chosen at or after the offer (default plan preselected, change anytime before the first charge).
- **Q3:** after the 2 intro months, the next price is the chosen plan's normal monthly price, shown on the screen as "then <plan price> a month".
- **Q4 (new, international):** today international billing is PayPal one-time orders with **no auto-renewal**, and Razorpay USD is cards only and needs international recurring enabled by Razorpay. A 1 dollar intro followed by the plan needs a real mandate, so S0 must also test Razorpay USD subscriptions with an offer. Until that works, international stores get the 7-day trial and a reminder, and the 1 dollar offer is switched on only when proven.

## 9. Product decisions added 2026-12-12

- Every sign-up screen has **Sign in** next to it; every sign-in screen has **Create account**. Typing an email that already has an account never errors: it says "You already have an account" and moves to the password step.
- Our own look, not a copy of Shopify: same logic, own layout and styling.

## 10. Build log and changed order (2026-12-12)

- **S1, S2 built** (PR 403): `/get-started`, account first, sign in beside create account, Google under the main button, 40/60 layout.
- **S4 built, and moved before store creation.** Country sets currency, shipping zone, base market and COD at creation and cannot be swapped afterwards, so the "about your store" question (country, physical and digital) is asked **before** the store is created. Order is now: account, (stores), about your store, create store, offer and payment (or skip), dashboard. Stored in `store_settings.sells_physical` and `sells_digital` (migration 0135, both default true).
- **S5 built:** the setup checklist has eight steps (name, business details and plan added; each ticks from real data, so existing stores are not asked twice).
- **S0 blocked, S3 waits on it:** no Razorpay test keys exist in the local environment. S0 needs the owner to put Razorpay **test** keys into a local Super Admin, Platform billing, or give a local `.env` pair.
- Still open: S3 offer and payment, S6 cut-over.

## 11. S0 result (2026-12-12): what Razorpay allows

Checked against Razorpay's docs and the platform's Razorpay **test** account (read-only calls: the keys work, 6 plans are synced, no offers exist). No payment was authorised, so the UPI behaviour below is from the documentation, not from a live test.

| Question | Answer |
|---|---|
| Can an Offer give "99 rupees for the first 2 months"? | **No.** Offers are made in the Razorpay Dashboard only, and a subscription offer is either **single use** (first payment only) or **forever** (every cycle). There is no "first N cycles" ([Razorpay: create subscription offers](https://razorpay.com/docs/payments/subscriptions/offers/create/)). So option A of section 4 is out. |
| Can one subscription start on the 99 plan and switch to the real plan after 2 charges? | **Cards yes, UPI and e-mandate no.** Plan change through the API is refused for UPI-authorised subscriptions ([Razorpay: update subscription](https://razorpay.com/docs/api/payments/subscriptions/update-subscription?preferred-country=IN)). |
| Can a subscription start later? | Yes (`start_at`), already used for "first charge after the trial". |

**Options left for India (the merchant picks UPI or card inside Razorpay's window, so we cannot know in advance):**
- **B4. Two subscriptions, both authorised at signup.** Subscription 1: the 99 rupee plan, first charge when the trial ends, 2 charges. Subscription 2: the chosen plan, first charge 2 months after that. Nothing to do at month 3, no lapse. Cost: two Razorpay authorisation steps on the payment screen (shown as "Step 1 of 2" and "Step 2 of 2"), and the plan must be chosen before paying. A merchant who changes plan before month 3 only needs us to cancel and recreate subscription 2.
- **B1. One subscription now, a second authorisation at month 3.** One window at signup, but a reminder and a pay screen at month 3 and a visible chance of lapse.
- **Adaptive (cards only):** one subscription, switched to the real plan by a scheduled plan change; UPI payers fall back to B1. Most code, two behaviours to support and test.

**International:** a switch from 1 dollar to the plan works on cards (plan change is allowed), but international billing today is PayPal one-time orders with no renewal, and Razorpay USD needs "international recurring" enabled on the account by Razorpay (open question Q4). Until that is confirmed the 1 dollar offer stays off and international stores get the 7-day trial.

**Recommendation:** B4 for India. The merchant authorises once per subscription, and a failed second authorisation never touches the first.

## 12. S3 built (2026-12-12): the offer with two subscriptions

Built as chosen (B4). Flow: after the store is created, `/get-started` sends the owner to the admin app's `/start?store=<address>`. The screen shows the timeline (trial, intro price, plan from the third month, cancel anytime), a plan picker (the intro price is flat; the plan only decides the price after the intro months) and **Subscribe for 99 rupees** with **Skip for now** at the top. Subscribe creates both Razorpay subscriptions, then opens Razorpay's window twice ("Step 1 of 2", "Step 2 of 2"). If step 2 is closed, a "Finish step 2 of 2" button reopens it without creating anything new.

- **Settings:** Super Admin > Platform billing > "Introductory offer": on or off (off by default), monthly price, months. **After switching it on or changing the price, press Sync plans** on the Razorpay gateway page: that creates the flat-price Razorpay plan (the web app cannot write it; until then Subscribe says the plan is not set up). The free trial length stays in its own card (set it to 7).
- **Rules:** India only, monthly billing, a store that has never paid, no promotion already on the store, Razorpay only (a backup gateway cannot hold it). Otherwise `/start` goes straight to the dashboard.
- **Skip:** the trial runs. The dashboard shows a banner ("N days left in your free trial", with the offer when it is available) until payment is set up.
- **Webhook:** the live subscription is the intro one. The queued one's `authenticated` event does not replace it. The intro subscription's `subscription.completed` promotes the queued one (the store stays active) instead of cancelling the store. Cancel and plan replacement cancel both.
- **Found in Razorpay test mode:** each approval charges a refundable 5 rupee check (shown in Razorpay's window), so two approvals take 10 rupees up front, refunded by Razorpay. The screen says so. Not tested: finishing a payment in Razorpay's window and the webhook round trip from Razorpay (no public address for localhost); the webhook paths are covered by real-database tests with signed fake events.
- Still open: international 1 dollar offer (Q4), S6 cut-over (replace `/signup`, nav links, e2e, promo code entry).

## 13. S6 cut-over done (2026-12-12)

`/signup` now redirects to `/get-started` and the old four-step wizard is deleted. What carried over from the wizard:
- **Links:** `?plan=` (pricing page), `?promo=`, `?slug=` and `?storeName=` (home page address checker) are read by `/get-started` and sent with the store creation: an unknown plan falls back to the default, a wanted address is used only if still free, and the pricing, footer, header and address-checker links point to `/get-started`.
- **Promo code:** a collapsible "Have a promo code?" on the "About your store" step, checked before the store is created (a bad code never creates a half store). A store with a promotion does not get the intro offer (rule in section 12).
- **Signup leads:** the email step saves a lead (Super Admin > Signups) and store creation marks it `store_created`.
- **Left as they were:** `/api/saas/signup`, `/api/saas/lead`, `/api/saas/subdomain/*` (the e2e suite and the address checker use them); the page-builder's stored "/signup" button links keep working through the redirect; block default hrefs still say "/signup" (harmless, redirected).

## 14. Introductory offer withdrawn, billing simplified (owner decision 2026-12-12)

Sections 4, 11 and 12 describe the offer that was built and then removed. Billing is now: free trial (7 days now, set in Super Admin), then a plan. Discounts such as "99 rupees for 2 months" can be done later with promotion codes. At the end of a trial with no plan: the admin shows the three-plan page, the storefront stays online for the grace period (7 days), then pauses until a plan is paid. The signup step asks for store name and address (from the home page's checker or chosen there), and there is no offer screen after it.

## 15. Plan step with the promo code (owner request 2026-12-21)

`/get-started` now has three steps: Account, About your store, **Choose a plan**. The promo code moved from "About your store" to the plan step, because most codes are limited to some plans and the old step had no plan to check them against (a code for the Pro plan showed "does not apply to the chosen plan"). The plan step shows the trial length (Super Admin setting, `/api/saas/trial`; or "nothing to pay today" when the trial is off), "you will not be charged today", the public plans (`/api/saas/plans`, price in the store country's currency, default Growth or the `?plan=` link), and an optional promo code with an **Apply** button. The code is checked against the chosen plan (and again when the plan changes) before the store is created; the chosen plan is sent as `planCode`. A `?promo=` link still pre-fills the code. A creation error about the promo sends the owner back to this step. Front end only: `apps/web/src/app/get-started/get-started-flow.tsx`, `page.tsx`.

On 2026-12-22: a valid free code on the plan step replaces the trial (the message and button say so, and the store is trialing until the free period ends).
