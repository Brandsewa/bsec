# Super Admin takes the merchant design; compact controls in both admins

- **Date:** 2026-12-27
- **Agent:** claude
- **Branch:** `feat/superadmin-merchant-style` (merged in #502, 003b4c84; deployed 2026-12-27)
- **Area:** superadmin
- **Type:** feat
- **Supersedes:** none

## Summary
Owner: move Super Admin to the approved merchant design, phase by phase (`docs/SUPERADMIN-DESIGN-PLAN.md`).

## Release note
Buttons, fields and tabs are now smaller and tidier, and tabs are easier to see in light and dark.

## What changed
- `apps/superadmin/src/index.css` uses `@bs/ui/themes/merchant.css` instead of its own colours.
- Shared `AppShell`: merchant frame, search centred, Sign out and collapse at the menu foot; profile menu has the theme switch.
- Hand-made boxes use the card corner; fixed green, amber, blue and red classes became status tokens.
- Loading placeholders: figure cards and tables match the theme; new Overview placeholder.
- Staff sign-in and password pages follow the merchant sign-in.
- Branding preview keeps its own colours; a table hairline on scaled screens is fixed (also in the store admin).
- `e2e/superadmin.spec.ts`: Sign out is now a button in the menu.

- Both admins (owner, after a Super Admin trial): small buttons and fields with 6px corners, segmented tabs, no dashed box inside an empty table.

## Decisions and trade-offs
One theme file for both admins. As in the store admin, the theme's dark main button wins over a saved platform brand colour.

## Verification
- Ran: see the gate results in the pull request. Walked 42 Super Admin pages locally (no load errors, no sideways overflow).
- NOT verified: the Super Admin end-to-end test locally, pop-ups and drawers one by one, keyboard only, the store admin after the shared changes beyond a spot check.
- Modern Web Guidance: theme tokens and layout only; no new platform feature.

## Docs updated
- [x] `docs/MERCHANT-DESIGN-SYSTEM.md`, `docs/SUPERADMIN-DESIGN-PLAN.md`, `progress.md`
- [ ] ADR: ADR-071 covers the theme; no new decision

## Follow-ups and open questions
- Independent audit on the Quality Board.

## Definition of done
Gate passes; no secrets or generated files.
