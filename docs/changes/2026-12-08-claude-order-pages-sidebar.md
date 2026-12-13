# Order pages and sidebar customisation

- **Date:** 2026-12-08
- **Agent:** claude
- **Branch:** `fix/order-pages-customisation` (merged in #396, 46ecdb26)
- **Area:** admin, ui, domain, contracts
- **Type:** feature
- **Supersedes:** the layout parts of `2026-12-08-claude-order-header-invoices.md`

## Summary
A round of owner changes made while looking at a local copy: the order page, the create order page and the admin sidebar.

## Release note
Order pages show product pictures and a clearer items table; creating an order has a pop-up to add several products at once and to change a price. Your profile, account link, sign out and light or dark switch are now at the bottom of the left menu.

## What changed
- Order page: items table (number, item with picture, rate, quantity, price); "Add cost" on the Additional costs card with a small cross to remove; invoices show the financial year and an "Open link" button; copy buttons for email and phone. `admin.orders.get` items now carry `imageUrl` (variant picture first, else the product's first).
- Create order: details 60%, summary 40%; order date in one line; help text moved into info icons; customer name first and customer search in the card header; product picker pop-up (`components/order/product-picker-dialog.tsx`); pictures on lines and summary; price override in a pop-up.
- Sidebar: 14.4rem wide, line under the store name, profile card, "My account" link, Sign out and theme switch at the foot (`components/account/sidebar-account.tsx`). The top-right account menu is gone.
- `InfoTip` opens on hover as well as click; `CopyableId` has an icon-only form.
- `e2e/admin.spec.ts` sign-out selectors updated.

## Decisions and trade-offs
The theme switch is hidden when the sidebar is collapsed. Support sessions show no profile card, sign out or theme switch; "Leave support" stays in the top bar.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`, `pnpm test:affected`.
- Real database: order costs and pictures, archive and delete, order phase 1 and invoice suites (29 tests pass).
- Used in the browser on a local store: order page, create order page (picker, price override, customer search), sidebar; main pages also at 375 px. Keyboard-only and screen reader use were not checked. The e2e suite runs only on `main`.
- Modern Web Guidance: reuses `@bs/ui` Dialog, Table, InfoTip, DatePicker, CopyableId and Sidebar parts. `legacy-scan` of `apps/admin/src` and `packages/ui/src`: 0 findings.

## After merge
The `main` run for 46ecdb26 passed every job, including the production deploy. The live store was not opened by the agent. The five branches of this day's order work (#392 to #396) and their worktree were cleaned up.

## Docs updated
- [x] `progress.md`; others not needed (no route, table, job or env change)

## Follow-ups and open questions
None.

## Definition of done
Gate as above; no secrets or generated files in the diff.
