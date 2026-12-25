# Merchant admin refinements: frame colour, dark mode, tables and B2B pages

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `fix/admin-frame-colour` (pull request open, not merged)
- **Area:** admin
- **Type:** fix
- **Supersedes:** none

## Summary
Owner feedback on the live redesign (#491): a chosen sidebar colour covers the whole frame, dark mode is calmer and clearer, every list table gets the card-style head, and the B2B order and company pages are laid out better.

## Release note
Tables have a cleaner header, dark mode is easier to read, you can pick your own page background colour, your own sidebar colour now covers the top bar too, and the B2B order page shows payments clearly with a voucher button.

## What changed
- `admin-theme-tokens.ts`, `app-shell.tsx`: the frame uses the sidebar colour; with chosen colours the top bar and trial card take their colours from it.
- `merchant.css`: dark `--background` and `--card` `#1c1c1c` to `#18181b` (owner).
- Dark mode: table headers, fields and search boxes and sunken strips use the frame colour `#0a0a0a`; menu hover is `#18181b` (owner).
- Dark mode: softer border lines, near-black empty checkboxes and image tiles, brighter grey text (owner).
- Every list table: card-style head, rows on a rounded sheet, matching filter row (owner; tried on Products first).
- B2B order and company pages: wider main column, slimmer side column; payments shown as figures and a table with a voucher button (owner).
- A focused field shows a thin soft neutral line instead of the orange ring; colour pickers are round swatches (owner).
- Settings > Branding: page background colour per mode (part of the existing branding JSON, no migration).
- Top bar grid no longer lets the To do button overlap the search box below 1280 px.

## Decisions and trade-offs
The default look of the top bar is unchanged; the extra rules apply only when a store chose colours.

## Verification
- Ran: admin theme unit tests, the branding real-database test, `@bs/ui` tests, admin typecheck, `pnpm docs:check`; walked the main list pages locally in light and dark; previewed the B2B order and company pages with stand-in data in the browser (no local B2B data).
- NOT verified: phone width; saving sidebar colours through Settings (only the page colour was saved and reset there); a payment waiting for confirmation; keyboard-only walk.
- Modern Web Guidance: searched "theme color custom properties"; no matching guide, plain custom properties used.

## Docs updated
- [x] `docs/MERCHANT-DESIGN-SYSTEM.md`
- [ ] ADR: not needed
- [ ] `progress.md`: small fix, no status change

## Follow-ups and open questions
- Quality Board audit task covers the redesign.

## Definition of done
Tests and docs check pass; no secrets or generated files.
