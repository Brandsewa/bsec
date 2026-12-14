# B2B purchase order: white cards and compact item rows

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `fix/b2b-po-summary-cards` (merged in #430, `859a650a`; deployed)
- **Area:** web
- **Type:** fix
- **Supersedes:** none

## Summary
On the live store the cards on the purchase order page were see-through with near-black borders, and the item rows were loose. The earlier change used `--color-foreground`, which the storefront does not define there, so the whole colour was dropped.

## Release note
Your trade buyers' purchase order page has cleaner white cards and more compact order lines.

## What changed
`TradeCartView.tsx`: cards use the checkout's `bs-panel`; each line is name, quantity and remove on one row, details and total on the next; a smaller quantity control; no sideways scrollbar.

## Verification
- Deploy: the first attempt failed because the runner could not connect to Coolify (curl timeout); re-running the deploy job succeeded.
- Ran: `pnpm lint`, web typecheck, production build, pre-push gate.
- Rendered the component to a static page with the built stylesheet and checked it at 1440 px and 375 px (no live data, no clicking).
- NOT verified: interaction on a running store (Docker unresponsive).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` / not needed
