# Merchant updates 16 Dec: shipping adjustment, tax-inclusive profit, B2B buyer access, automatic categories, admin email change

- **Date:** 2026-12-16
- **Agent:** claude
- **Branch:** `fix/merchant-updates-dec16` (merged in #442, 15940a05)
- **Area:** db, contracts, domain, web (API), admin
- **Type:** feature and fix
- **Supersedes:** none

## Summary
Five owner requests on one branch.
1. The order page has a separate "Shipping adjustment" card (add or subtract, internal only). The "Additional shipping cost" type is gone from Additional costs.
2. B2B: the company page now says what is switched off, can pick an existing customer, and customers carry a "B2B" tag.
3. Profit is tax-inclusive: the order profit card and analytics profit use the whole total, tax and shipping included.
4. Automatic categories: conditions that could not work now do (see below).
5. Admin users can change their own sign-in email with a code sent to the new address.

## Release note
Orders: a new "Shipping adjustment" card lets you add to or subtract from the shipping cost of an order (charged Rs 100 but the courier took Rs 80: subtract Rs 20). It is for your records only and feeds the profit card and analytics. Profit now includes tax in revenue, as costs already did.
B2B: the company page tells you if B2B is off for your store, lets you pick a customer who already shops with you, and customers who buy for a company show a B2B tag.
Categories: automatic categories can gather products from other categories and collections; pick them from a list. Conditions that cannot work are no longer offered.
My account: Change email, confirmed with a code sent to the new address.

## What changed
- **Shipping adjustment:** migration `0150_order_shipping_adjustment` (`orders.shipping_adjustment`, signed), `admin.orders.setShippingAdjustment`, `setOrderShippingAdjustment` in `admin/order-profit.ts`, card in `apps/admin/src/components/order-costs.tsx`. Audit `orders.shipping_adjusted`. Shipping cost = shipping charged + adjustment, never below 0.
- **Tax-inclusive profit:** `computeOrderProfit` no longer takes tax out; analytics `profitTotals` takes total sales (grand total less returns) minus product cost minus shipping cost; `profit_by_product` and `profit_over_time` count line tax; new `shippingCost` in the overview and a "Shipping cost" summary card. Notes and labels reworded.
- **B2B:** `getCompany.access`, `addContact` (existing accounts get a sign-in email), customer search on the company page, `b2bCompany` on `admin.customers.list` and `get`, B2B badges on the customer list and page.
- **Categories:** `buildRulesCondition` and `loadRuleIndex` in `storefront/catalog.ts`; new `collection` rule field; the rule editor offers per-field operators and lists for category, collection and brand.
- **Email change:** `account/email-change.ts`, `admin.account.requestEmailChange` and `confirmEmailChange`, `hasPassword` on the profile, `ChangeEmailButton`, two email templates, security event `email_changed`.

## Decisions and trade-offs
- **B2B root cause is not proven.** The code shows a buyer sees nothing while B2B is off in Settings (the default), the plan lacks it, the company is inactive or the customer is unverified, and none of it was visible to the merchant. I could not see the owner's store, so I made each cause visible rather than claim one. Please check Settings > B2B on the live store.
- **Automatic categories:** the old editor took a free-text value for Category and Brand, which must be an id. A typed name or address matched nothing, and a non-id value for a category could raise a database error on the page. Unsupported rules were silently ignored (could match everything); they now match nothing. A category rule on an automated category used to find nothing because such a category has no assigned products; it now follows that category's rules. Sub-categories are not included automatically (same as the manual category page).
- **Profit basis:** the owner chose tax-inclusive for now, so shipping charged is counted with its tax and the adjustment is added to it. Store expenses and the ledger P&L are unchanged.
- **Adjustment currency:** kept in the store currency; analytics counts it only on orders placed in that currency.
- **Email change:** no new table; the pending request lives in `verifications`. Password re-entry is required when the account has one. A person who signs in only with Google has no password, so the code to the new address is the only check.
- Existing "Additional shipping cost" rows stay as additional costs (no data change).

## Verification
- Ran: `pnpm typecheck` (19 tasks pass), `pnpm lint` (see below), domain real-database tests (Docker Postgres) for the new and touched suites: order profit, shipping adjustment, email change, analytics profit, B2B, catalog, order costs, account, email templates.
- NOT verified: no screen was opened in a browser (order page, customers, company page, category editor, My account). e2e is CI-only. The email change was not tried against a real mailbox.
- Modern Web Guidance: followed the existing dialog and form primitives (`Dialog`, `SimpleSelect`, `autoComplete="one-time-code"`, `inputMode="numeric"`); `legacy-scan` not run.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 6, 12, 28, 29, migration 0150)
- [ ] ADR not needed (no new architecture decision)
- [ ] `DEPLOYMENT.md` not needed (no env, service or pipeline change)
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Existing orders cost the shipping charged as before; their profit now rises by the tax share. Analytics history shifts the same way.
- Cost prices are still entered tax-inclusive.
- Should B2B switch on by default when a first company is created? Not done.
