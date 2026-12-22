# Themes: one installed list with an Active row, row menu, update in place, linked preview

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/theme-list` (merged in #474, d9ca5c45)
- **Area:** domain, contracts, web, admin
- **Type:** feature, fix
- **Supersedes:** the layout and update behaviour in 2026-12-22-claude-theme-manager

## Summary
The owner could not tell which theme was active, wanted duplicate and rename, wanted an update to apply to the live theme
with the old one kept, and found that links in a preview left it.

## Release note
Online Store > Themes now shows one list with your active theme marked at the top. Use the three dots to duplicate,
rename or delete a theme. Updating keeps a copy of your old theme in the list, then updates your shop. Links inside a
theme preview now stay inside the preview.

## What changed
- `admin.themes`: `live`, `upgrade`, `duplicate`, `rename` added; `installUpdate` removed. Publishing keeps the theme's name.
- Preview: `PreviewLinks.tsx` keeps links and forms inside the preview (`lib/theme-preview-links.ts`); content and policy
  pages of the store are drawn inside it. White cards, "In use" mark in the library.

## Decisions and trade-offs
- Update changes the live shop after a confirmation (owner request); the previous theme is saved first.
- In a preview, the product and collection pages show sample products; account, checkout and search have no page.

## Verification
- Ran: `pnpm turbo run typecheck lint build`; domain isolation (2557) and theme-update (3); admin tests (184); web
  `theme-preview-links` test.
- Exercised by hand, locally: list, update, menu, duplicate, rename, preview About and Shop links, library tab.
- NOT verified: keyboard-only; 375 px of the new list; publish and delete after this change (covered by database tests).
- Modern Web Guidance: not searched (existing shared components).

## Docs updated
- [x] `docs/ARCHITECTURE.md`, `CHANGELOG.md`
- [x] ADR, `DEPLOYMENT.md`: not needed

## Follow-ups and open questions
- New stores' starter About, Privacy and Terms pages use a block type (`Content`) that no longer exists, so
  `/pages/about` answers 404. Found while testing the preview; not changed.

## Definition of done
Gate as above; tests added; no secrets or generated files.
