# Simple billing: free trial, then a plan; store name and address at signup; three-plan page

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `feat/simple-trial-billing` (merged in #405, `de276e1`)
- **Area:** domain, web, admin, superadmin, platform, contracts
- **Type:** feature
- **Supersedes:** the introductory-offer parts of `2026-12-12-claude-signup-account-first.md` and `...signup-revisions.md`

## Summary
The owner withdrew the 99 rupee introductory offer (two Razorpay subscriptions) as too fragile next to discounts, and asked for a plain trial then plan, the older three-card plan page, and the store-address choice back in the signup.

## Release note
Signing up now asks for your store name and address (your-name.bcom.si). After your free trial, choose a plan to keep your store active: your storefront stays online for 7 more days, then pauses until you pick one. You can pick a plan early from the card in the left menu, and compare all features on the plan page.

## What changed
- **Signup:** store name and address with a live availability check on the "Set up your store" step, prefilled from the home page's address checker (`?slug=&storeName=`); a chosen address is never swapped silently. The new store opens on the dashboard.
- **Plan page:** `ActivateStore` (three cards with all their details, monthly or yearly, "Compare all features") is used when a plan is required (trial ended or trial off) and at `/choose-plan` during the trial. The `/start` offer screen is deleted.
- **Trial end:** `runTrialExpirySweep` now stamps the grace clock and `payment_required` (not for owners who already approved payment); new `saas/trial-lapse.ts` (run hourly by the platform service) sends three notices and pauses the store after the grace period; the first charge reopens it (only pauses written by billing sweeps). Dunning ignores lapsed trials. Billing view gains `lapse`.
- **Removed:** the intro offer in `subscribeToPlan`, `getIntroOffer` and `admin.planAndBilling.introOffer`, the Super Admin card, intro plan sync. Kept for stores that took it: webhook handling of queued subscriptions, `billing.intro`, the columns and table (no migration; drop later, expand/contract).
- **Grace period:** the existing Platform billing setting (default 7 days) now applies to ended trials too; its label says so.

## Verification
- Ran: typecheck (contracts, domain, web, admin, superadmin, platform), eslint (admin, superadmin, web get-started), `platform-billing*`, `trial-expiry`, `owner-account`, `b4-billing-webhook`, `billing-lifecycle`, `saas-runtime-role`, `platform-trial-policy` (112 pass, shared test database), isolation `planAndBilling` (35), admin `billing-status` and `settings-shell` (18), platform integration (185).
- Exercised by hand (local, Razorpay test keys from the owner in the local server environment only): address step prefilled from a link and checked, store created with the chosen name and address, sidebar trial card, `/choose-plan` with the comparison table, the ended-trial screen (simulated by editing the local database).
- NOT verified: a real trial running out on a timer, the pause and reopening in a browser (covered by real-database tests), the notification emails, a payment in Razorpay's window from the plan page, phones for the plan page.
- Modern Web Guidance: forms and table patterns as before; address field uses `inputMode="url"`, `autocomplete="off"`, a live status region.

## Fix after CI (PR 405)
The heavy shard's dunning tests failed on the shared database, and the cause was real: the trial sweep started the failed-payment clock (`past_due_since`) even for owners who had approved automatic payment, so dunning would have sent "Payment failed" the moment their trial ended, before the first charge. The clock now starts only when no payment is set up. Billing suites run one after another on one shared database: 112 pass.

## Docs updated
- [x] `docs/ARCHITECTURE.md`, `docs/SIGNUP-FLOW-PLAN.md`, this record, `progress.md`

## Follow-ups and open questions
- A migration to drop the intro columns and table in a later release.
- After deploy: stores created with the trial on before this change have no `past_due_since`; a trial already past due is not paused automatically (the sweep only counts from a stamped date).
