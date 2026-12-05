# Tax: correct charging and invoicing, and editable tax classes

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `fix/tax-phase-0-1` (merged in #368, e3754563)
- **Area:** db, contracts, domain, web, admin
- **Type:** fix | feature
- **Supersedes:** none

## Summary
Phases 0 and 1 of `docs/TAX-PLAN.md`. What a shopper sees, pays and is invoiced now agree, a store outside India is never charged or invoiced GST, and tax classes can be edited, made default, deleted and given any rate.

## What changed
- **One rule** (`taxRegime`, `markets/rules.ts`): market tax rows, India GST, or none. Used by checkout, the preview and admin orders.
- **Charged amounts change:** Indian stores with "prices already include GST" off now have GST **added to the order total** (it was recorded but not charged). Stores outside India no longer fall into GST.
- **Checkout** shows tax lines and a total that includes added tax; the fixed "Inclusive of all taxes (GST)" line is gone.
- **Invoices** follow the order's snapshot (`orders/invoice-tax.ts`): market tax lines for non-GST orders, 0% stays 0%, collection off means no tax, and the price setting at order time is used. Invoices already issued are not touched.
- **Admin-created orders** apply the base market's rows or nothing outside GST, and save the store currency, market and tax breakdown.
- **Tax classes:** edit, make default, delete with products moved to a chosen class, any rate 0 to 100 (0, 3, 5, 18, 40 as shortcuts). A new non-India store gets a 0% "Standard" class instead of "Standard 18%". The default is read only from the class flag.
- Migration `0125_tax_class_any_rate` (widens one check constraint). `DELETE .../taxes/classes/{id}` takes an optional `replacementId`.

## Decisions and trade-offs
- The owner chose suggested rates for India and Canada (`docs/TAX-PLAN.md` section 7); not built here, and ADR-056 is due with phase 2.
- The checkout tax is computed in the browser from server-supplied rates, with the same functions the server uses.
- The tax class dialogs use the admin kit's `Dialog` and `ConfirmDialog` (`docs/admin-ui-standards.md`), not the storefront `ModalDialog`.

## Verification
Run on 2026-12-05 on Windows, branch based on `ee153dbc`:

- `pnpm typecheck` 19/19; `pnpm lint` 0 errors (7 web warnings); `pnpm docs:check` ok; `pnpm build` ok.
- Fast tests: domain 866, contracts 54, db 28, web 328, admin 166, all passed.
- Heavy tests: db 28, platform 184, web bundle budget 3 (after the build), all passed. Domain `test:heavy:local`: 3394 of 3416 passed with no assertion failure, but three files crashed their worker on start (`quotas-phase3`, `notifications.int`, `media-product-gallery`); those three passed 25/25 when run again on their own. The first db and platform runs could not create a test container ("No host port found") and passed against the shared local test database.
- Web platform: read the `forms` and `accessibility` guides; `legacy-scan` found nothing in `apps/web/src/components/checkout`, `apps/web/src/app/checkout`, `apps/admin/src/components/settings`, `apps/admin/src/routes/_store`.
- Local browser walk (dev servers, local database, `settings.gst_v2` turned on for the demo store and removed afterwards):
  - Settings > Taxes: added a 12.5% class, made it default and back, edited it to 7.25%, deleted it with the "Move products to" choice; Escape closed the dialog and focus returned to its button. Also viewed at phone width.
  - Checkout: prices including GST showed "Includes ₹76.27 GST" on ₹550; prices excluding GST showed GST ₹90 and ₹640. A test cash-on-delivery order stored tax ₹90 and total ₹640.
- Not walked in a browser: admin "New order", the invoice PDF (covered by tests only), a non-India store or market tax lines, checkout at phone width, a production-build CSP check (no new third-party resource).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migration table, section 19)
- [ ] ADR: not needed for these fixes; ADR-056 with phase 2
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- The admin "New order" screen still only takes Indian addresses (state list, 6-digit PIN).
- Settings > Taxes still shows India fields to every store; admin menus still say "GST invoice" (phases 3 and 4).
- The cash-on-delivery fee is taxed on GST invoices but not at checkout (market tax does not tax it either). With prices excluding GST this makes such an invoice larger than the order by the tax on the fee. Needs an owner or accountant decision.
- Existing orders of tax-exclusive Indian stores keep the total they were placed with.
- Notion not yet updated.

## Definition of done
Not complete until merged: gate, tests and docs as above.
