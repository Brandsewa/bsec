# Digital products

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 27. Digital products (ADR-060, plan `docs/DIGITAL-PRODUCTS-PLAN.md`)

A product has `kind` physical or digital. A digital product is delivered from the buyer's account after payment; nothing ships, nothing is returned, COD is refused.

**Data.** `products.kind`, `products.digital_settings` (per-product limits), `store_settings.digital_settings` (defaults), and four tenant tables in `packages/db/src/schema/digital.ts`: `digital_assets` (file, link, message, licence pool; versioned), `digital_entitlements` (one per order line, unique on the item), `digital_download_events` (log and the download count), `digital_license_keys` (encrypted, SHA-256 for duplicates).

**Storage.** Private bucket `R2_PRIVATE_BUCKET_NAME` only, key `digital/<tenantId>/<productId>/<assetId>.<ext>` (outside `tenants/` on purpose; store deletion removes it too). `digital/storage.ts`: allow-list with magic bytes, presigned PUT (30 min) and GET (60 s). Without the bucket, file uploads are off.

**Domain.** `digital/assets.ts` (settings, usage, assets, two-step upload with quota, replace, keys), `digital/entitlements.ts` (grant, library, `authorizeDownload`, staff actions, delivery email), `digital/revoke.ts` (used by refunds and the order state machine), `digital/checkout-info.ts` (what the checkout page needs). Quotas `digital_storage_mb` and `digital_file_mb` are in `system/quotas.ts`.

**Flow.** Checkout (`orders/checkout.ts`): any digital line needs a signed-in customer, refuses COD, needs the consent box when the store asks (saved as order event `digital.consent`); a digital-only cart skips shipping and the delivery address. Grant runs from the `order.created` job, the `digital.grant` queue (state machine paid, admin draft paid) and the `digital.sweep` safety net. A full refund or a cancel revokes.

**Messages, links and the delivery email (2026-12-07).** A message deliverable stores formatted text in `digital_assets.body_rich` (the policy block format, validated by `cleanDigitalRich` in `digital/rich.ts`, never HTML; `body` keeps the plain text). A link has `link_mode` `show` or `redirect` (migration 0132); a product can hold any number of links. The order page `/orders/[token]/thank-you` shows a paid order's links and messages through `listOrderDeliveryContent` (files and keys stay behind the sign-in) and, for the first `redirect` link, the cancelable countdown `AutoContinue`. `store_settings.digital_settings.deliveryEmail` (subject and rich body, placeholders `{{name}} {{order}} {{product}} {{store}}`, validated on save) replaces the intro of the `digital_delivery` email through `EmailData.customIntro`. Uploads accept PDF, EPUB, Office documents, images, TXT and CSV only (`DIGITAL_FILE_TYPES`); anything else is sold as a link (Google Drive and similar). Uploads are switched on only by the platform env `R2_PRIVATE_BUCKET_NAME` (plus bucket CORS), there is no Super Admin toggle.

**Surfaces.** Storefront `/account/downloads` (library) and `/api/storefront/digital/download` (session, ownership, limit, expiry, then a 302 to the signed URL). Admin: product editor "Product type" and "Files and access" cards, order page "Digital delivery" card, `/settings/digital`.
