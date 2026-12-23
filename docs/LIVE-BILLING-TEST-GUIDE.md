# Live subscription and refund test guide

For the platform owner. Gateway rules behind it: Razorpay's daily plans need at least 7 days ([plans](https://razorpay.com/docs/api/payments/subscriptions/create-plan)); Cashfree can charge daily with UPI AutoPay ([UPI AutoPay](https://www.cashfree.com/docs/payments/subscription/upi-autopay)). A Cashfree cycle of 2 or 3 days can be typed in but Cashfree does not document it, so test with **1 day**: three days gives three charges.

## A. Start these now (some take days)

- [ ] Razorpay: Subscriptions enabled in **live** mode. Later, for USD: International Cards activated.
- [ ] Cashfree: live account approved; ask their support to **activate UPI AutoPay** (sandbox and production).
- [ ] Accountant: test charges are **real GST invoices** (`BS/<year>/...`); refunds make credit notes (`BS-CN/<year>/...`). Confirm that is fine.
- [ ] Send yourself any platform email and check it arrives. If it does not, fix email first.
- [ ] A phone with a UPI app, and a card.
- [ ] A database backup; note the time.

## B. Rehearse in test mode (one day)

1. **Super Admin > Integrations > Platform billing.** Billing on, mode **Test**, save the Razorpay test keys and webhook secret and the Cashfree sandbox keys.
2. In each gateway dashboard add the webhook URL shown on that gateway's page.
   - Razorpay events: `subscription.authenticated`, `.charged`, `.pending`, `.halted`, `.cancelled`, `.completed`, `.resumed`, `.activated`, `payment.failed`.
   - Cashfree (subscription webhooks): `SUBSCRIPTION_AUTH_STATUS`, `SUBSCRIPTION_PAYMENT_SUCCESS`, `SUBSCRIPTION_PAYMENT_FAILED`, `SUBSCRIPTION_STATUS_CHANGED`.
3. **Super Admin > Billing test.** Cashfree: ₹100, every 1 day, tick one store. Razorpay: ₹100, every 7 days, tick a **different** store. Save both.
4. **Integrations > Platform billing: sync plans** (creates the 7-day Razorpay plan). Repeat after any price or cycle change, and again in live mode.
5. In each test store: **Settings > Plan and billing > Pay for your plan**, choose the "Billing test" plan, pay with test details. A test plan charges at once, even during a trial.
6. Razorpay dashboard: **Charge this now** (within 3 days of the card token) once as success; then four times as failure to reach `halted`.
7. **Super Admin > Refunds:** refund one test invoice in part, then the rest. Download the credit note. Check the store's Invoices tab shows it.

Go on only when every step behaved.

## C. Live test

1. **Super Admin > Billing test:** switch on **Limit live payments to test stores** first.
2. **Platform billing:** save the live keys and webhook secret (you type them; no agent does), mode **Live**. Add the webhooks in the live dashboards. Sync plans again.
3. Cancel the test-mode subscriptions in both stores (Plan and billing, or **Reset billing** for those two stores). Test subscriptions do not work with live keys.
4. Subscribe both stores to their test plan with real money.

### Cashfree, daily (about 5 days)

| Day | Do and expect |
|---|---|
| 0 | Approve the UPI mandate. |
| 1, 2, 3 | ₹100 charged each day. Check the list below after each. |
| 3 | **Refund** that day's charge from Super Admin > Refunds. Money arrives in 5 to 7 working days. |
| 4 | Make the charge fail (pause the mandate in the UPI app). Expect "past due", the failure notice and, after the grace period, the restriction. |
| 5 | Cancel the subscription. No further charge. |

### Razorpay, weekly (two weeks)

| Day | Do and expect |
|---|---|
| 0 | Card mandate approved, first ₹100 charged. |
| 7 | Second charge. Refund part of it. |
| 14 | Third charge. Then cancel: nothing on day 21. |

### After every charge, check

- [ ] Gateway dashboard shows one payment of the right amount.
- [ ] Super Admin webhook log: processed, not failed.
- [ ] Super Admin > Invoices & transactions, and the store's Invoices tab: one invoice; PDF opens.
- [ ] "Payment received" notice in the store (bell and email) and for platform staff.
- [ ] The store's end date moved by one cycle.
- [ ] Settlement to your bank (a few days later).

## D. USD, after INR passes

Razorpay international cards only (PayPal here is a one-off order and never renews). Use a store whose country is outside India, give the Razorpay test plan a USD price, sync plans, tick the store, pay with an international card. Check the USD amount, that the invoice has no GST, and INR settlement.

## E. Close

1. Cancel every test subscription; confirm none is active in either dashboard.
2. Billing test: untick all stores and save; turn the lock **off**.
3. Refund remaining test charges; give your accountant the credit notes.
4. Check real plan prices, sync live Razorpay plans, create live offers for percentage codes.
5. **Reset billing** for all stores, then ask owners to subscribe.

## If something goes wrong

- **Refund stuck "Pending":** press **Check status**. It is safe: the same refund cannot be paid twice.
- **Refund refused (old payment, no balance):** pay it by bank or UPI, then record a **manual** refund with the reference.
- **Charged but no invoice:** look in the webhook log for a failed delivery and resend it from the gateway.
- **Anything charging that should not:** cancel it in the gateway dashboard first, then look into it.
- A refund does **not** stop future charges unless you tick "Also cancel the subscription".
