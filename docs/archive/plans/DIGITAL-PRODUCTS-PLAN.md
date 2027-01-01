# Digital products: plan

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: **built** (Claude, 2026-12-06, branch `feat/digital-products`, ADR-060). All phases were built together after the owner answered section 11.

**Owner decisions of 2026-12-06 (they override the text below where it differs):**
- Build now, for every plan and every merchant dashboard.
- Digital items are **prepaid only**: COD is refused.
- **5 downloads per file** by default; the limit and the expiry are configurable in the store settings and per product.
- **An account is required** to download. The token-link access described in the sections below was replaced by the signed-in-customer check (there is no bearer link to leak).
- Plan limits as recommended (Starter 1 GB / 100 MB per file, Growth 10 GB / 500 MB, Enterprise 50 GB / 2 GB), editable per tier and per store in Super Admin through the existing quota system.
- Licence keys are included.


## 1. Goal

A merchant can sell things the customer downloads or receives online (e-books, templates, presets, music, software, printables, course files, access links, licence keys) next to their physical products, in the same store, cart and checkout. The buyer gets the files the moment payment is confirmed: on the thank-you page, by email and in their account. The merchant controls access (limits, expiry, revoke, resend) and the files are never public.

Out of scope for this plan (separate plans if wanted): video streaming and hosted courses with lessons, memberships and recurring subscriptions, marketplace or affiliate payouts, DRM.

## 2. Audit of what exists

| Item | State | Use for digital |
|---|---|---|
| `products.requires_shipping` (`packages/db/src/schema/catalog.ts`) | Column, contract, admin field and bulk import/export exist | **Not used by checkout or shipping rates.** Becomes the basis of "no shipping needed" |
| `products.returnable` | Exists | Digital defaults to `false` |
| `products.hsn` | Exists, printed on invoices | Holds the **SAC** code for digital supplies (e.g. 998431 e-books/online content) |
| Checkout (`packages/domain/src/orders/checkout.ts`) | Requires a ship-to address, computes shipping rates, COD or online (`razorpay`/`stripe`/`paypal`) | Must allow an address-less order when nothing ships, and refuse COD for digital lines |
| Online payment (`payments/razorpay-checkout.ts`, ADR-046, ADR-048) | Razorpay window and Stripe Embedded Checkout, **test mode only** (rule 14) | Digital selling for real money waits on the owner enabling live keys |
| `order.paid` queue (`packages/db/src/queues.ts`) | Queue declared; `razorpay-checkout.ts` marks orders paid | The grant job hangs off "order paid" (after commit, ADR-006). No worker consumer exists yet |
| Media storage (`media/connection.ts`) | Local and S3-compatible (R2) drivers with `presignDownload`; `PRIVATE_MEDIA_FOLDERS = ["returns", "expense-receipts"]` | Add a private `digital` folder; short-lived presigned download |
| Download route (ADR-031, `media/download.ts`) | Same-origin `/media/download/...` with safe `Content-Disposition` | Reuse `sanitizeDownloadFilename`; the **public** route must never serve digital files |
| Fulfilment state machine (`orders/fulfillment-state-machine.ts`) | Courier states only (label, pick-up, transit, RTO) | Digital lines are fulfilled by an entitlement grant, not a fulfilment row |
| Refund lifecycle (ADR-055) | `succeeded` refund triggers ledger, credit note, email | Also revokes access to refunded digital lines |
| Notifications (`notifications/catalog.ts`, ADR-039) and platform mailer (ZeptoMail) | Store order emails exist | New events: digital delivery, files updated, link resend |
| Customer accounts (`customers/*`, `/account`) | Orders, addresses, profile, wishlist | New **Downloads** tab |
| Invoices (`orders/invoice-pdf.ts`, ADR-054/056/057) | GST invoice from order lines, place of supply from ship-to state | Place of supply from **billing** state when nothing ships |
| Markets (ADR-040), state pricing (ADR-044), discounts (ADR-045) | Work on variants | Work unchanged; shipping zones are skipped for digital lines |

## 3. Industry practice we follow

