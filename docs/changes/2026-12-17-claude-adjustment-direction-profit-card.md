# Order adjustments: add is money in, subtract is a cost; the profit card lists them

- **Date:** 2026-12-17
- **Agent:** claude
- **Branch:** `worktree-merchant-fixes` (not merged yet)
- **Area:** db, domain, contracts, admin
- **Type:** fix
- **Supersedes:** none (corrects `2026-12-17-claude-order-adjustments.md`)

## Summary
The adjustment form read "Add" as a cost and "Subtract" as a saving, the opposite of how the owner thinks. On a real order the shipping extra (Rs 907.80) was stored as a saving, so shipping cost showed Rs 0 and a Rs 1,362 courier claim reduced profit. Add now means money in (a claim or refund) and Subtract means money out (a cost). The profit card lists each adjustment with its sign.

## Release note
Adjustments now work the way you would expect: "Add" is money coming in (for example a damage claim paid back by the courier) and "Subtract" is money going out (a cost). The Expected profit card shows the real shipping cost (what the customer paid plus any extra shipping you paid) and lists every adjustment below it with a plus or minus. Adjustments you already entered were corrected.

## What changed
- `addOrderAdjustment`: `subtract` stores a positive cost, `add` stores a negative (money in). The stored meaning (positive = cost) is unchanged, so analytics and the profit maths did not change.
- `apps/admin/src/components/order-costs.tsx`: labels "Add (money in)" and "Subtract (cost, money out)", help text, signs in the list (cost is minus, claim is plus).
- `apps/admin/src/components/order-profit-card.tsx`: shipping line with a breakdown (charged plus extra, or courier refund), and an "Adjustments" list with type, remarks and signed amount, including older recorded costs.
- Migration `0154_order_adjustment_direction_fix`: turns round the sign of rows entered through the form (`posted = true`) and posts one correcting ledger entry of twice the amount to each. Rows copied from `orders.shipping_adjustment` (not posted) were already positive = cost and are left alone.

## Decisions and trade-offs
- Shipping adjustments are shown inside the shipping line (not repeated under Adjustments) so they are not read as deducted twice.
- Correction entries are new ledger rows (append-only), not edits.

## Verification
- Ran: `pnpm --filter @bs/contracts --filter @bs/domain --filter @bs/admin typecheck` pass; `order-profit.test.ts` 9 pass; `order-shipping-adjustment`, `analytics-reports`, `order-costs-backdate` int tests 27 pass; the shipping-adjustment file again with the new migration test, 8 pass.
- NOT verified: the screens in a browser; lint and `docs:check`; the full gate.
- Modern Web Guidance: not applicable (text and layout in existing components, no new platform features).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed (no structure change)
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [ ] `progress.md` not needed

## Follow-ups and open questions
- Production rows are corrected by the migration on deploy; check the order in the screenshot afterwards (expected profit about Rs 691).

## Definition of done
Gate not fully run yet (see Verification).
