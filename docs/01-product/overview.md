# Product overview

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

**bsec** (sold as bcom.si) is a multi-tenant commerce platform run by Brand Sewa for Indian direct-to-consumer stores, with support for selling in other countries. A merchant gets `{name}.bcom.si` or their own domain, a themed storefront and an admin. Many stores share one codebase and one database; each is walled off from the others.

| User | Uses |
|---|---|
| Shopper | The storefront and customer account |
| Merchant owner and staff | The store admin |
| Brand Sewa staff | Super Admin |

## What a store can do today

Catalog and inventory; storefront with a visual theme builder (blocks only, no merchant code); cart and checkout with cash on delivery and, per store, online payment; orders, returns, quotes, pre-orders, B2B trade ordering; customers and segments; discounts; GST and tax; finance ledger; blog, pages, media and forms; multiple markets; apps (bookings, lookbook, suppliers, Delhivery courier, state pricing); AI access; analytics.

Each feature and how well it is checked: [feature register](feature-register.md).

## Not available or not proven

- Shiprocket: on hold, never called.
- Delhivery: private app for chosen stores.
- Several providers have only been faked in tests (PayPal, Stripe sandbox runs).
- Marketplace (stores selling to stores): built, not merged.
- Android app: test build, not in an app store. No iPhone app.

## First store

The first real store is the platform's own pilot, on a `bcom.si` subdomain.

Marketing wording (what may be claimed to the public) follows [`apps/web/PRODUCT.md`](../../apps/web/PRODUCT.md), parts of which are out of date (finding F8).
