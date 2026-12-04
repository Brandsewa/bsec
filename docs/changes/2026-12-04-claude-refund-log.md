# Refund log and refund lifecycle (ADR-055, phases 1 and 2)

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `feat/refund-manager` (merged in #363, `6a1ab31a`)
- **Area:** domain, contracts, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Merchants had no screen listing refunds. Orders > Refunds now lists every refund with order, amount, status, method and
reference. Refunds from the order screen now have a lifecycle: only money that has really moved counts as succeeded. ADR-055 (Proposed) has the phases.

## What changed
- `packages/domain/src/admin/refunds.ts` (`listAdminRefunds`, `orders.read`), `admin.refunds.list` contract and handler.
- `apps/admin/src/routes/_store/refunds.tsx`, menu and command palette entry.

- Order screen refunds: a confirmation step; online Razorpay or Stripe refunds are committed as `processing` before the
  gateway call; a refusal is `failed`, no clear answer stays `processing`; other payments are `pending` until
  "Mark as paid" (method, reference, date). Pending can be cancelled; processing can be settled by hand.
- Payment status, ledger posting and the customer email happen only on success. Every step is audited.
- Cash-on-delivery collections can be refunded; several partial refunds are allowed.
- Return and cancellation limits count refunds that are not yet paid out.
- Migration `0123_refund_lifecycle` (two nullable columns on `refunds`).

## Decisions and trade-offs
- Viewing needs `orders.read`, like returns; issuing still needs `orders.refund`.
- Rows written before this change keep `succeeded`.
- Until phase 4, a `processing` gateway refund is settled by staff after checking the gateway dashboard.

## Verification
- Ran: `pnpm typecheck`, `lint`, `docs:check` pass; admin tests 166 pass. Domain heavy suite on a real database: 3363 of 3367 passed on the first run; the 4 failures were tests expecting the old behaviour or missing a fixture, were updated, and their files then passed (1991 tests).
- NOT verified: the screens in a browser (need an admin sign-in); a real gateway (all gateway calls are faked).
- Modern Web Guidance: reuses the shared table kit; no new pattern.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 055
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Phases 3 and 4 in ADR-055. Owner to confirm the cancellation behaviour before phase 3.
- Return and cancellation refunds are still recorded as succeeded. Notion not updated.

## Definition of done
Tests added; no secrets or generated files.
