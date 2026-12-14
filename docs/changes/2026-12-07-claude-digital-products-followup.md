# Digital products follow-up: checkout error, links and messages, delivery email, upload limits

- **Date:** 2026-12-07
- **Agent:** claude
- **Branch:** `fix/digital-checkout-and-files` (merged in #391, `649e21e`)
- **Area:** db, contracts, domain, web, admin
- **Type:** fix and feature
- **Supersedes:** none

## Summary
The owner tried a digital product end to end and reported: "Invalid checkout information" when placing the order; the Files card was cramped in the narrow column; a message could not hold links and links could not behave differently; no way to edit the delivery email; and no clear place to switch file uploads on. All handled here.

## What changed
- **Checkout bug.** A cart of only digital items has no shipping rates, so the form sent `shippingMethod: ""` and `PlaceOrderSchema` required at least one character. The form now omits it and the schema treats an empty id as none (`place-order/route.ts`, `CheckoutForm.tsx`).
- **Layout.** The "Files and access" card moved from the right column to the main left column of the product page, above the description.
- **Messages** are formatted text (bold, italic, links, lists) edited with the existing policy editor, stored in `digital_assets.body_rich`; older plain messages still show.
- **Links.** Several links per product, each with its own button text, and a behaviour: `show` (listed) or `redirect` (main button on the order page plus a cancelable 6 second countdown, once per browser). Both can be edited (pencil button).
- **Order page** shows a paid order's links and messages (`listOrderDeliveryContent`); files and keys stay behind the sign-in.
- **Delivery email** wording (subject and rich body, placeholders) in Settings > Digital products; replaces the intro of the delivery email; validated on save.
- **Upload types** reduced to PDF, EPUB, Office documents, images, TXT, CSV; the card tells the merchant to put anything else on Google Drive and add a link.
- Migration `0132_digital_rich_messages` (expand-only: `body_rich` nullable, `link_mode` default `show`).

## Release note
Digital products: checkout now works for digital-only carts, the Files and access card has more room, messages can be formatted with links, a product can have several links (shown on the order page or used to send the buyer on after payment), the delivery email wording can be edited in Settings > Digital products, and file uploads are limited to PDFs and basic documents and images (use a Google Drive link for anything else).

## Open questions
- Uploads have no Super Admin switch: they depend on the platform env `R2_PRIVATE_BUCKET_NAME` (and bucket CORS for the admin origin). Whether to add a read-only status in Super Admin is the owner's call.
- The billing step for a digital-only cart still asks only country and state (enough for GST place of supply); asking for a full address is a decision for the owner and accountant.

## Verification
- Typecheck: `@bs/domain`, `@bs/admin`, `@bs/web` clean. Lint: `@bs/web` 0 errors (7 existing warnings).
- Tests: `digital.test.ts` 12 pass; `digital.int.test.ts` 14 pass against real Postgres (rich message, unsafe link refused, several links and modes, order page content never shows keys, delivery wording validated and tenant-scoped); `isolation.int.test.ts` 2165 pass in the same run.
- Browser (local dev stack): Files card in the left column; added a formatted message with a link and a redirect link; the order page showed both and the countdown ran; Settings > Digital products shows the delivery email editor. Place order: POST with an empty `shippingMethod` returned the schema error before the fix and passes validation after it.
- Modern Web Guidance: forms (native radio group for link behaviour, labelled fields), `legacy-scan` on `apps/web/src/components/orders` and `apps/admin/src/components/product`: no findings.
- Not tested: a real R2 upload (no bucket locally); a delivered email rendered in a mail client (templates only covered by the escaping unit tests); a real online payment (rule 14); keyboard-only walk of the new dialogs.

## Definition of done
- [x] Gate parts above run; heavy tests run for the affected suites only. - [x] ARCHITECTURE section 27 and ADR-060 amended. - [ ] Notion rows not updated in this session. - [ ] After merge: record PR and commit, remove the In flight line, delete the branch.

## Addendum: full billing address for digital orders (owner decision 2026-12-07)
A digital-only cart now asks for the full billing address (address, city, state, postal code, country) so business buyers and anyone else get a proper invoice; the country list is the market's supported countries and the server keeps the market restriction. Shipping stays off for digital-only carts (no rates, no shipping address, no phone). `checkout.ts` requires the address for every order and the phone only when something ships. Test: `digital.int.test.ts` 15 pass (new case for the missing address). The earlier open question about the address is closed.
