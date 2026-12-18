# Pay link email shows the order, and Pay now works from the customer's account

- **Date:** 2026-12-18
- **Agent:** claude
- **Branch:** `feat/pay-link-account-order` (not merged yet)
- **Area:** domain, web
- **Type:** feature
- **Supersedes:** none (builds on `2026-12-18-claude-order-payment-due-pay-link.md`)

## Summary
The pay-link email was a bare "Pay now" notice, and its button led to a thank-you page that failed with "this order does not need an online payment" for orders the store's team created. The email now carries the full order summary, the button opens the order in the customer's account (sign-in required), and Pay now works for those orders.

## Release note
The "Complete your payment" email now shows the order summary (items, totals, shipping), the same as the order confirmation. Its Pay now button opens the order in the customer's account. After signing in, the customer sees "Pay now to process order" on the order and can pay online. This also fixes the "this order does not need an online payment" error for orders you create yourself.

## What changed
- `packages/domain/src/system/email-templates.ts`, `email-classes.ts`, `email.ts`: new `order_payment_request` template (order summary, "Pay now" button to `/account/orders/<id>`). `jobs.ts` sends it instead of the plain notice.
- `packages/domain/src/payments/online-checkout.ts`: an unpaid order with a "manual" payment record (made by the store's team) moves to the store's own gateway when the customer starts paying (Razorpay for rupee orders, else Stripe, else PayPal). `isOnlinePaymentAvailable` tells the page whether to show the button. With no gateway set up the message says online payment is not available for the store.
- `apps/web/.../account/(dashboard)/orders/[id]/page.tsx`: "Pay now to process order" beside the order header for an unpaid order when a gateway is ready; it uses a 3-hour order token that only starts this order's payment. `PayNowButton` takes a label and a compact mode.
- `AccountGate.tsx`: the sign-in text mentions making a payment. After sign-in the same page opens.

## Decisions and trade-offs
- The order page in the account needs an account with a verified email or phone (existing rule in `ownedBy`), so a customer with no account registers and verifies first.
- Removed the `page` option from `mintOrderViewUrl` that the previous change added; it is no longer used.

## Verification
- Ran: domain and web typecheck pass; `email-templates.test.ts` 20 pass (new payment request test). New int test in `order-phase2.int.test.ts` for the Pay now refusal message.
- NOT verified: a real payment through a gateway, the email arriving, the account page in a browser, and the int test locally (Docker Desktop hung; CI runs it on `main`).
- Modern Web Guidance: not applicable (existing button and text, no new platform feature).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [ ] `progress.md` not needed

## Follow-ups and open questions
- Try the full path on the dev store with a Razorpay test key: create a pending order, open the email, sign in, pay.

## Definition of done
See Verification.
