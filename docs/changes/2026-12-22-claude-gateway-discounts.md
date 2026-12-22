# Percent-off promo codes are charged on Razorpay and PayPal

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/gateway-discounts` (not merged yet)
- **Area:** db, domain, contracts, superadmin, admin
- **Type:** fix
- **Supersedes:** none

## Summary
A percent-off code showed a discount at signup but Razorpay and PayPal charged the list price. Razorpay now gets the promotion's Dashboard offer with the subscription, PayPal gets a smaller order, and a checkout that cannot honour the discount stops instead of charging full price.

## Release note
Percentage promo codes now come off your payments (monthly billing on Razorpay, or PayPal).

## What changed
- Migration `0159_promotion_razorpay_offer` (expand only). Super Admin promotion drawer: offer ID fields for test and live, a warning in the list while none is set.
- `changeTenantPlan`: `offer_id` for Razorpay; reduced amount for PayPal; refusals as in ADR-035 addendum 3.
- **Operator step:** for each percent-off code, create an offer in the Razorpay Dashboard (Subscriptions offer; same percentage; limited to that many billing cycles; card and UPI) and paste its ID into the promotion. Test and live offers are separate.

## Decisions and trade-offs
- Razorpay offers cannot be created by API (vendor docs), so the ID is pasted by hand.
- A store-specific percent grant (custom terms, no saved promotion) has no offer and cannot pay by Razorpay; use a saved promotion.

## Verification
- Ran: typecheck and lint (db, domain, contracts, admin, superadmin); real-DB billing, Cashfree, promotions and signup suites 48 pass (2 new, faked gateways); platform audit and read suites 152 pass.
- By hand (local): offer ID saved on a used promotion, warning cleared.
- NOT verified: a real Razorpay offer or PayPal order in sandbox. No live keys used.

## Docs updated
- [x] ARCHITECTURE, ADR-035, CHANGELOG

## Follow-ups and open questions
- Test once with a real Razorpay test-mode offer before relying on it.
- PayPal orders are still charged immediately even during a trial, and do not renew (pre-existing, ADR-040 and ADR-046).
