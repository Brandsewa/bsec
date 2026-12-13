# ADR-060: Digital products

- **Status:** Accepted
- **Date:** 2026-12-06
- **Plan reference:** docs/DIGITAL-PRODUCTS-PLAN.md

## Context
Merchants want to sell things that are not shipped: files (ebooks, templates, audio, video), links, messages and licence
keys. The platform had no product type for it, no private file storage for sold files, and a checkout that always asked
for an address and shipping.

## Decision
- **`products.kind` is `physical` or `digital`.** Per-product limits live in `products.digital_settings`; store defaults in
  `store_settings.digital_settings` (5 downloads per file, no expiry, consent on). Owner decision 2026-12-06: available to
  every plan, limits editable per store and per product.
- **Deliverables are `digital_assets`** (file, link, message, licence pool), versioned, optionally narrowed to a variant.
  A purchase is one **`digital_entitlements`** row per order line (unique on the order item, so granting is idempotent).
  `digital_download_events` is both the log and the count that enforces the limit; `digital_license_keys` holds keys
  encrypted with the tenant-secret key (`@bs/payments`) plus a SHA-256 for duplicate detection.
- **Files live only in the private bucket** (`R2_PRIVATE_BUCKET_NAME`, shared with return photos) under
  `digital/<tenantId>/<productId>/<assetId>.<ext>` (outside `tenants/`, so the return-photo
  clean-up rule can never delete sold files). Upload is a presigned PUT, then a finalize step that reads the
  real size and first bytes and checks them against an allow-list (no programs, scripts, SVG or HTML). Download is a
  60-second presigned GET with `Content-Disposition: attachment`.
- **An account is required to download** (owner decision). There are no bearer links: the download route checks the
  customer session, the entitlement's owner, the limit and the expiry, takes a row lock so two clicks cannot spend the last
  download, logs the attempt, and redirects to the signed URL. Cross-site requests are refused.
- **Prepaid only.** A cart with a digital line refuses COD at checkout and on draft orders. A signed-in customer is
  required. Digital-only carts skip shipping and the phone, but ask for the full billing address (country, state, city, postal code,
  for the invoice and tax) and keep the market's country restriction (amended 2026-12-07). The buyer ticks a consent box (immediate delivery, no returns); it is saved as an order event.
- **Grant after payment, after commit.** Access is granted when an order settles (the `order.created` job), when the state
  machine marks it paid or an admin draft is created paid (`digital.grant` queue), and by a 5-minute `digital.sweep` that
  also tops up licence keys and removes abandoned uploads. A full refund or a cancellation revokes access
  (`revokeDigitalForOrder`); staff can resend, reset, extend, revoke and restore.
- **Quotas** `digital_storage_mb` and `digital_file_mb` are ordinary quota definitions (Starter 1 GB / 100 MB, Growth
  10 GB / 500 MB, Enterprise 50 GB / 2 GB), so Super Admin edits them per tier or per store.

## Consequences
- Guests cannot buy digital items. A buyer who pays without an account waits until one exists for their email.
- Digital sales pay GST like any sale; the SAC code and the place of supply are for the owner's accountant to confirm.
- Without a private bucket, file uploads are switched off (links, messages and keys still work).
- Download counting counts a handed-out link, not a completed transfer.
- The plan's token-link access was dropped in favour of the account rule above.

## Amendment 2026-12-07
- Uploads are limited to PDF, EPUB, Office documents, images, TXT and CSV (owner decision). Design files, archives, audio, video and programs are sold as a link to the merchant's own Google Drive or similar.
- A message is formatted text in the validated policy block format (`digital_assets.body_rich`), and a link has a behaviour, `show` or `redirect` (`link_mode`). The order page shows a paid order's links and messages; a `redirect` link also offers a cancelable countdown. Files and licence keys are never shown on the order page.
- The delivery email wording is a store setting (`deliveryEmail`), validated like any merchant text.
