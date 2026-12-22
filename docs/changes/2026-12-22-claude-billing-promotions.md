# Billing: free codes replace the trial, codes in Plan and billing, cancelling subscriptions

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/billing-promotions` (not merged yet)
- **Area:** domain, contracts, web, platform, admin, superadmin
- **Type:** feature | fix
- **Supersedes:** none

## Summary
Granting lifetime free failed for a store whose checkout had only been started, and there was no way to cancel a subscription. A free-months code also left the 7-day trial and its "payment not set up" messages in place, and codes could only be entered at signup.

## Release note
A free-months promo code now replaces your free trial, and the dashboard and Plan and billing show the promotion and when it ends. You can add a promo code later in Plan and billing, and cancel a payment set-up you started.

## What changed
- **Lifetime / free grant:** an unapproved gateway checkout is cancelled and unlinked automatically; an approved subscription needs the new tick box (`cancelSubscription`). The grant dialog has no prepaid term for lifetime.
- **Cancel subscription:** Super Admin tenant Billing tab (`promotions.subscription`, `promotions.cancelSubscription`, owner only, audited); Plan and billing also offers it for a set-up that was never finished.
- **Free period replaces the trial** (signup, staff grant, Plan and billing). At its end the store gets the normal grace period, not an immediate suspension. Cancelling the grant gives back what is left of the normal trial.
- **Plan and billing:** new Promotion card (active promotion, or a code box with a plan choice), `admin.planAndBilling.redeemPromo` (rate limited per store), `billing.promotion` in the view; sidebar card and status banner name the promotion.
- **Signup plan step:** message and button change for a free code.
- No migration (`tenant_promotions.comped_subscription` now means "this grant changed the subscription").

## Decisions and trade-offs
- ADR-035 addendum 2: replaces "suspend at once when a free period ends".
- Percent-off copy says "off your first payment", which is what billing does.

## Verification
- Ran: typecheck and lint (domain, contracts, platform, web, admin, superadmin); real-DB suites `promotions`, `promotion-math`, `signup-pipeline`, billing subscribe and Cashfree, `isolation` (2455 pass), platform `audit-coverage`, `rbac`, `read-endpoints` (156 pass); admin billing status test.
- Exercised by hand (local): signup with a 3-month code, store trialing until the promo end, dashboard and Plan and billing show it, applied a second code from Plan and billing, Super Admin grant dialog for lifetime with a subscription present.
- NOT verified: a real gateway cancel (tests use a fake gateway); the Pay card (no gateway keys locally); 375 px.
- Modern Web Guidance: existing components and native form patterns; no scan run.

## Docs updated
- [x] ARCHITECTURE, ADR-035, SIGNUP-FLOW-PLAN, CHANGELOG

## Follow-ups and open questions
- Percent-off codes are only applied to a payment by Cashfree (`firstPaymentPaise`); Razorpay and PayPal charge list price. Also "20% off for 12 months" is wider than what is charged (first payment only). Needs an owner decision before online billing goes live.
