# Super Admin: move to the merchant design

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Owner, 2026-12-27: bring the merchant admin's approved design (`MERCHANT-DESIGN-SYSTEM.md`) to `apps/superadmin`, phase by
phase, on the local install. No API, permission or database changes.

| Phase | Scope | Done when |
|---|---|---|
| 1 | Theme file, frame (menu, top bar, rounded page panel), sign out at the menu foot | Every page opens in the new frame, light and dark |
| 2 | Tables, filters, buttons, fields | All list pages match the merchant table style |
| 3 | Overview, figure cards, charts, loading placeholders | Placeholders keep the layout of the page |
| 4 | Detail pages, settings pages, sign-in and password pages | No card inside a card; sign-in matches the merchant one |
| 5 | Walk every page, checks, records, Quality Board task | Gate passes; gaps listed |

Decisions: one theme file for both admins (`packages/ui/src/styles/themes/merchant.css`), so a colour changes once. The shared
`AppShell` in `@bs/ui` takes the merchant frame; the store admin keeps its own shell.
