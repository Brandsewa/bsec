# Manual order discount: paise allowed, and the reason shows on the order

- **Date:** 2026-12-18
- **Agent:** claude
- **Branch:** `fix/manual-discount-decimals` (not merged yet)
- **Area:** domain, contracts, admin
- **Type:** fix
- **Supersedes:** none

## Summary
The create-order page rejected a manual discount such as 731.11 because the amount field only accepted whole numbers. The reason typed for a manual discount was only kept in the audit log, so the order showed just "Discount".

## Release note
When you create an order you can now enter a manual discount with paise (for example 731.11). The reason you give for the discount now appears on the order's timeline and next to the Discount line in the order summary.

## What changed
- `apps/admin/src/routes/_store/orders_.new.tsx`: the discount amount field takes two decimals (`step="0.01"`). The amount was already stored in paise, so no server change was needed.
- `packages/domain/src/admin/orders.ts`: creating an order with a manual discount adds a timeline event ("Manual discount of 731.11 applied: reason"); the order detail returns `manualDiscountReason` from the audit log.
- `packages/contracts/src/admin.ts`: `manualDiscountReason` on the order detail (nullable, default null).
- `apps/admin/src/routes/_store/orders_.$orderId.tsx`: the Discount line shows the reason when no coded discount applies.

## Decisions and trade-offs
- The reason is read from the existing audit log row rather than a new column, so no migration. Orders created before this change show the reason on the summary line but have no timeline event.

## Verification
- Ran: contracts, domain and admin typecheck pass. New int tests in `order-phase2.int.test.ts` (reason in timeline and detail; a Rs 731.11 flat discount).
- NOT verified: the screen in a browser.
- Modern Web Guidance: not applicable (an `input` attribute change, no new platform feature).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [ ] `progress.md` not needed

## Follow-ups and open questions
- None.

## Definition of done
See Verification for what was and was not run.