| Reference | Practice | Our take |
|---|---|---|
| Shopify (Digital Downloads app) | Files attached per **variant**; download limit and link expiry; resend email; files updated and re-sent to past buyers | Same model: files on the variant, product-level fallback |
| WooCommerce (virtual + downloadable) | "Virtual" removes shipping; "downloadable" grants **download permissions** per order line; access granted only once payment is complete; permissions can be regenerated or revoked | Our `digital_entitlements` table is the permission; grant only on `paid` |
| Gumroad / Lemon Squeezy / Payhip | Instant access page after payment, a buyer **library**, licence keys, PDF stamping with buyer email, "updates" sent to all buyers | Library = account Downloads tab; licence keys in Phase 5; stamping later |
| Easy Digital Downloads | Download logs per file with IP, abuse flags when one link is used from many IPs | `digital_download_events` and a simple abuse flag |
| Cloud storage practice (R2/S3) | Private bucket objects, short-lived presigned URLs, never a permanent public URL | 60-second presigned redirect, `no-store`, `noindex` |
| EU Consumer Rights Directive (for markets abroad) | Buyer consents that delivery starts at once and the right of withdrawal ends | Checkbox at checkout for carts with digital lines (copy per market) |
| India: Consumer Protection (E-Commerce) Rules 2020 | Return and refund policy shown before purchase | Product page and checkout state "Digital product, not returnable" (merchant can change) |
| India: GST (IGST Act s.12/13) | Online services use SAC codes; for B2C, place of supply is the buyer's address on record; exports are zero-rated | Billing state is collected; CA review before live (Q9) |
| schema.org / Google Merchant | Products without `shippingDetails`; `hasMerchantReturnPolicy` when not returnable | SEO output skips shipping for digital |

## 4. Product model

