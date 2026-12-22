# ADR-035: Promotions and free periods for store subscriptions

- **Status:** Accepted
- **Date:** 2026-10-17
- **Plan reference:** `docs/ADMIN-SUPERADMIN-POLISH-PLAN.md` (SA-05), ADR-014 (platform billing is separate from store checkout)

## Context
To onboard early customers the platform needs discounts and free stores for a limited time. Platform billing is not live yet (no platform provider credentials), so the design must work without a provider and still make later billing correct.

## Decision (owner decisions, 2026-10-17)
1. **Promotions** are platform-level rows (`promotions`, migration 0067): a code, a kind (`percent_off` or `free_months`), a duration of **1 to 12 months** (hard cap, also a database CHECK), optional plan restriction, redemption limit and validity window. Terms never change after creation; only the owner can create or change promotions.
2. **Grants** (`tenant_promotions`): a store receives a promotion by **promo code at signup** (redeemed inside the provisioning transaction, so a bad code creates nothing) or by the **platform owner** from the store's Billing tab (an existing promotion or custom terms, for example a free year). **One active promotion per store** (unique index). A store **keeps its promotion if it changes plan**.
3. **Prepaid terms:** a subscription is prepaid for 6, 12 or 36 months. A promotion discounts **only the first 12 months** of the term (never more months than the term); every other month is list price. `quoteTerm` (`packages/domain/src/saas/promotion-math.ts`) is pure and tested, and the Super Admin grant dialog shows the quote. **No GST for now**: quotes carry `taxPaise: 0` so tax can be added later.
4. **End of a free period:** a timer in the platform service (`endDuePromotions`, hourly, `PROMOTION_SWEEP_INTERVAL_MS`) ends due grants. A free period that ends while the store has not started paying (no provider subscription) **suspends the store with the reason "Free period ended. Choose a plan to continue."**; a discount simply returns to list price. Every grant, cancel, redeem and end writes `platform_audit_logs`.
5. **Roles:** create, change, grant and cancel require `platform_owner` (enforced in the domain service and the route); staff can read promotions and quotes.

## Consequences
- Billing code (later) reads the active grant and `quoteTerm`; it must not re-derive discounts.
- Reminder emails 30 and 7 days before a free period ends are not built (email delivery is not live); the end-of-period suspension is.
- A store that is suspended by this rule is restored by choosing a plan or by staff restoring it.

## Alternatives considered
- **Coupon codes inside the provider (Razorpay offers):** billing is not live and the provider is not the source of truth. Rejected for now.
- **A "comped" subscription state only:** cannot express a time-limited free period or a discount. Rejected.

## Addendum (owner decision, 2026-12-21)
1. **Lifecycle.** A promotion nobody has used can be edited in full, terms included. Once a store has used it (a code redemption or a grant) its terms are frozen and only the on/off switch works. To change the terms the owner archives it, deletes it and creates a new one. A promotion is **archived before it can be deleted**, an archived promotion is always off and cannot be redeemed or granted, and delete is refused while a store is still on it. Grants keep their terms and the code they were granted under (`tenant_promotions.promotion_code`) after the promotion is deleted.
2. **Lifetime free** (`kind = lifetime_free`) is the one exception to the 12-month cap: a store that redeems or is granted it never pays, on any plan. The grant stores `ends_at = 9999-12-31` so every "still running" check keeps working, and `duration_months = 12` only to satisfy the CHECK. Granting moves the store's subscription to `comped` (active, no period end, full plan tier) and reopens a store paused only for want of a plan; cancelling the grant puts the store in the lapsed-trial state (grace period, then paused). A store that pays through a gateway subscription is refused until that subscription is cancelled, so nobody is charged while "free". Only the platform owner can create, grant, cancel, archive or delete.


## Addendum 2 (owner request, 2026-12-22)
1. **A free period replaces the trial.** Free months (or 100% off) from signup, staff or Plan and billing set the subscription to `trialing` until the period ends. When it ends without payment set up, the store is asked to choose a plan and gets the usual grace period before it is paused. This replaces decision 4 (suspend at once).
2. **Payment subscriptions and free terms.** A checkout that was started but never approved is cancelled and unlinked automatically. An approved subscription is cancelled only when asked for (`cancelSubscription` on the grant, or the Cancel subscription button); if the gateway refuses, nothing changes. An owner adding a free code must cancel the subscription first.
3. **Codes after signup.** A store owner can apply a code in Plan and billing (`admin.planAndBilling.redeemPromo`), once per code and store, one active promotion at a time. A discount code is only for a store that has not paid yet.

## Addendum 3 (owner request, 2026-12-22): charging percent-off codes
- **Razorpay** can only discount a subscription through an *offer* created in its Dashboard (no API to create one). The promotion stores the offer id for test and for live mode (`razorpay_offer_id_*`), editable even after stores have used it, and it is sent as `offer_id` when the subscription is created. The offer itself sets the percentage, the number of billing cycles and the payment methods; keeping them equal to the promotion is on the person who creates it.
- **PayPal** here is a one-off order per period, so the order amount is reduced (a yearly order: only the promoted months).
- **Never charge more than promised:** Razorpay without an offer id, on yearly billing or in US dollars, and Cashfree when the first charge is deferred, refuse the checkout with a message instead of charging list price. Cashfree still discounts only the first payment when it charges at once.
