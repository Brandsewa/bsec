# Tax: rates by region and class, suggested rates, one Taxes screen

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `feat/tax-system` (merged in #371, b96319c8; the production deploy run passed)
- **Area:** db, contracts, domain, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Phases 2 to 4 of `docs/TAX-PLAN.md`. A Canadian or US store can set its taxes on Settings > Taxes, and its invoices show them.

## What changed
- Migration `0126_tax_rates_by_class`: `market_tax_rules.tax_class_id` and `mode`, `order_items.tax_lines`, table `tax_registrations` (ADR-056).
- Checkout, preview and admin orders apply class-specific and add/replace rates and save tax per line.
- Invoices and credit notes use the per-line tax and print the destination's registration number.
- API `admin.taxPlaces` (get, setRegistrations, test). Both rate saving and class creation record accepted suggestions in `audit_logs`.
- Settings > Taxes: India GST cards only for Indian merchants; tax regions per market, registration numbers, "Test an address". The same rate editor stays on the market's Taxes tab.
- "Load suggested rates": India classes and Canada rates, after a responsibility confirmation.
- Wording: "Tax invoice" / "Invoices" instead of "GST invoice"; "HS code" outside India; finance report lists tax charged by name.
- Fix: creating the first class of a store with none no longer makes that class act as the default.

## Decisions and trade-offs
- Extended `market_tax_rules` instead of adding a `tax_rates` table; India GST still charges the tax class rate; no per-row shipping switch (see ADR-056).
- **Suggested rates are not fully verified.** Only the Canada Revenue Agency rates page could be read (NS, ON, MB). BC, SK, QC, NB, NL, PE and the GST-only territories come from secondary sources; the India slabs from earlier research (the PIB PDF was unreadable, and the CBIC link is the home page).

## Verification
Run on 2026-12-05 on Windows, branch based on `8c72f8eb`:

- `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm docs:check`, `pnpm build`: ok.
- Fast tests: domain 866, contracts 54, db 28, web 328, admin 166, all passed.
- Heavy tests: db 28, platform 184, web 3, passed. Domain `test:heavy:local`: 3426 of 3440, no assertion failure, two files (`concurrency-scale`, `finance-roles`) crashed their worker on start and passed 14/14 run on their own.
- New `tax-rates.int.test.ts` (5) and the isolation mapping for `admin.taxPlaces.*`.
- Web platform: `legacy-scan` found nothing in `components/settings`, `components/markets`, `routes/_store`. No new storefront resource.
- Local browser walk (local database, restored afterwards): loaded and saved the Canada suggestions, saved a registration number, tested a British Columbia address (GST $5 + PST $7 on $100), the non-India layout, 375 px width. Fixed on the way: the rates table widened the page, the "All products" select showed blank, the address test refused a market that was not live.
- Not walked in a browser: India suggested classes, invoice PDF, finance report, keyboard-only pass, checkout.

## Docs updated
- [x] ADR-056, `docs/adr/README.md`
- [x] `docs/ARCHITECTURE.md`, `docs/TAX-PLAN.md`, `progress.md`
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed

## Follow-ups and open questions
- Check the suggested rates against each official source.
- Admin "New order" still takes Indian addresses only and its estimate omits the COD fee.
- With `settings.gst_v2` off, checkout adds no GST but a tax-excluding store's invoice would.
- Notion not yet updated.
