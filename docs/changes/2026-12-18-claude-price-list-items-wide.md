# Price list items: full-width card, readable headings, pager at the top

- **Date:** 2026-12-18
- **Agent:** claude
- **Branch:** `fix/price-list-items-wide` (not merged yet)
- **Area:** admin
- **Type:** fix
- **Supersedes:** none

## Summary
On a price list's page the Item prices table sat in the standard page width, so its many columns were cramped and "Quantity override" ran into "Hide". The page is now full width (with the usual side padding), the headings wrap, and the page count and Previous/Next sit above the table opposite the search box.

## Release note
The price list page uses the full screen width, so the item prices table has room for all its columns and the column headings no longer overlap. Page controls now sit at the top of the table, opposite the search box, and show even when the list fits on one page.

## What changed
- `apps/admin/src/routes/_store/b2b/price-lists_.$id.tsx`: `PageContainer size="full"`; column headings wrap (`whitespace-normal`); a wider Quantity override column; search and pager share a row above the table (the bottom pager stays).
- `apps/admin/src/components/b2b/b2b-parts.tsx`: `Pager` takes `alwaysShow`; other screens keep hiding it when there is one page.

## Verification
- Ran: admin typecheck and eslint on the two files pass.
- NOT verified: the screen in a browser at 375 px and desktop.
- Modern Web Guidance: not applicable (existing layout classes only).

## Docs updated
- [ ] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`, `progress.md`: not needed

## Follow-ups and open questions
- None.

## Definition of done
See Verification.
