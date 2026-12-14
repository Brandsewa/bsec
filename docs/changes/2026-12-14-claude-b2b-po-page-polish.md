# B2B purchase order page matched to checkout

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `feat/b2b-po-page-polish` (merged in #429, `10d95b63`; deployed)
- **Area:** web
- **Type:** feature
- **Supersedes:** none

## Summary
The owner checked the new B2B cart in production and asked for it to follow the retail checkout more closely.

## Release note
Your trade buyers' purchase order page now follows your checkout: one billing and shipping card with a "different address" tick box, clearer quantity buttons, and a collapsible order summary on phones.

## What changed
`apps/web/src/components/account/b2b/TradeCartView.tsx`:
- Two equal columns; cards tinted from the store's own colours.
- Company tax ID is always shown, with a note when none is recorded.
- One "Billing & Shipping Address" card; ticking "Ship to a different address?" adds a shipping card. Unticked, the order ships to the billing address; it starts ticked when the buyer's default delivery address differs.
- PO number and note sit without a card.
- Quantity has visible minus and plus buttons; remove is an X.
- On a phone the order summary is collapsed, as on checkout.

## Verification
- Ran: `pnpm lint`, web typecheck, `pnpm docs:check` and the pre-push gate.
- NOT verified: not opened in a browser (Docker was unresponsive and the owner said to proceed); no Modern Web Guidance scan, no new tests.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` / not needed
- [ ] ADR not needed

## Definition of done
Gate only; see Verification.