A product gets a **kind**: `physical` (today's behaviour), `digital` (files, links or keys) or later `service`. Kind drives sensible defaults, the flags stay the source of truth so mixed rules keep working:

| Kind | `requires_shipping` | `returnable` | Inventory | Delivery |
|---|---|---|---|---|
| physical | true | merchant | tracked | courier / manual fulfilment |
| digital | false | false (merchant may allow) | off by default (unlimited); on for limited editions or key pools | entitlement grant |

Each variant can carry its own deliverables (e.g. "PDF" vs "PDF + audiobook" variants). A deliverable is one of:

1. **File**: uploaded to private storage (PDF, EPUB, ZIP, MP3, MP4, images, fonts, LUTs, etc.).
2. **Link**: an external URL (Google Drive, Notion, Zoom, a course platform). Shown only after purchase.
3. **Licence key** (Phase 5): taken from a pool the merchant imports, or generated.
4. **Message**: rich text shown on the access page (instructions, redemption code).

Mixed carts (a book and its e-book) are allowed: shipping applies only to lines that ship.

## 5. Data model (new tenant tables, all `tenantTable()` + `forceRlsSql`, composite `tenantForeignKey`)

```
products            + kind text not null default 'physical'   -- 'physical' | 'digital'
                    + digital_settings jsonb                  -- {downloadLimit, accessDays, stampPdf, consentText}

digital_assets      id, product_id, variant_id null, kind ('file'|'link'|'message'|'license_pool'),
                    display_name, position, media_id null (private media row), url null, body_json null,
                    version int, size_bytes, sha256, content_type, status ('active'|'archived'),
                    created_at, updated_at
                    -- replacing a file archives the old row and inserts version+1; old buyers keep access to the new one

digital_entitlements id, order_id, order_item_id (unique), customer_id null, email citext,
                    variant_id null, product_title (copy), granted_at, expires_at null,
                    download_limit null, downloads_used int, revoked_at null, revoke_reason null,
                    token_hash bytea unique, token_issued_at, last_used_at

digital_download_events id, entitlement_id, asset_id, at, ip_hash, user_agent, outcome
                    ('ok'|'limit'|'expired'|'revoked'|'rate_limited')

license_keys (Phase 5) id, asset_id, key_ciphertext, status ('available'|'assigned'|'revoked'),
                    entitlement_id null, assigned_at
```

Notes:
- Files are `media` rows in the new private folder `digital`, so storage quota, SHA-256 dedupe and the storage drivers are reused. Private media is excluded from the media picker, public routes, sitemaps and `media_usages` that render on the storefront.
- The access token is 256 random bits, stored only as a hash (same pattern as `action_tokens`); the raw token is in the email link and the thank-you page.
- Licence keys are encrypted at rest (`TENANT_SECRETS_KEY` helper in `packages/payments/src/crypto.ts`, rule 7) and never logged.
- Migrations are expand-only (rule 10); `kind` defaults to `physical`, so existing products are unchanged.

## 6. Flows

### 6.1 Checkout
1. Cart and checkout compute `needsShipping = some(line => line.requiresShipping)` on the **server**.
2. When `needsShipping` is false: no ship-to address, no shipping rates, no pincode check. Collect **email** (required, delivery goes there), name, and **billing country + state** (for GST place of supply and market tax). Phone optional per store setting.
3. When the cart has any digital line, **COD is refused server-side** (`placeOrder` throws; the UI hides COD). Rule 12: totals still recomputed on the server.
4. Cart with digital lines shows a consent checkbox ("I want access now and understand digital products are not returnable"); stored on the order (`orders` note field or a new `consents` entry, audit trail).
5. Mixed carts behave as today for the shippable lines.

### 6.2 Grant (after payment, ADR-006)
1. Payment confirmed (`razorpay-checkout.ts` "mark paid", Stripe/PayPal equivalents, or staff "Mark as paid" for a manual order) enqueues `order.paid` inside the same transaction.
2. New worker consumer `digital.grant` (or the `order.paid` consumer) calls `grantDigitalEntitlements(ctx, orderId)`: idempotent (`unique(order_item_id)`), creates one entitlement per digital line, assigns licence keys, sets `fulfilled_qty` on the line, sets order `fulfillment_status` to `fulfilled` (all digital) or `partial` (mixed), writes `order_events`.
3. After commit it enqueues the `digital_delivery` notification (email with the access link and the list of items).
4. Grant **never** happens on `pending`, `authorized` or `cod_pending`.

### 6.3 Access and download
- **Access page** `/{market}/downloads/{token}` (storefront, own `loading.tsx`, rule 11): items, formats, sizes, remaining downloads, expiry, licence keys, links, messages. `noindex`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, never cached by `"use cache"`.
- **Download** `GET /api/digital/{token}/{assetId}`: validates the token hash, tenant, entitlement live (not revoked, not expired, under limit), per-entitlement and per-IP rate limit, increments `downloads_used` and writes a `digital_download_events` row in one transaction, then **302 to a 60-second presigned URL** with `Content-Disposition: attachment` (R2) or streams the file (local driver). Range requests are supported by R2 for large files and resumable downloads.
- **Account library** `/account/downloads`: every entitlement for the signed-in customer, including guest orders adopted after email verification (existing adoption flow). Same rules apply.
- **Lost link**: "Resend my downloads" form (order number + email) sends the link to the email on the order only, with the same anti-enumeration response and rate limits as password reset.
- Abuse flag: more than N distinct IP hashes per entitlement in 24 hours marks it for review in the admin (no automatic block in v1).

### 6.4 Refund, cancel, chargeback
- A `succeeded` refund (ADR-055) or a cancellation of a digital line **revokes** its entitlement (`revoke_reason = 'refund'|'cancelled'`), licence keys go to `revoked`. Partial refunds that do not cover a line leave it alone. Staff can override with a note (audit log).
- Digital lines are excluded from the returns portal unless the merchant made the product returnable.

### 6.5 Updates to files
Replacing a file creates version n+1; existing entitlements see the new file. An optional "Notify buyers" button enqueues a `digital_files_updated` email to all live entitlements of that variant (pg-boss batch, rate-limited, respects unsubscribe for non-transactional sends).

## 7. Screens

### Store admin (`apps/admin`, `docs/admin-ui-standards.md`, every route has `pendingComponent`)
- **Product editor**: "Product type" radio group (Physical / Digital) at the top; choosing Digital hides weight, dimensions, shipping and stock (stock can be re-enabled), sets Returnable off and shows:
  - **Files and access** card: upload (presigned, progress, resumable for large files), add link, add message, reorder, rename, replace (versioned), per-variant assignment, size and type shown; storage used vs plan.
  - **Delivery settings**: download limit (default from store setting), access period in days (blank = forever), consent text override; (i)-icon hints, not inline text.
- **Settings > Digital products** (new card under Checkout or Products): store defaults (limit, access days, require consent), resend behaviour, sender copy preview.
- **Order detail**: "Digital delivery" panel per line: granted at, downloads used / limit, expires, last download, abuse flag; actions **Resend email**, **Reset downloads**, **Extend access**, **Revoke / Restore** (permission `orders.fulfill`, each writes `audit_logs`, rule 6). Download log in a drawer (~40% wide).
- **Orders list**: filter "Has digital items"; digital-only orders skip the "Ready to ship" queues.
- **Bulk import/export**: new `Product kind` column; files are not imported (uploaded in the editor).

### Storefront (`apps/web`, `packages/blocks`)
- Product page: "Instant download" badge, file formats and sizes from the variant's assets, no delivery-date or pincode widget, return line says not returnable. JSON-LD without `shippingDetails`. Within the 50 KB gz product page budget (server-rendered, no new client JS).
- Cart: digital lines labelled "Delivered by email"; shipping estimate only for shippable lines.
- Checkout: address section collapses to billing country/state when nothing ships; COD hidden; consent checkbox.
- Thank-you page: when paid, links straight to the access page; when payment is still confirming, "Your downloads will appear here and in your email in a moment" (poll the order status with the existing pattern, no new library).
- Account: Downloads tab.

### Super Admin
- Plan limits: digital products on/off per plan, storage quota for private files, max file size (ADR-013/025 quota hierarchy).
- Platform view of storage used by digital files per store.

## 8. Tax, invoices and legal (CA review required before live)
- Digital supplies are services: SAC in the existing `hsn` field (label changes to "HSN / SAC" for digital); suggested tax class "Digital goods 18%" through ADR-056 suggestions.
- Place of supply for B2C domestic: billing state; B2B: GSTIN state (ADR-057 fields). Invoice prints "Place of supply" from billing when there is no ship-to.
- Sales to buyers outside India from an Indian seller are export of services (zero-rated under LUT when paid in foreign currency); markets abroad keep merchant-entered taxes (ADR-040). The CA confirms invoice wording.
- Policy starters (`policies/starters.ts`): a digital-products refund clause; the checkout consent text per market.
- Merchant terms: merchants must own the rights to what they sell; prohibited content clause; DMCA-style takedown contact. Super Admin can disable a store's digital files (platform audit log).

## 9. Security checklist
- Files only in the private `digital` folder; no public URL is ever built for them; the public `/media/download` route rejects that folder (test).
- Token hashed, constant-time compare, scoped to tenant; presigned URLs 60 s; `no-store`, `noindex`, `no-referrer`.
- Upload: allow-list of types with magic-byte checks (`media/types.ts`), size cap per plan, SHA-256; antivirus scan (ClamAV in the worker) is a later option (Q7).
- Grant only after `paid`; COD refused server-side; amounts recomputed server-side (rule 12).
- RLS on every table; isolation suite covers each new `admin.*` procedure; real-database tests for grant idempotency, revoke on refund, cross-tenant token use, limit and expiry.
- Licence keys encrypted, masked in admin lists, never in logs or Sentry breadcrumbs.

## 10. Phases and acceptance criteria

Each phase is one branch and one PR, verified by Claude against these criteria and the section 4 gate before the next starts.

### Phase 1: Foundation and ADR
- ADR-060 (digital products, entitlements, access tokens, COD rule).
- Migration: `products.kind`, `products.digital_settings`, `digital_assets`, `digital_entitlements`, `digital_download_events`, with RLS.
- Private media folder `digital`; upload and replace through the existing presign seam; excluded from public routes and picker.
- Contracts + domain + admin product editor "Product type" and Files card.
- **Accept:** a merchant creates a digital product with two files and a link on two variants; files are not reachable by any public URL (test); isolation and grant tests green.

### Phase 2: Checkout without shipping
- `needsShipping` in cart, checkout and `placeOrder`; address-less checkout with billing country/state; COD refused for digital lines; consent stored; invoices use billing state.
- **Accept:** digital-only order placed in test mode with no address; mixed cart charges shipping only for physical lines; COD attempt with a digital line fails on the server (real-DB test); invoice shows correct place of supply.

### Phase 3: Grant, access page, download, email
- `order.paid` consumer, `grantDigitalEntitlements`, access page, download route, `digital_delivery` email, resend form, thank-you page link.
- **Accept:** Razorpay/Stripe test payment grants access within seconds; email arrives (ZeptoMail test); limit and expiry enforced; a second webhook does not double-grant; another store's token returns 404; downloads logged.

### Phase 4: Admin control, account library, refunds
- Order detail Digital delivery panel and actions (audited); settings card; account Downloads tab; revoke on refund/cancel; abuse flag; "Notify buyers" on file update.
- **Accept:** refund revokes access; resend/reset/extend/revoke each write `audit_logs`; a signed-in buyer sees all purchases including adopted guest orders; storefront walked at 375 px and desktop, keyboard only.

### Phase 5: Licence keys
- Key pools per variant (CSV import or generated pattern), low-stock alert, assignment on grant, masked admin view, revoke on refund.
- **Accept:** pool of 3 keys sells 3 then shows sold out; keys encrypted at rest (test reads ciphertext).

### Phase 6: Later options (each needs an owner yes)
PDF stamping with buyer email (worker, new dependency), antivirus scan, pay-what-you-want pricing, bundles, pre-orders of digital items, product reviews limited to buyers, MCP tools for entitlements (ADR-050), analytics events (`digital_download`) in first-party analytics (ADR-047).

Every UI phase follows section 3a (Modern Web Guidance lookup for "file upload progress", "download link", "radio group", "address form autofill"; `legacy-scan` clear), and every phase writes a change record and updates Notion.

## 11. Open questions for the owner

| # | Question | Recommendation |
|---|---|---|
| Q1 | Digital products need online payment, which is test mode only today (rule 14). Build and test now in test mode, sell for real only after you enable live keys? | Yes |
| Q2 | Refuse COD for any cart with a digital line? | Yes (no way to take back a file after delivery) |
| Q3 | Default access: download limit and access period | 5 downloads per file, no expiry; account library re-downloads count against the same limit; merchant can change |
| Q4 | Guest checkout for digital products, or account required? | Allow guests (email link), invite them to create an account on the access page |
| Q5 | Which plans get digital products, and private storage per plan? | Starter: 1 GB / 100 MB per file; Growth: 10 GB / 500 MB; Enterprise: 50 GB / 2 GB |
| Q6 | Licence keys in the first release (Phase 5) or later? | Phase 5, after the core is live |
| Q7 | Antivirus scanning of merchant uploads | Later; allow-list + magic bytes in v1 |
| Q8 | External-link deliverables (Drive, Notion, Zoom) | Yes in v1, cheap and widely used |
| Q9 | CA review of SAC codes, place of supply and export wording | Required before live selling |
| Q10 | Who builds each phase (Claude, Antigravity, ZCode) | Claude builds 1 to 3 (security core), Antigravity 4 and 5, ZCode tests each phase |

## 12. Files likely touched

`packages/db/src/schema/catalog.ts`, new `packages/db/src/schema/digital.ts`, new migration; `packages/contracts/src/admin.ts` and storefront contracts; new `packages/domain/src/digital/` (assets, entitlements, access, grant, revoke); `orders/checkout.ts`, `orders/invoice-pdf.ts`, `orders/state-machine.ts` (fulfilment status for digital), `payments/razorpay-checkout.ts` (enqueue), `admin/returns.ts` and refund service (revoke); `media/types.ts`, `media/download.ts`; `notifications/catalog.ts`; `apps/worker` consumer; `apps/web` access page, download route, checkout, thank-you, account; `apps/admin` product editor, order detail, settings; `apps/platform` plan limits; `packages/domain/test/isolation.int.test.ts`; `docs/ARCHITECTURE.md`, `progress.md`.
