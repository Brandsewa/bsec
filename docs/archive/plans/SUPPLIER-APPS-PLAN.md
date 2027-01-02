# Supplier apps: Supliful and Roastify

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Two first-party apps (ADR-043) on one shared supplier base (ADR-078). A store connects its **own** supplier account with an API key, imports chosen products as drafts, and paid orders for those products are sent to the supplier, which packs and ships them to the shopper.

Sources read on 2026-12-25: [Supliful API docs](https://developers.supliful.com/) and its OpenAPI document (`https://public-api.supliful.com/v1/openapi.json`); [Roastify API docs](https://docs.roastify.app/) and its OpenAPI document (`https://api.roastify.app/openapi`, version 0.3.1, marked beta). Nothing here was tried against a real account: **no key was used and no order was placed.**

## 1. What each API allows

| | Supliful | Roastify |
|---|---|---|
| Base URL | `https://public-api.supliful.com` | `https://api.roastify.app` |
| Key | `Authorization: Bearer`, issued per connection in the Supliful app | `x-api-key`, one test and one live key per account |
| Access | per the merchant's Supliful plan | paid Roastify plan with a payment method on file |
| Test mode | `testMode: true` in the order body; never charged or shipped; erased after two hours | the test key (`rty_test_`); 5 units per order |
| Catalog | `GET /v1/products` (cursor pages): the products the merchant published to the connection. One SKU each, no variants | `GET /v1/products` (the merchant's own designed products with variants) |
| Supplier cost | **not given** (`retailPrice` is only a suggested consumer price, in USD) | per variant (`retailPrice`, US cents: what Roastify charges the merchant) |
| Stock | `available` true/false | `stockQty` (999 means unlimited) and `inStock` |
| Create order | `POST /v1/orders`, idempotency by `Idempotency-Key` / `externalOrderId` (unique per connection) | `POST /v1/orders`, `Idempotency-Key` (kept about 24 hours), `externalSourceId`; each line needs `sku` and a print `artworkUrl` |
| Cancel | only while `NEW` (about two hours) | only while `Created` |
| Status | `GET /v1/orders/{id}`: status, holds, shipments with tracking | `GET /v1/orders/{id}` and `/shipping` |
| Webhooks | signed `X-Supliful-Signature`, registered by hand in the Supliful app | Svix-signed, registered by hand in the Roastify portal |
| Rate limit | 429, limit not published | 100 requests a minute per key |

## 2. How it maps to their Shopify apps

| Shopify app behaviour | Here |
|---|---|
| Connect the account | The merchant pastes an API key on the app page. Stored encrypted; shown only as set or not set |
| Add products to the store | "Import products": the merchant ticks products, types **their own price**, and they are created as **drafts** with images, variants, SKU and (Roastify) cost |
| Product sync | Every six hours and on "Sync now": supplier cost, availability and artwork. Title, description, price, images and status set by the merchant are never touched |
| Automatic order sending | A paid order's supplier lines are sent within about a minute. A store can switch to "approve each order first" |
| Tracking sync | Polled every 30 minutes; a normal shipment is created on the order and the customer gets the usual shipping email |
| Billing | The supplier charges the merchant directly (card on file at the supplier). We never touch that money |

## 3. Not possible, or not built in this version

- Supliful gives **no supplier cost and no shipping cost** through the API, so the merchant types the cost (the variant's "Cost price") if they want profit figures.
- Neither API lets us design or publish a product. The merchant designs it at the supplier first; Roastify's artwork endpoint is not used.
- Roastify costs are in USD. They are written to the variant's cost price only when the store's currency is USD; otherwise the app page shows them and the merchant converts.
- No shipping rates at checkout from the supplier. The store's own shipping settings apply.
- Stock quantity is not mirrored unit by unit: a product is either sellable or sold out. A supplier quantity lower than what a shopper orders is caught by the supplier, not at checkout.
- New variants added at the supplier after import are not added automatically.
- Webhooks are not used yet (see ADR-078): polling covers status and tracking.
- Returns and supplier-side refunds are handled in the supplier's own dashboard.
- An order already in production cannot be cancelled; the app says so and the merchant settles it with the supplier.

## 4. Order rules

| Order | What happens |
|---|---|
| Paid online | Sent automatically (or waits for approval if the store chose that) |
| Cash on delivery, or a confirmed order that is not paid | Waits for approval. Never sent by itself |
| Online payment still pending, or cancelled or refunded before sending | Not sent |
| Part refunded before sending | Waits for approval |
| Mixed cart | Only the supplier's lines are sent; each supplier gets only its own lines; the rest is fulfilled as usual |
| Lines already shipped by hand | Not sent |
| Supplier out of stock or discontinued | Not sent; listed under problems with a retry button |
| Rejected by the supplier | Listed under problems with the supplier's message and a retry button |
| No reply from the supplier | Retried with the same idempotency key (Roastify: after first looking the order up) |
| Cancelled in the store after sending | Cancellation is requested at the supplier; if refused, listed under problems |
| Refunded after sending | Flagged as a problem; cancellation is requested if the supplier still allows it |

Only orders placed in the last 14 days are picked up, so enabling an app never sends old history.

## 5. Settings and safety

- The apps are **private**: a store sees one only after Super Admin allows it in Marketplace.
- Supliful starts in **test** mode (test orders, never shipped). Live is a switch with a confirmation. For Roastify the key itself decides test or live, and saving a live key asks for confirmation.
- Test orders never create a shipment or email a customer.
- Hosts are fixed in code. Supplier image URLs are downloaded with the same guarded fetcher as the product import.

## 6. To check later with a merchant's test key

1. `GET /v1/me` (Supliful) and the product list shape on a real account, including image URLs that download.
2. A test order through `NEW`, `ACCEPTED`, ship and complete with Supliful's test transitions.
3. The real error bodies for out of stock, bad address and duplicate `externalOrderId`.
4. Which state codes Supliful and Roastify accept outside the US and Canada.
5. Roastify: whether `imageUrl` of a user product is accepted as `artworkUrl`, the test-order limits, `/shipping` behaviour with the order simulator, and `GET /v1/orders` paging.
6. Rate limits under a large catalog.
