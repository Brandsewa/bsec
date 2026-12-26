# 25 December QA round 2 fixes (after the retest)

- **Date:** 2026-12-26
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet)
- **Area:** contracts, domain, ui, web, admin, superadmin
- **Type:** fix
- **Supersedes:** none

## Summary
Fixes what the retest of the 25 December round left open: two findings not fixed, four partly fixed, and the new ones.

## Release note
Cash on delivery orders made by hand now show the right GST before you save them. "Create order" on a customer's page picks that customer for you. Recovered carts show their order number. The FSSAI number is hidden when you say your store does not sell food. About and Contact links on the built-in shop menu open your own pages, and are left out when you have none.

## What changed
- **D2-2, tax preview:** `estimateAdminDraftOrder` takes `cod` and taxes the store's fee with shipping, as `createAdminDraftOrder` does.
- **1-F9, Contact link:** on a store, `/about` and `/contact` (pages of the platform's own website) redirect (307) to `/pages/about` and `/pages/contact`, or answer 404 when the store has no such page (`status/evaluate`). A store redirect for the same address still wins. The built-in header and footer link to `/pages/...` and leave out missing pages; theme menus drop links to them too, as they already did for unpublished policies.
- **8.18, FSSAI:** `getPublicFssaiNumber` returns nothing once the store answers that it does not sell food. This covers the footer and the invoice. The verified licence stays on file.
- **7-F1, see-through panel:** `SheetContent` slides in without fading, so no frame of it is see-through.
- **D2-1, wrong state (found by retest 2 on a slow page):** in the shared drop-down (`Combobox`: state, country and phone code), letters typed before the search box had the focus were lost, and Enter then chose the first option without asking. Now early letters are kept, Enter chooses only what was typed for or moved to, the search matches the start, a word or a part instead of cmdk's loose matching ("aha" used to find "Dadra and Nagar Haveli"), and the list opens in place.
- **1-F4:** an empty phone box follows the country chosen above it.
- **5-F3:** the cart drawer has no quantity buttons on a class. No free-shipping bar when the cart holds only classes.
- **7-F6:** a scheduled or published changelog entry opens with its own date and time. The button says "Save changes" for entries that are not drafts.
- **3-F2:** the reserved stock panel says an order's stock is held until it is confirmed or cancelled.
- **2.15:** a recovered cart shows and links its order.
- **D2-3, D2-4:** one "Cancelled" badge; the phone box stays on one line in the address window; "Create order" on a customer picks the customer.
- **Retest 2, F2:** only platform admins can list changelog drafts (service, route and page). Support staff could read them by typing the address.
- **Retest 2, F3:** the Create order summary uses the store's currency (it showed rupees on a US store) and says "Tax" outside India. GSTIN and FSSAI is left out of the settings menu and search, and the GSTIN box out of Store details, for stores outside India.
- **Retest 2, F4:** country, state and phone code boxes are as tall as the text fields beside them.

## Not changed, and why
- **6-F2** (no message when exporting products from an empty store): the code shows "There are no products to export." See Verification.
- **D1-1** (fulfil window stays open): the code closes it on success. See Verification.
- **D3-1** (`/settings/blog`, `/b2b`, `/settings/digital-products`): nothing in the admin links to these addresses.
- **2.15** (recovery link without `:3000`): only in the local version; live shops have no port.

## Verification
- Type check and lint pass for every package; all quick tests, the production build and the page size check pass.
- Every real-database suite passes on the final code: domain 5,444, database 56, platform 260.
- Real database, first run of the changed parts: store privacy (2,746), food licence, abandoned carts, manual orders with cash on delivery, reserved stock and Delhivery suites pass. New tests: the preview's GST equals the saved order's with a fee; the licence is hidden after "no food"; a recovered cart names its order, directly and through a recovery link; the cart drawer and the built-in menu.
- Local browser (Chrome, 1280 px, dark), on the final build except the first two:  What's new is opaque from the first frame; Maharashtra chosen 8 of 8 times in the new list; "Create order" on a customer fills their address; the phone box is on one line in the address window; a cart recovered through a link shows its order; the export message shows for an empty store (6-F2); `/contact` redirects and `/about` answers 404 on the sample shop.
- Wrong state: with the browser slowed 20 times at 375 x 812, the old build gave Andaman or Dadra and Nagar Haveli; the fixed build gave Maharashtra in every typed and mouse run (one last run ended when the slowed test browser crashed), and Enter with nothing typed chose nothing.
- Retest 2 by Antigravity: 12 of 13 items fixed; its four findings are the "Retest 2" and D2-1 items above.
- Modern Web Guidance `legacy-scan`: no findings in the four folders touched. No new pattern was introduced, so no guide was looked up.
- Not tested: two shoppers buying the last unit from two windows at the same moment (3.10).

## Open questions
None.
