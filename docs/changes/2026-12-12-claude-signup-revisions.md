# Signup revisions after the first live test: Google signup, forgot password, spacing, trial card, billing messages

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `fix/signup-revisions` (not merged yet)
- **Area:** domain, db, web, admin
- **Type:** fix
- **Supersedes:** none (follows `2026-12-12-claude-signup-account-first.md`)

## Summary
The owner walked the whole live journey and listed what to fix. Signing up with Google asked for the bot check ("Missing Turnstile verification response token"); the Google button had a white box on the dark theme; "Forgot password" sent a signed-in visitor to a "No store access" screen; the "About your store" card was cramped; after paying for the intro offer the dashboard still said "See the offer"; and the billing page did not say where the store stands.

## Release note
New stores: the "7 days left in your free trial" reminder is now a small card at the bottom of the left menu, for the whole trial. It tells you whether automatic payment is set up and what happens next. Settings, Plan and billing now starts with a plain summary (free trial, payment set up, the introductory price and when your plan starts, subscribed, payment failed, ended). Signup: Google sign-up no longer asks for the security check, "Forgot password" works on the signup page itself, and the form is more spacious.

## What changed
- **Google signup:** `createOwnerAccount` skips the Turnstile check when the account comes from a verified Google ticket (Google already vouches for the person); the page renders the Google button in the dark style on the dark theme and in a `color-scheme: light` wrapper so no white box is painted around it.
- **Forgot password:** a screen on `/get-started` (`/api/auth/request-password-reset`, same message whether or not the email has an account, with a hint for Google sign-ups). The admin forgot and reset password pages no longer bounce a signed-in visitor to the dashboard. The admin "No store access" screen for an account with no store now says so and offers "Create your store" (account-first signup creates accounts before stores).
- **Spacing:** one `.gs-form` grid with a 1.75rem gap on every screen, a taller card with more padding, spaced labels and choices.
- **Payment set up:** the offer page kept showing because only a charge marked a Razorpay subscription as authorised. Now `subscription.authenticated` (live subscription) marks it, and `reconcileRazorpaySubscription` asks Razorpay for the subscription status when the billing data is read (like the existing Cashfree reconcile), so it works even if the webhook never arrives. `getIntroOffer` and `subscribeToPlan` refuse the offer once payment is set up, so "See the offer" no longer loops back to the payment page.
- **Sidebar card:** `TrialCard` above the account block while the plan is `trialing`; replaces the Home banner. States: not set up (with offer or "Choose a plan"), set up (dates of the intro price and the plan), hidden on the collapsed rail.
- **Billing page:** `BillingStatus` at the top of Plan and usage; data from `billing.intro` (migration 0138 stores the flat price, its end date and the next plan when the offer is taken).

## Decisions and trade-offs
- Authorisation can be marked from the Razorpay status lookup because it only says the mandate is approved; plan changes and invoices still come only from the signed webhook.
- Google button: the dark style and the light wrapper are from reading Google's behaviour, not tested here (Google sign-in is off in the local database); check it on production after deploy.
- The "Current plan" card still shows the plan the store was created on until the first charge changes it; the new summary above it names the plan that follows.

## Verification
- Ran: domain typecheck, db typecheck, web typecheck, admin typecheck, eslint on the touched files; `owner-account.int.test.ts` and `platform-billing-intro.int.test.ts` 21 pass (new: Google ticket creates an account with no bot token, authenticated marks payment set up, queued approval alone does not, the status lookup marks it and the offer closes, intro details reach the billing view); `billing-status.test.tsx` 5 pass; `docs:check`.
- Exercised by hand (local): spacing on the "About your store" screen (desktop), forgot password at 375 px (request and "Check your email" answer), sidebar trial card (not set up, then set up with the intro offer), the billing summary in both states, Home without the banner.
- NOT verified: the Google button style (Google is off locally), the in-page reset email arriving, a real approval flipping the card (the Razorpay status lookup is covered by a test with a fake gateway), the full gate until pushed.
- Modern Web Guidance: forms guides from the previous change still apply; `legacy-scan` run on the touched web folder.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migration 0138, last verified)
- [x] `progress.md` in-flight line
- [ ] ADR / `DEPLOYMENT.md`: not needed

## Follow-ups and open questions
- Check the Google button on production after deploy; if a white box remains, tell me and I will switch to the light style.
- Branch and worktree cleanup for `feat/signup-flow` and this branch after the owner confirms the revisions are done.
