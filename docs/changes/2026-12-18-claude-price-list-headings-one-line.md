# Price list items: headings on one line

- **Date:** 2026-12-18
- **Agent:** claude
- **Branch:** `fix/price-list-headings-one-line` (not merged yet)
- **Area:** admin
- **Type:** fix
- **Supersedes:** none (follows `2026-12-18-claude-price-list-items-wide.md`)

## Summary
After the table went full width, wrapped headings left the header row uneven. Headings are back on one line: shorter names ("Price", "Qty slabs", "Qty override"), fixed widths that give the other columns room, and a narrower Product column.

## Release note
On a price list's item table, the column headings now sit on one line and line up. "Product price" is now "Price", and "Quantity slabs" and "Quantity override" are "Qty slabs" and "Qty override".

## What changed
- `apps/admin/src/routes/_store/b2b/price-lists_.$id.tsx`: no-wrap headings, renamed headings, new column widths, table minimum width 80rem (the table scrolls sideways below that).

## Verification
- Ran: the push gate (typecheck, lint, fast tests).
- NOT verified: the screen in a browser.
- Modern Web Guidance: not applicable (existing layout classes only).

## Docs updated
- [ ] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`, `progress.md`: not needed

## Follow-ups and open questions
- None.

## Definition of done
See Verification.
