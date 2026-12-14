# B2B cart page laid out like checkout

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/b2b-cart-checkout-layout` (merged in #427, `f80016fe`; deployed)
- **Area:** web
- **Type:** feature
- **Supersedes:** none

## Summary
A trade buyer's cart was a plain list with two fields. The owner asked for it to look and work like checkout.

## Release note
Your trade buyers' cart now looks like checkout: their business details, billing and delivery address on the left, the order summary on the right, with an option to save it as a draft.

## What changed
- `components/account/b2b/TradeCartView.tsx`: two columns; business details, bill to, ship to (default saved address, or another through the same pop-up as "Create purchase order"), PO number and note; order summary with pictures and quantities.
- Save as draft from the cart (`/api/storefront/b2b` `draft` accepts `fromCart`).
- A cart order now goes to the buyer's default saved address, as the pop-up does, instead of always the company's.
- `PurchaseOrderFields.tsx` removed (no longer used).

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` and the pre-push gate.
- NOT verified: the page was not opened in a browser (owner asked to check it in production); no Modern Web Guidance scan or new tests. It reuses the dialog and field patterns of the existing B2B pop-up.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` / not needed (no route, table or contract change)
- [ ] ADR not needed

## Follow-ups and open questions
- None.

## Definition of done
Gate only; see Verification.
