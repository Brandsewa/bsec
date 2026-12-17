# One Adjustment section on the order page, sales channel card

- **Date:** 2026-12-17
- **Agent:** claude
- **Branch:** `fix/order-adjustments` (merged in #444, 4ab97740)
- **Area:** db, contracts, domain, web (API), admin
- **Type:** feature
- **Supersedes:** the Shipping adjustment card (2026-12-16) and the Additional costs card

## Summary
Owner revision: one "Adjustment" card with an Add adjustment button replaces Additional costs and Shipping adjustment. Types: Shipping cost, Damage and claims, Other, each add or subtract, each with remarks. Internal only; feeds the profit card, analytics and the books. The sales channel selector has its own card above Customer.

## Release note
Orders: the Additional costs and Shipping adjustment cards are now one Adjustment card. Add an adjustment for shipping cost, damage and claims or anything else, add or subtract, with remarks. It never shows to the customer or on invoices, and counts in profit, analytics and your books. The Sales channel setting has its own card above the customer.

## What changed
- Migration `0152_order_adjustments` (`order_adjustments`, RLS forced; copies old shipping adjustments in).
- `addOrderAdjustment` and `removeOrderAdjustment` replace `setOrderShippingAdjustment`; `admin.orders.addAdjustment` and `removeAdjustment`.
- Profit: shipping rows change shipping cost, the others are order costs; analytics reads the table.
- Books: each adjustment posts operating expense vs bank (reversed for a subtraction); removing or deleting the order reverses it.
- UI: `OrderAdjustments` in `components/order-costs.tsx`; channel card in `orders_.$orderId.tsx`.

## Decisions and trade-offs
- Costs already recorded as expenses are not converted; they stay in Expenses and are listed in the same card (removable).
- Migrated shipping adjustments are not posted to the books (they never were).
- Books use the same account pair as the old order costs (bank paid).
- Sales channel card sits above the Customer card (right column on desktop).

## Verification
- See the PR for commands and counts. NOT verified: no screen opened in a browser.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 28, migration 0152)
- [ ] ADR and `DEPLOYMENT.md` not needed
- [x] `progress.md`

## Follow-ups and open questions
- Old expense-based costs could be converted into adjustments in a later step.
