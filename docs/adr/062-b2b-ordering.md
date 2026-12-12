# ADR-062: B2B ordering (price lists, purchase and sales orders, part payments, claims)

Status: accepted (owner, 2026-12-12). Plan: `docs/B2B-PRICE-LISTS-PLAN.md`.

## Context
Merchants sell to other businesses. The buyer sends a purchase order at their own prices, the seller answers with a sales order (charges and payment terms added), money arrives in full, in part or on credit, and damaged goods are deducted after delivery. The retail checkout assumes one full payment and an order created at once.

## Decision
1. **A separate deal record** (`b2b_orders`) carries the PO and sales order. The ordinary order is created only when the buyer places it, by the existing admin order service, at exactly the agreed prices, inside one transaction with the B2B record. No stock is held before that.
2. **A separate payment ledger** (`b2b_payments`) holds part payments, reported bank transfers and refunds. Retail `payment_intents` and settlement are unchanged; the Razorpay settle function hands a payment with no intent to the B2B ledger. The order's `payment_status` is kept in step and gains `partially_paid`.
3. **An unverified bank reference places the order but never releases goods.** The fulfilment state machine refuses to ship a B2B order until the advance (or, for "before dispatch" terms, the total) is verified.
4. **Claims issue a value credit note** split into taxable value and GST as each line was charged. One tax invoice per order stays (ADR-054).
5. **Trade prices are read per request behind a signed-in, verified contact** of an active company. They are never written into cached pages, JSON-LD, feeds or agent endpoints. Buyers order from `/account/trade`, not from the public product pages.
6. Permissions reuse existing ones: `customers.*` for companies, `products.*` for price lists, `orders.*` (and `orders.refund`) for deals, `checkout.manage` for settings.

## Consequences
- Freight, packing and other charges are stored separately on the deal and added together as the order's shipping amount, so they are taxed with the goods' highest rate and print as shipping on the invoice.
- Prices follow the store's tax mode; a list cannot be tax-exclusive on its own.
- Accepted claims are not yet posted to the finance ledger, and a refund due cannot be carried to a later order.
- An online payment does not hold stock. If stock has gone when it lands, the money stays recorded and the merchant is told.
- Shoppers cannot cancel or return a B2B order through the retail account.
