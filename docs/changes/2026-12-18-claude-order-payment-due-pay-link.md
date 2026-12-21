# Create order: "Payment due" option, and the pay link is now emailed

- **Date:** 2026-12-18
- **Agent:** claude
- **Branch:** `fix/order-payment-due` (not merged yet)
- **Area:** domain, contracts, admin
- **Type:** fix
- **Supersedes:** none

## Summary
"Payment pending (pay link)" on the create-order page never sent anything: the order was saved as pending and the API returned a made-up link (`https://<tenant-id>.bcom.si/checkout/pay/<id>`) that nothing used or sent. Now the customer is emailed a real "Pay now" link. A new "Payment due (no link sent)" option records that payment is owed without contacting the customer.

## Release note
When you create an order with "Payment pending (pay link)", the customer now receives an email with a Pay now button (it only works if the store has online payment set up). A new option, "Payment due (no link sent)", creates the order with payment still owed and sends nothing; mark it paid from the order page when the money arrives. The order timeline says "Payment due".

## What changed
- `packages/domain/src/admin/orders.ts`: `paymentOutcome` accepts `due` (same stored state as pending, plus an `order.payment_due` timeline event). `pending` queues `order.created` with `paymentRequest: true` after the order is saved, unless the order is back-dated, B2B, or has no email. The made-up `payLink` was removed from the result and the contract.
- `packages/domain/src/jobs.ts`: `handleOrderCreatedJob` has a `paymentRequest` branch: skips if already sent, paid or cancelled; mints a 30-day order link to the order's thank-you page (which has Pay now) and sends a `notice` email, once per order (`order_pay_link_<id>`). No conversion event is sent for it.
- `packages/domain/src/system/email-context.ts`: `mintOrderViewUrl` takes `page: "view" | "pay"`.
- `apps/admin/src/routes/_store/orders_.new.tsx`: the new radio option.

## Decisions and trade-offs
- No new payment status: "due" is stored as `pending` so the state machine, reports, labels and "Mark paid" work unchanged; only the timeline tells them apart.
- Reused the `order.created` queue instead of adding one, so the worker needs no change.
- Pay now works only for stores with online payment ready; otherwise the page cannot take payment (not changed here).

## Verification
- Ran: contracts, domain, admin typecheck pass. New int test in `order-phase2.int.test.ts` (pending queues one pay-link job, due queues none and writes the timeline event).
- NOT verified: the email actually delivered, the screen in a browser, and the int test locally (Docker Desktop was hung; CI heavy shards run it on `main`).
- Modern Web Guidance: not applicable (one more radio option in an existing group).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [ ] `progress.md` not needed

## Follow-ups and open questions
- Confirm delivery on a real store once merged (email service must be configured).

## Definition of done
See Verification.
