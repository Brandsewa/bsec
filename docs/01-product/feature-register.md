# Feature register

- **Owner:** whoever merges a feature adds or updates its row in the same pull request.
- **Status:** active. **Last checked:** 2027-01-01.

Every major feature, oldest first. Small fixes and polish are in [`CHANGELOG.md`](../../CHANGELOG.md) and [`changes/`](../changes/README.md).

## How to read it

| Evidence | Means |
|---|---|
| Checked live | Someone looked at it on production (the note says what and when) |
| Tested in code | Merged, with automated tests or a local walk; not checked on production |
| Unconfirmed | No check is recorded in the sources read |

**Live** means merged to `main`, which deploys to production. It does not mean checked.

First built from `CHANGELOG.md`, `progress.md`, change records and the Notion Features database (read 2027-01-01). Evidence was taken from those records; nothing was re-tested while writing this. Dates are when the work was built (September rows come from `progress.md`, which gives no day). A blank PR means the commit title does not name one.

**Count:** 71 rows: 10 checked live, 45 tested in code, 16 unconfirmed.

| Built | Feature | Area | State | Evidence | Note | PR | Records |
|---|---|---|---|---|---|---|---|
| 2026-09 | Platform foundation: apps, database roles, store isolation with row level security | Platform | Live | Tested in code | Isolation suite |  |  |
| 2026-09 | Catalog, storefront and cart | Catalog, storefront | Live | Checked live | Product page to order walked 2026-10-01 |  |  |
| 2026-09 | Cash on delivery checkout | Checkout | Live | Checked live | Test orders placed and cancelled on the live store 2026-10-01 |  |  |
| 2026-09 | Fulfilment and returns by hand | Orders | Live | Tested in code | Courier not part of this |  |  |
| 2026-09 | Super Admin: sign-in with authenticator, create and suspend stores, support sessions | Super Admin | Live | Checked live | 2026-09-30 |  |  |
| 2026-09 | Self-service signup and merchant billing (first build) | Billing | Live | Unconfirmed | Replaced by later signup and billing work |  |  |
| 2026-10-01 | Visual theme system and page builder | Themes | Live | Checked live | Owner confirmed after deploy |  |  |
| 2026-10-02 | Orders: abandoned checkouts, returns and exchanges, quotes, pre-orders, create order | Orders | Live | Tested in code |  |  | [1](../changes/2026-10-02-antigravity-orders-phase1.md) [2](../changes/2026-10-02-antigravity-returns.md) [3](../changes/2026-10-02-antigravity-orders-quotes.md) [4](../changes/2026-10-02-antigravity-preorders.md) |
| 2026-10-03 | Catalog: categories, collections, brands, locations, reviews | Catalog | Live | Tested in code |  |  | [1](../changes/2026-10-03-antigravity-catalog-phases-a-f.md) |
| 2026-10-03 | Customers: list and profile, CSV import, consent history, segments | Customers | Live | Tested in code |  |  | [1](../changes/2026-10-03-zcode-customers-phase-1.md) [2](../changes/2026-10-03-zcode-customers-segments-stage-a.md) |
| 2026-10-05 | Finance ledger, expenses and reports | Finance | Live | Tested in code | Receipt upload not tried against real storage |  | [1](../changes/2026-10-05-antigravity-finance-phases-1-4.md) |
| 2026-10-05 | Store settings rebuild (new features behind opt-in flags) | Settings | Live | Tested in code |  |  | [1](../changes/2026-10-05-antigravity-settings-rebuild-phase-8.md) |
| 2026-10-05 | One design system across dashboards and account pages | Design | Live | Tested in code |  |  | [1](../changes/2026-10-06-antigravity-ds-03-superadmin.md) |
| 2026-10-09 | Integrations hub: email, SMS, WhatsApp channels and storage | Super Admin | Live | Unconfirmed | SMS and WhatsApp built but switched off |  | [1](../changes/2026-10-09-antigravity-integrations-hub.md) |
| 2026-10-09 | Navigation builder and filter menus | Storefront | Live | Tested in code |  |  | [1](../changes/2026-10-09-antigravity-navigation-and-filter-menus.md) |
| 2026-10-13 | Media library | Content | Live | Tested in code |  |  | [1](../changes/2026-10-13-antigravity-media-library-phase-1.md) [2](../changes/2026-10-14-antigravity-media-library-phase-4.md) |
| 2026-10-15 | Blog | Content | Live | Unconfirmed | Production status not confirmed |  | [1](../changes/2026-10-15-claude-blog-phase-3-storefront-and-templates.md) |
| 2026-10-18 | Platform billing (Razorpay, Cashfree, PayPal) | Billing | Live | Unconfirmed | PayPal sandbox runs not done | [#86](https://github.com/Brandsewa/bsec/pull/86) | [1](../changes/2026-10-18-claude-platform-billing-b2-b4.md) |
| 2026-10-19 | Custom domains | Domains | Live | Unconfirmed |  | [#90](https://github.com/Brandsewa/bsec/pull/90) | [1](../changes/2026-10-19-claude-custom-domain-setup.md) |
| 2026-10-23 | Google sign-in for owners and shoppers | Accounts | Live | Unconfirmed |  | [#109](https://github.com/Brandsewa/bsec/pull/109) | [1](../changes/2026-10-23-claude-google-sign-in.md) |
| 2026-10-26 | Razorpay online payment at checkout (per store) | Payments | Live | Unconfirmed | No real payment recorded as checked | [#132](https://github.com/Brandsewa/bsec/pull/132) | [1](../changes/2026-10-26-claude-razorpay-checkout.md) |
| 2026-10-27 | Notification manager | Notifications | Live | Tested in code |  | [#139](https://github.com/Brandsewa/bsec/pull/139) | [1](../changes/2026-10-27-claude-notification-manager.md) |
| 2026-10-30 | Multi-market stores: currencies, shipping, tax, SEO per market | Markets | Live | Tested in code | Stripe and PayPal only faked in tests; owner walkthrough pending | [#157](https://github.com/Brandsewa/bsec/pull/157) | [1](../changes/2026-10-30-claude-multimarket-release.md) |
| 2026-10-31 | Product bulk import and export | Catalog | Live | Unconfirmed |  | [#165](https://github.com/Brandsewa/bsec/pull/165) | [1](../changes/2026-10-31-claude-product-bulk-import-export.md) |
| 2026-11-03 | Marketing website builder in Super Admin | Marketing | Live | Unconfirmed | Phase 5 left | [#198](https://github.com/Brandsewa/bsec/pull/198) [#208](https://github.com/Brandsewa/bsec/pull/208) | [1](../changes/2026-11-02-claude-marketing-site-cms-foundation.md) [2](../changes/2026-11-03-claude-storefront-builder.md) |
| 2026-11-03 | Apps framework and state pricing | Apps | Live | Checked live | Owner saw state prices on live product pages 2026-12-05; other parts unconfirmed | [#213](https://github.com/Brandsewa/bsec/pull/213) | [1](../changes/2026-11-03-claude-apps-state-pricing.md) |
| 2026-11-05 | Bulk editor for products, categories, collections | Catalog | Live | Unconfirmed |  | [#230](https://github.com/Brandsewa/bsec/pull/230) | [1](../changes/2026-11-05-claude-bulk-editor.md) |
| 2026-11-05 | Platform branding | Super Admin | Live | Unconfirmed |  | [#235](https://github.com/Brandsewa/bsec/pull/235) | [1](../changes/2026-11-05-claude-platform-branding-phase1.md) |
| 2026-11-07 | Discounts and offers engine | Discounts | Live | Tested in code | Admin screens browser-checked locally 2027-01-01 (hub BUILD-10) | [#243](https://github.com/Brandsewa/bsec/pull/243) | [1](../changes/2026-11-07-claude-discounts-engine.md) |
| 2026-11-15 | Merchant analytics | Analytics | Live | Tested in code | Waits on Google Analytics and Meta being connected for full data | [#267](https://github.com/Brandsewa/bsec/pull/267) | [1](../changes/2026-11-15-claude-analytics-foundations.md) |
| 2026-11-15 | Embedded checkout and Stripe payment fields | Payments | Live | Tested in code | No provider sandbox run recorded | [#263](https://github.com/Brandsewa/bsec/pull/263) [#271](https://github.com/Brandsewa/bsec/pull/271) | [1](../changes/2026-11-15-claude-embedded-checkout-build.md) [2](../changes/2026-11-15-claude-stripe-payment-element.md) |
| 2026-11-15 | Storefront SEO and AI readiness | Storefront | Live | Checked live | Read-only checks on a live store 2026-11-15 and 2026-12-12 | [#264](https://github.com/Brandsewa/bsec/pull/264) [#406](https://github.com/Brandsewa/bsec/pull/406) | [1](../changes/2026-11-15-claude-seo-geo-aeo-audit.md) [2](../changes/2026-12-12-claude-agent-readiness-plan.md) |
| 2026-11-17 | Page version history and restore | Themes | Live | Tested in code | Walked locally | [#284](https://github.com/Brandsewa/bsec/pull/284) | [1](../changes/2026-11-17-claude-page-version-history.md) |
| 2026-11-21 | Account and profile pages for staff and shoppers | Accounts | Live | Tested in code |  | [#305](https://github.com/Brandsewa/bsec/pull/305) | [1](../changes/2026-11-21-claude-accounts-profile.md) |
| 2026-11-21 | AI access over MCP (Claude, Antigravity, ChatGPT) | AI access | Live | Tested in code | Walked locally | [#310](https://github.com/Brandsewa/bsec/pull/310) [#340](https://github.com/Brandsewa/bsec/pull/340) [#459](https://github.com/Brandsewa/bsec/pull/459) | [1](../changes/2026-11-21-claude-ai-access-mcp.md) [2](../changes/2026-11-26-claude-ai-antigravity.md) [3](../changes/2026-12-21-claude-ai-chatgpt.md) |
| 2026-11-21 | Bot check at checkout | Security | Live | Unconfirmed |  | [#301](https://github.com/Brandsewa/bsec/pull/301) | [1](../changes/2026-11-21-claude-checkout-turnstile.md) |
| 2026-11-25 | Point-in-time database recovery and backup monitoring | Operations | Live | Checked live | Restore drill passed 2026-11-26 | [#327](https://github.com/Brandsewa/bsec/pull/327) [#336](https://github.com/Brandsewa/bsec/pull/336) | [1](../changes/2026-11-25-claude-pgbackrest-cutover.md) [2](../changes/2026-11-26-claude-pitr-drill.md) |
| 2026-12-01 | Web platform standards and strict content security policy | Storefront | Live | Tested in code | Payment and sign-in providers not walked under it | [#347](https://github.com/Brandsewa/bsec/pull/347) | [1](../changes/2026-12-01-claude-modern-web-fixes.md) |
| 2026-12-03 | Dashboard search and keyboard shortcuts | Dashboards | Live | Tested in code | Owner used it live; later fixes not rechecked | [#353](https://github.com/Brandsewa/bsec/pull/353) | [1](../changes/2026-12-03-claude-admin-search.md) |
| 2026-12-04 | GST invoice, refund log and refund detail | Orders | Live | Tested in code |  | [#359](https://github.com/Brandsewa/bsec/pull/359) [#363](https://github.com/Brandsewa/bsec/pull/363) | [1](../changes/2026-12-04-claude-invoice-design.md) [2](../changes/2026-12-04-claude-refund-log.md) |
| 2026-12-05 | Six editable store roles | Settings | Live | Tested in code | Not every role walked in a browser | [#382](https://github.com/Brandsewa/bsec/pull/382) | [1](../changes/2026-12-05-claude-staff-roles.md) |
| 2026-12-05 | Wishlist and saved-product insights | Storefront | Live | Tested in code | Alert emails unproven | [#381](https://github.com/Brandsewa/bsec/pull/381) | [1](../changes/2026-12-05-claude-wishlist.md) |
| 2026-12-05 | Tax and GST rates by region and class | Tax | Live | Tested in code | Rates not confirmed by an accountant | [#371](https://github.com/Brandsewa/bsec/pull/371) | [1](../changes/2026-12-05-claude-tax-phases-2-4.md) |
| 2026-12-06 | Digital products | Catalog | Live | Tested in code | Walked locally | [#389](https://github.com/Brandsewa/bsec/pull/389) | [1](../changes/2026-12-06-claude-digital-products.md) |
| 2026-12-08 | Back-dated orders, order costs and profit | Orders | Live | Tested in code |  | [#392](https://github.com/Brandsewa/bsec/pull/392) | [1](../changes/2026-12-08-claude-order-backdate-costs-delete.md) |
| 2026-12-12 | B2B ordering for trade buyers | B2B | Live | Tested in code | Several screens not checked live | [#408](https://github.com/Brandsewa/bsec/pull/408) [#425](https://github.com/Brandsewa/bsec/pull/425) | [1](../changes/2026-12-12-claude-b2b-ordering.md) [2](../changes/2026-12-13-claude-b2b-design-updates.md) |
| 2026-12-12 | Installable admin app, order alerts, Android test app | Mobile | Live | Checked live | Checked on the owner phone 2026-12-13; test build only | [#409](https://github.com/Brandsewa/bsec/pull/409) [#414](https://github.com/Brandsewa/bsec/pull/414) | [1](../changes/2026-12-12-claude-mobile-app-push.md) [2](../changes/2026-12-13-claude-android-app.md) |
| 2026-12-12 | Account-first signup and simple trial billing | Billing | Live | Unconfirmed | Real trial expiry and payment not checked | [#403](https://github.com/Brandsewa/bsec/pull/403) [#405](https://github.com/Brandsewa/bsec/pull/405) | [1](../changes/2026-12-12-claude-signup-account-first.md) [2](../changes/2026-12-12-claude-simple-trial-billing.md) |
| 2026-12-16 | Order adjustments, profit, channel and B2B extra charges | Orders | Live | Tested in code |  | [#442](https://github.com/Brandsewa/bsec/pull/442) [#444](https://github.com/Brandsewa/bsec/pull/444) | [1](../changes/2026-12-16-claude-merchant-updates-dec16.md) [2](../changes/2026-12-17-claude-order-adjustments.md) |
| 2026-12-19 | Saved forms and form builder | Content | Live | Tested in code | Old contact forms not converted | [#454](https://github.com/Brandsewa/bsec/pull/454) [#455](https://github.com/Brandsewa/bsec/pull/455) | [1](../changes/2026-12-19-claude-saved-forms.md) [2](../changes/2026-12-19-claude-form-builder.md) |
| 2026-12-21 | AI apps can upload images | AI access | Live | Unconfirmed | Tests not run by the builder; no real upload | [#460](https://github.com/Brandsewa/bsec/pull/460) | [1](../changes/2026-12-21-claude-ai-media-upload.md) |
| 2026-12-21 | Promotions and free periods | Billing | Live | Tested in code | Percent-off codes charged through providers only faked in tests | [#461](https://github.com/Brandsewa/bsec/pull/461) | [1](../changes/2026-12-21-claude-promotions-lifecycle.md) |
| 2026-12-22 | Delhivery courier app | Shipping | Live | Checked live | Booking and label checked by owner; several parts not | [#469](https://github.com/Brandsewa/bsec/pull/469) [#489](https://github.com/Brandsewa/bsec/pull/489) | [1](../changes/2026-12-22-claude-delhivery-plan.md) [2](../changes/2026-12-24-claude-delhivery-boxes-pickup-label.md) |
| 2026-12-22 | Theme manager: installed themes and library | Themes | Live | Tested in code | Walked locally | [#471](https://github.com/Brandsewa/bsec/pull/471) | [1](../changes/2026-12-22-claude-theme-manager.md) |
| 2026-12-22 | Auth management and sign-in code by email | Accounts | Live | Tested in code | Real email delivery of the code not checked | [#480](https://github.com/Brandsewa/bsec/pull/480) [#483](https://github.com/Brandsewa/bsec/pull/483) | [1](../changes/2026-12-22-claude-auth-management.md) [2](../changes/2026-12-23-claude-email-sign-in-code.md) |
| 2026-12-23 | Platform refunds and live billing test plans | Billing | Live | Tested in code | No real provider call | [#477](https://github.com/Brandsewa/bsec/pull/477) | [1](../changes/2026-12-23-claude-refunds-and-billing-test.md) |
| 2026-12-23 | Super Admin redesign | Super Admin | Live | Checked live | Read-only look on production; saving not checked | [#484](https://github.com/Brandsewa/bsec/pull/484) | [1](../changes/2026-12-23-claude-superadmin-redesign.md) |
| 2026-12-25 | Merchant design system, dashboard home, new sign-in pages | Design | Live | Tested in code | Audit not finished (hub BQA) | [#491](https://github.com/Brandsewa/bsec/pull/491) | [1](../changes/2026-12-25-claude-admin-design-system.md) |
| 2026-12-25 | Abandoned cart recovery | Orders | Live | Tested in code | Walked locally | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-abandoned-cart-recovery.md) |
| 2026-12-25 | One address and phone field everywhere | Platform | Live | Tested in code | No order placed with it in a browser | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-address-phone-fields.md) |
| 2026-12-25 | Connections: Google and Meta in one place | Analytics | Live | Tested in code |  | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-analytics-connections.md) |
| 2026-12-25 | Bookings app | Apps | Live | Tested in code | Real emails and payment not checked | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-bookings-app.md) |
| 2026-12-25 | GSTIN and FSSAI collection and review | Compliance | Live | Tested in code | Not walked in a browser | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-business-compliance.md) |
| 2026-12-25 | Public changelog and "What's new" | Dashboards | Live | Tested in code | 13 drafts not published; own subdomain not set up | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-changelog.md) |
| 2026-12-25 | Lookbook app and later slider widgets | Apps | Live | Tested in code | Walked locally | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-lookbook-app.md) [2](../changes/2026-12-26-antigravity-rail-slider.md) |
| 2026-12-25 | A merchant can close their store | Settings | Live | Tested in code | Gateway cancel not checked | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-merchant-store-closing.md) |
| 2026-12-25 | Supliful and Roastify supplier apps | Apps | Live | Tested in code | Never tried with a real supplier account | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-supplier-apps.md) |
| 2026-12-25 | Reserved stock panel | Inventory | Live | Tested in code |  | [#498](https://github.com/Brandsewa/bsec/pull/498) | [1](../changes/2026-12-25-claude-reserved-stock-panel.md) |
| 2026-12-27 | Customer account and Super Admin in the merchant design | Design | Live | Tested in code | Audits in progress (hub BQA) | [#502](https://github.com/Brandsewa/bsec/pull/502) | [1](../changes/2026-12-27-claude-customer-account-design.md) [2](../changes/2026-12-27-claude-superadmin-design.md) |
| not released | Shiprocket courier integration | Shipping | On hold | Unconfirmed | Adapter exists, never called |  |  |
| not released | Marketplace: stores selling to stores | Marketplace | Built, not merged | Unconfirmed | Draft pull request 507 |  |  |
