# ADR-062: B2B ordering (price lists, purchase and sales orders, part payments, claims)

Status: accepted (owner, 2026-12-12). Plan: `docs/B2B-PRICE-LISTS-PLAN.md`.

## Context
Merchants sell to other businesses. The buyer sends a purchase order at their own prices, the seller answers with a sales order (charges and payment terms added), money arrives in full, in part or on credit, and damaged goods are deducted after delivery. The retail checkout assumes one full payment and an order created at once.

## Decision
1. **A separate deal record** (`b2b_orders`) carries the PO and sales order. The ordinary order is created only when the buyer places it, by the existing admin order service, at exactly the agreed prices, inside one transaction with the B2B record. No stock is held before that.
2. **A separate payment ledger** (`b2b_payments`) holds part payments, reported bank transfers and refunds. Retail `payment_intents` and settlement are unchanged; the Razorpay settle function hands a payment with no intent to the B2B ledger. The order's `payment_status` is kept in step and gains `partially_paid`.
3. **An unverified bank reference places the order but never releases goods.** The fulfilment state machine refuses to ship a B2B order until the advance (or, for "before dispatch" terms, the total) is verified.
4. **Claims issue a value credit note** split into taxable value and GST as each line was charged. One tax invoice per order stays (ADR-054).
5. **Trade prices are read per request behind a signed-in, verified contact** of an active company. They never reach a guest, feeds or agent endpoints. **Amended 2026-12-13:** a signed-in trade buyer also sees their prices on the normal storefront pages. The price list id (from the server session only) is part of the cached loaders' key, so a cached page is shared only by buyers on the same list, never with a guest. Their cart becomes a purchase order, and retail checkout refuses them. A trade buyer cannot buy physical goods at retail from the same sign-in. **Owner decision 2026-12-13:** B2B is for physical goods only. Digital products keep their retail price for a trade buyer and are bought at normal checkout; a mixed cart sends the purchase order first and keeps the digital items.
7. **Added 2026-12-13:** credit limit and overdue hold are checked on the server when a sales order is accepted; statements are computed from orders, payments and claims, never stored as a second balance.
6. Permissions reuse existing ones: `customers.*` for companies, `products.*` for price lists, `orders.*` (and `orders.refund`) for deals, `checkout.manage` for settings.

8. **Added 2026-12-13:** B2B is included from the Growth plan and above (`plans.features.b2b`), enforced in the domain services. A lower plan keeps its data, can read and delete it and finish orders already placed, and takes no new trade business; its trade buyers are ordinary shoppers.
9. **Added 2026-12-13:** the buyer can confirm receipt once the whole order is dispatched; that also marks it delivered. A trade buyer's listing filter and price sort use their own prices.

10. **Added 2026-12-13:** money verified before the tax invoice gets a receipt voucher (and its return a refund voucher), numbered per financial year, for GST-registered sellers (CGST Act s.31(3)(d), (e)). Claim credit notes reverse the tax invoice's own lines, without a GST adjustment after the s.34(2) time limit.

11. **Added 2026-12-13 (owner):** one conversation per deal (`b2b_messages`, written by both sides, each message emailed or alerted to the other); purchase order **drafts** that only the buyer sees and that take their number when sent; merchant **cancel, archive and delete**. Cancel is allowed until dispatch (a placed order is cancelled through the ordinary order, and confirmed money becomes due back). Only finished orders are archived, and only archived ones deleted. Deleting a placed deal deletes its ordinary order, invoices and book entries by the same rule as the Orders page. Companies, price lists and statement lines carry readable ids (`BCCID-`, `BCPL-`, `BCTX-`) from `number_sequences`, never reused.

## Consequences
- Freight, packing and other charges are stored separately on the deal and added together as the order's shipping amount, so they are taxed with the goods' highest rate and print as shipping on the invoice.
- Prices follow the store's tax mode; a list cannot be tax-exclusive on its own.
- Accepted claims are not yet posted to the finance ledger, and a refund due cannot be carried to a later order.
- An online payment does not hold stock. If stock has gone when it lands, the money stays recorded and the merchant is told.
- Shoppers cannot cancel or return a B2B order through the retail account.
