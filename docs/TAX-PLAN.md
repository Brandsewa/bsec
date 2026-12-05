# Tax system plan: India, United States, Canada

Status: **phases 0 and 1 built** on `fix/tax-phase-0-1` (2026-12-05); phases 2 to 4 built on `feat/tax-system` (ADR-056, which records where the build differs from section 4). Sections 1 and 2 describe the state before that work.

## 1. What exists today

There are two separate tax systems.

| | GST engine | Market tax rows |
|---|---|---|
| Where | Settings > Taxes | Settings > Markets > a market > Taxes |
| Used for | Base market without "collect taxes" | Markets with "collect taxes" on |
| Rates | Tax classes (one rate each, fixed list of seven) | Free rows: country, region, name, rate |
| Per product | Yes (class, HSN) | No: one rate for every product |
| Code | `orders/tax-engine.ts`, `admin/tax-settings.ts` | `markets/rules.ts`, `market_tax_rules` |
| Invoice | Yes | No: invoices only know CGST/SGST/IGST |

A US or Canadian store sees GSTIN, Indian states and "GST classes" on Settings > Taxes. Its real tax setup is hidden inside Markets.

## 2. Defects found (fix first)

| # | Severity | Defect | Where |
|---|---|---|---|
| D1 | High | Invoices always use the GST engine. A US or Canada order (line rate 0) gets 18% GST on its invoice | `orders/invoices.ts` 335-399 |
| D2 | High | A 0% (exempt) line is treated as "no rate": the invoice applies the default class rate, or 18% | `invoices.ts` 339-348 |
| D3 | High | With "Collect GST" off, order lines still store the class rate, so the invoice charges tax | `tax-engine.ts` 216, `invoices.ts` |
| D4 | High | Cart and checkout never add tax. For tax-exclusive markets the shopper is charged more than the total shown. The summary always says "Inclusive of all taxes (GST)" | `OrderSummary.tsx` 101, `CheckoutForm.tsx` 277 |
| D5 | High | Admin-created orders ignore market tax rows and always apply GST (18% hard-coded when `settings.gst_v2` is off) | `admin/orders.ts` 523-660, 822-966 |
| D6 | Medium | The invoice reads today's "prices include tax" setting, not the one used when the order was placed | `invoices.ts` 294 |
| D7 | Medium | Rates are limited to 0, 2.5, 3, 5, 12, 18, 28 by a database check and the contract. GST 2.0 (22 Sep 2025) moved to mainly 5% and 18% plus 40%, which cannot be entered | `schema/tax.ts`, `contracts/admin.ts` |
| D8 | Low | Tax classes: the API supports edit, the screen does not. No "make default". The default cannot be deleted. `defaultTaxClassId` duplicates `is_default` | `settings/taxes.tsx` |
| D9 | Low | Every store is seeded with "Standard 18%", whatever its country | `tax-settings.ts` 50-58 |
| D10 | Low | Region in market tax rows is free text, so a typo silently collects nothing. A country-wide row and a region row are always added together | `market-taxes-tab.tsx`, `matchTaxRules` |

COD fee (owner decision 2026-12-05): India GST taxes it with shipping everywhere, citing CGST Act s.15(2)(c); an accountant has not confirmed it. The market path still does not tax it.

Found while building phase 0: **D11** (high) Indian stores with prices excluding GST recorded the tax but did not charge it; **D12** admin-created orders were saved in INR whatever the store currency. Both fixed.

## 3. How other platforms do it

- **Shopify:** settings are per country or region. The merchant enters a registration; rates come from Shopify Tax (automatic), Basic Tax (from registrations) or Manual Tax (merchant types them). Exceptions are "tax overrides" by collection, region and shipping, plus customer exemptions.
- **WooCommerce:** tax classes plus a rate table per class (country, state, postcode, city, rate, name, priority, compound, applies to shipping).

We should take Shopify's page structure (one card per country) and WooCommerce's data idea (class plus location gives the rate), without priorities or compounding.

