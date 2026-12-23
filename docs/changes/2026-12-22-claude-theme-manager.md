# Themes page: installed themes and library, editable copies, preview in a new tab

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/theme-manager` (merged in #471, 69f9bf4c)
- **Area:** domain, contracts, web, admin
- **Type:** feature
- **Supersedes:** the update dialog and "Saved copies" list of 2026-12-22-claude-owner-batch

## Summary
The owner found the theme preview pop-up hard to use and saved copies could only be previewed. The Themes page now works
like Shopify's: one live theme, installed themes that can each be customised, published or deleted, and a library.

## Release note
Online Store > Themes now has two tabs: Installed and Theme library. Customise any installed theme without touching your
live store, publish it when ready, or delete it. Preview opens the theme as a shop page in a new tab. Updating a theme
installs the new version beside your live one, with your changes.

## What changed
- `admin.themes`: `install`, `installUpdate`, `getCopy`, `saveCopy`, `publishCopy`, `deleteCopy`, `previewLink`, `copies`.
  Removed `prepareUpdate`, `publishUpdate`, `previewCopy`.
- Builder for an installed theme: `/online-store/themes/:copyId`. Install, update, publish and delete write `audit_logs`.
- Preview: `/preview/m.<signed token>` on the platform's website host, two hours, signed with `BETTER_AUTH_SECRET`, using
  the storefront's components and the store's products. No table, migration or env var.
- Publishing an installed theme moves the live one into the installed list. Up to 20 installed; none is removed by itself.

## Decisions and trade-offs
- A signed link, not a `theme_previews` row: the web role may not write that table.
- The preview's buttons link back to the admin, which confirms: the preview host has no admin session.
- The product and cart pages in a preview show a sample product.

## Verification
- Ran: `pnpm turbo run typecheck lint build`; admin tests (183); domain isolation (2527), theme-update (3), themes,
  provisioning, platform-deletion; platform audit-coverage and rbac.
- Exercised by hand, locally: both tabs; update; builder opens on a copy; preview page; publish from the preview; install;
  delete; 375 px.
- NOT verified: saving an edit in the builder by hand (covered by a database test); the pop-up opening as a second tab (the
  test browser blocks pop-ups and used the same tab); keyboard-only; a production build's CSP.
- Modern Web Guidance: not searched (existing shared components only). `legacy-scan` of the touched folders: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (blocks and themes), ADR-066 (amendment)
- [x] `DEPLOYMENT.md` not needed
- [x] `CHANGELOG.md`

## Follow-ups and open questions
- Rename and duplicate (Shopify has both) are not built.
- The theme cards still show an icon, not a screenshot.

## Definition of done
Gate as above; tests added; no secrets or generated files.
