# Additional costs in their own card, tidier profit card

- **Date:** 2026-12-08
- **Agent:** claude
- **Branch:** `fix/order-cost-profit-cards` (merged in #394, fca2769f)
- **Area:** admin
- **Type:** fix
- **Supersedes:** the cost listing layout of `2026-12-08-claude-order-page-revisions.md`

## Summary
Owner layout feedback on the order page after #393.

## Release note
Additional costs now have their own card under the order Summary, and the profit card reads from the costs down to your expected profit and margin.

## What changed
- "Additional costs" card laid out like Summary; remove icon sits before the amount.
- Profit card titled "Expected profit": cost notes, the four figures, then margin and profit on one line.

## Decisions and trade-offs
The title always says "Expected profit" (it rests on an assumed shipping cost), so the "Expected" badge is gone.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`, `pnpm test:affected`.
- Order page viewed in a headless browser with mocked API data at 1440 px and 375 px.
- Modern Web Guidance: layout only, reuses `@bs/ui` Card. `legacy-scan` of `apps/admin/src`: 0 findings.

## Docs updated
- [x] `progress.md`; others not needed (layout only)

## Follow-ups and open questions
None.

## Definition of done
Gate as above; no secrets or generated files in the diff.
