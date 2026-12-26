# One place to connect Google and Meta

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `claude/analytics-connector`
- **Area:** contracts, domain, web, admin, content-admin
- **Type:** feature
- **Supersedes:** none

## Summary
Settings > Connections holds Google Analytics, the Meta Pixel, Google Search Console and the Merchant Center feed link, each with a status, a guided setup and what is tracked. The ID fields moved out of the merchant's Customer privacy screen, which links there; Super Admin's screen is unchanged. The storefront reports more of the shopping journey.

## Release note
Connect Google Analytics, the Meta Pixel, Search Console and Merchant Center from Settings > Connections, with step by step help for each. Your existing IDs are already there. Google Analytics now also sees lists, search, cart views, removals and the delivery and payment choice.

## What changed
- `apps/admin/src/routes/_store/settings/connections.tsx`, providers in `components/connections/providers.ts`. Saves through `admin.customerPrivacy.updateSettings` (privacy.manage).
- `consent.integrations.googleSiteVerification` (no migration); the storefront prints the Google verification tag. A save that leaves it out keeps it.
- `conversionStats.byProvider` (last 7 days sent, failed, waiting).
- Events `view_item_list`, `view_cart`, `search`, `remove_from_cart`, `add_shipping_info`, `add_payment_info` in `bsc.js`; the Pixel also gets Search and AddPaymentInfo. Nothing is added to the app's JavaScript bundle.

## Decisions and trade-offs
- The shipping and payment events are sent when the order is accepted, not while the shopper is choosing, so no checkout code is added.
- List events use the product id (a listing has no SKU); product, cart and purchase events use the SKU.
- Search terms that look like an email address or phone number are not sent.
- The verification code lives with the other connection values although it sets no cookie and needs no banner.
- Merchant Center has no connection to save, so its badge says "Feed ready", not "connected".

## Verification
- `turbo run typecheck lint` for contracts, domain, content-admin, admin, superadmin, web: 12 of 12 tasks pass.
- Domain: `consent-settings`, `conversions` (unit and real database), `shop-events`: 27 pass. `server-events` is included in the same run. Admin whole suite: 190 pass. `apps/web/test/bsc-consent.test.ts` (runs `bsc.js`: nothing before consent or after refusal; each tool only with its category): 2 pass.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [ ] ADR: not needed, within ADR-047
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md`

## Follow-ups and open questions
- No check with a real Google or Meta account: the IDs are the merchant's.

## Definition of done
Gate steps run are listed above.

## Browser and build checks
- Browser walk on 2026-12-25 (production build of the storefront, admin dev server, throwaway database, all three branches merged locally; Chromium at 1280 px and at 375 px with reduced motion): bad input blocks saving, IDs and the code save and reload, Customer privacy has no ID fields, no horizontal scroll, the verification tag is in the page head.
- No request to Google or Meta before a cookie choice or after "Reject non-essential"; after "Accept all" both scripts are requested (intercepted, never sent). Seen in the data layer: search, view_item_list, view_item, add_to_cart, view_cart, remove_from_cart. Shipping and payment events are covered by `apps/web/test/bsc-consent.test.ts` (3 pass), not by the walk.
- Production build: `perf-budget-bundle.int.test.ts` 3 pass (run on the merged branches). `legacy-scan` on the touched folders: no findings.
- No check with a real Google or Meta account.
