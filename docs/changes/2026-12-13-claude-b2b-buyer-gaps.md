# B2B: buyer receipt, trade details on the product page, buyer-price sorting, Growth-plan gate

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/b2b-buyer-gaps`  (merged in #419, 7b1c0a12)
- **Area:** db, domain, contracts, web, admin, docs
- **Type:** feature
- **Supersedes:** the two limits of `2026-12-13-claude-b2b-storefront-and-later.md` (price filter and sort on retail prices) and the open mini cart label of `2026-12-13-claude-b2b-trade-cart-offers.md`

## Summary
Closes five B2B gaps. The one with effect on existing stores: B2B now needs the Growth plan or above (owner decision 2026-12-13). Stores on other plans lose it on deploy but keep their data.

## Release note
Your trade buyers can now confirm they received an order, see the public price next to theirs with minimum quantity, case size and quantity prices on the product page, and sort and filter by their own prices. B2B ordering is now part of the Growth plan and above; on other plans your B2B records are kept.

## What changed
- **Mini cart:** a trade buyer with goods in the cart sees "Submit purchase order" (same words as the trade cart page) linking to `/cart`. A cart with only digital items keeps the checkout button. `StorefrontCart.purchaseOrder`.
- **Receipt:** `b2b/receipt.ts` `confirmGoodsReceived`, `POST /api/storefront/b2b` action `received`, a card on the trade order page once the whole order is dispatched. Recorded once on `b2b_orders.received_at` / `received_by`, with an order event, an audit row and a `store_b2b_reply` alert. Admin order page shows "Buyer confirmed receipt".
- **Product page:** a variant under a trade price list carries `trade` (public price, minimum, case size, slabs, scheme). The public price is struck through, `TradeTerms` lists the rules (lazy chunk), and the quantity stepper starts at the minimum and moves by the case size (retail stays 1 to 10). Structured data and the view-item analytics event now use the public price on a trade buyer's page too.
- **Listings:** for a trade buyer, price sort, price filter and the slider range use their unit prices at quantity 1 (all-products, category and collection pages).
- **Plan gate:** `plans.features.b2b` (growth and pro true, starter false), `b2b/entitlement.ts`. Refused on other plans: B2B settings, price lists and their items and import, companies, contacts, orders for a company, preview and send of a sales order. A trade buyer there is an ordinary shopper (no trade prices, no purchase orders), and balance reminders stop. The admin explains it on the B2B pages.
- Migration `0146_b2b_plan_and_receipt` (two plan features, two nullable columns).

## Decisions and trade-offs
- **A receipt confirmation also marks a fully dispatched order delivered** (through the normal fulfilment path). That starts the claim window and any "on delivery" due date, so a buyer can report damage straight away. No money moves.
- **What a lower plan can still do:** read and delete B2B records, and finish orders already placed (record and check payments, answer claims, create an order whose advance is already in). Blocking those would strand money, and dispatch is blocked until a payment is checked.
- **But the buyer of such a store cannot open the order online** (the same as switching B2B off today). The store records their payments by hand.
- Listing prices are worked out in TypeScript from the existing price book and passed to the query (`array_position` / `in`), so no new SQL price function. When price matters it loads every listed variant once per uncached trade listing; fine for catalogs of a few thousand variants, and worth revisiting above that.
- The struck-through public price is the product's standard price, not a State Pricing price (trade buyers have no state scope).
- The public pricing page and plan comparison table were not edited; the owner can add B2B there in Super Admin > Plans.

## Verification
- Ran: `pnpm typecheck` pass, `pnpm lint` no errors (warnings already there). Real-database `b2b.int.test.ts` 19 of 19, with new tests for the product page fields, sort and filter (all-products and category, with and without a filter menu), receipt, and the plan gate. Full domain, db and web results are in the pull request.
- Exercised by hand on a local throwaway store: trade buyer product page (price, struck price, rules, slabs, stepper), add to cart, mini cart at 375 px, confirm receipt at 375 px, price sort on all-products; admin order badge and the lower-plan notice on price lists.
- NOT verified: keyboard-only pass, reduced motion, a production build's CSP, the product page JavaScript size (CI checks the budget), the other admin pages' lower-plan state on screen, emails.
- Modern Web Guidance: `accessibility`, `responsive-table` (the slab table has a caption and scoped headers). **Looked up after writing, not before**, as section 3a asks. `legacy-scan` on `components/product`, `components/account/b2b`, `components/storefront`, admin `components/b2b` and `routes/_store/b2b`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migrations, section 29)
- [x] ADR-062 (amended)
- [x] `docs/B2B-PRICE-LISTS-PLAN.md` (section 9)
- [ ] `DEPLOYMENT.md` not needed: no new variables or services
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- **Before deploy:** check the plan of every store using B2B, the demo store `brandsewa` included. The repo does not record its plan; new stores default to Starter.
- A store that signed up on Starter keeps B2B data it can no longer use until it upgrades.
- Notion not updated (not part of this task).

## Definition of done
Gate and tests as above; docs updated; no secrets or generated files; Notion not updated.