Sources: [Shopify tax management](https://help.shopify.com/en/manual/taxes/registration/manage), [Shopify tax overrides](https://help.shopify.com/en/manual/taxes/tax-overrides), [WooCommerce tax setups](https://woocommerce.com/document/configuring-specific-tax-setups-in-woocommerce/), [GST 2.0](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/sep/doc202594628401.pdf), [Canada rates](https://taxsummaries.pwc.com/Canada/Corporate/Other-taxes).

## 4. Proposed design

### 4.1 One engine, a profile per country

A profile is code, not configuration. Adding a country later means adding a profile.

| | India | United States | Canada |
|---|---|---|---|
| Registration | GSTIN, home state | State tax ID per state collected | GST/HST number; PST/QST numbers per province |
| Rate varies by | Product | State and product | Province and product |
| State decides | CGST+SGST or IGST (the rate does not change) | The rate | The rate and the tax names |
| Default price display | Inclusive | Exclusive | Exclusive |
| Product code | HSN / SAC | Optional tax code | Optional tax code |
| Invoice | Tax invoice, CGST/SGST/IGST, HSN | Invoice, "Sales tax" lines | Invoice, GST/HST/PST/QST lines with numbers |

Any other country uses a "Generic" profile: named rates, no special rules.

### 4.2 Data

- **Tax class** becomes a label for a kind of product: name, optional code, default flag. Examples: Standard, Reduced, Exempt, Clothing.
- **Tax rate** (new table `tax_rates`, tenant table): country, region or all, tax class or all, name, rate, mode (`add` to the country-wide rate, or `replace` it), applies to shipping.
- **Registration** (per country, optionally per region): number.
- **Order snapshot:** each line stores its tax lines (name, rate, amount); the order stores inclusive/exclusive and the profile. Invoices and refunds read only the snapshot.

Rate choice: a row for the product's class beats an "all classes" row. A region row is added to, or replaces, the country-wide row according to its mode.

Examples:
- India: class "Standard" = 18% country-wide; the engine splits it by state.
- US: California "all classes" 7.25%; New York "Clothing" 0%.
- Canada: GST 5% country-wide; British Columbia PST 7% `add`; Ontario HST 13% `replace`.

Existing data moves over by expand/migrate/contract: class rates become India country-wide rows, `market_tax_rules` become `add` rows. Old columns are dropped in a later release. Needs ADR-056 (amends ADR-040).

### 4.3 Screen

Settings > Taxes:
1. **Tax regions:** one row per country the store sells to, base country first, with its status (collecting, not collecting, incomplete). Opening one shows only that country's fields: collect on/off, registrations, rates table (region picked from a list), shipping tax, price display.
2. **Tax classes:** add, edit, make default, delete. Deleting a class in use asks which class its products move to. The default can be deleted once another is made default.
3. **Invoice:** signature.
4. **Test an address:** pick a product and destination, see the tax that would be charged.

The Markets "Taxes" tab links here instead of keeping a second editor.

## 5. Phases

| Phase | Content | Size |
|---|---|---|
| 0 | Fix D1-D6 on the current model, each with a real-database test. Includes tax in cart and checkout | Medium |
| 1 | Fix D7-D9: edit, make default, delete with reassignment, any rate 0-100 with presets, country-aware seeding | Small |
| 2 | ADR-056, `tax_rates` and registrations tables, one engine, order snapshot, data migration | Large |
| 3 | New Settings > Taxes screen, product page labels per country | Medium |
| 4 | Invoices, credit notes and finance tax reports per profile | Medium |

Phases 0 and 1 are useful alone and do not wait for the redesign.

## 6. Not in scope

Automatic rate services (Stripe Tax and similar), US county/city/ZIP rates, economic nexus tracking, customer tax exemptions, EU/UK VAT, filing or remittance. Manual US state rates are a flat rate per state: the screen must say that local rates are not covered.

## 7. Owner decision: suggested rates (2026-12-05)

The owner chose to offer suggested rates for India and Canada. This amends ADR-040 and Multi-market plan decisions 4 and 8 ("pre-fill no rates"), so ADR-056 must record it.

Rules (built in phases 2 and 3):
- A "Load suggested rates" button; nothing is applied until the merchant reviews and confirms. Never applied automatically, including at signup.
- India: the GST slabs. Canada: GST, HST, PST and QST by province. US: blank.
- Loaded rows are ordinary rows the merchant can edit or delete. A later change to our list never changes a store's rates.
- The list lives in code with an "as of" date and a link to the official source, and is checked against that source (CBIC, CRA, each province) when built and when rates change.
- The merchant's acknowledgement that they are responsible for their rates stays, recorded in `audit_logs`.

An automatic tax service (accurate US rates) stays out of scope.

## 8. India GST status (ADR-057, 2026-12-05)
Stores record whether they are registered, not registered or under the composition scheme. The last two charge no GST,
issue no tax invoice and deliver only within their state. No answer keeps the earlier behaviour. US and Canada permit
thresholds are not handled. Rules to confirm with an accountant: registration thresholds, inter-state supply by
unregistered sellers, composition limits, and the credit note deadline.
