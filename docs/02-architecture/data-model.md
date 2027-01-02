# Data model

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../ISSUE-LOG.md) were moved as written, not re-verified.

## Tables

Read from `packages/db/src/schema/` on 2027-01-01: **151 tables declared with `tenantTable()`** (row-level security) and **89 declared with `pgTable()`**. Some of the second group also carry a `tenant_id` without a policy (audit A1-01). Column details are in the schema files. This list goes stale when a table is added; regenerate or add the row.

| Schema file | Tenant tables | Other tables |
|---|---|---|
| `ai.ts` | `store_ai_settings`, `agent_connections`, `agent_call_log` | `oauth_clients`, `oauth_authorization_requests`, `agent_tokens` |
| `analytics.ts` | `analytics_events`, `analytics_traffic_daily`, `order_tracking`, `conversion_events`, `order_attribution` |  |
| `apps.ts` | `tenant_apps`, `state_prices` | `platform_apps`, `platform_in_states`, `platform_in_pincodes` |
| `b2b.ts` | `b2b_settings`, `price_lists`, `price_list_items`, `price_list_breaks`, `b2b_companies`, `b2b_contacts`, `b2b_orders`, `b2b_order_lines`, `b2b_order_versions`, `b2b_payments`, `b2b_claims`, `b2b_messages` |  |
| `blog.ts` | `blog_categories`, `blog_posts`, `blog_slug_redirects` |  |
| `bookings.ts` | `booking_classes`, `class_sessions`, `class_bookings` |  |
| `branding.ts` | `brand_settings` |  |
| `cart.ts` | `carts`, `cart_items`, `cart_recovery_messages`, `cart_recovery_suppressions` |  |
| `catalog.ts` | `media`, `media_usages`, `brands`, `locations`, `categories`, `products`, `product_options`, `variants`, `product_media`, `product_categories`, `collections`, `collection_products`, `inventory_levels`, `inventory_movements` |  |
| `changelog.ts` |  | `changelog_entries`, `changelog_reads` |
| `compliance.ts` | `compliance_documents` |  |
| `content.ts` | `themes`, `theme_copies`, `pages`, `page_versions`, `menus` |  |
| `custom-fields.ts` | `custom_field_definitions`, `custom_field_values` |  |
| `customers.ts` | `customers`, `customer_consent_events`, `customer_notes`, `customer_security_events`, `customer_addresses`, `wishlist_items`, `wishlist_events`, `wishlist_shares`, `customer_segments`, `customer_segment_members`, `customer_otps` |  |
| `digital.ts` | `digital_assets`, `digital_entitlements`, `digital_download_events`, `digital_license_keys` |  |
| `finance.ts` | `ledger_entries`, `expenses`, `fiscal_periods` |  |
| `identity.ts` | `roles`, `memberships`, `staff_invitations`, `audit_logs`, `customer_sessions` | `users`, `sessions`, `accounts`, `verifications`, `two_factors`, `staff_two_factors`, `security_events`, `user_notification_mutes`, `push_subscriptions` |
| `index.ts` |  | `_platform_meta` |
| `inventory-reservations.ts` | `inventory_reservations` |  |
| `lookbooks.ts` | `lookbooks` |  |
| `marketing.ts` | `newsletter_subscribers`, `forms`, `form_submissions`, `discounts`, `discount_redemptions`, `order_discount_applications`, `discount_codes` |  |
| `marketplace.ts` | `marketplace_imports`, `marketplace_receipts`, `marketplace_dropship_variants` | `marketplace_categories`, `marketplace_sellers`, `marketplace_listings`, `marketplace_listing_products`, `marketplace_listing_prices`, `marketplace_memberships`, `marketplace_purchases`, `marketplace_reviews`, `marketplace_label_jobs`, `marketplace_held_stock`, `marketplace_courier_entries`, `marketplace_dispatches` |
| `markets-config.ts` | `market_prices`, `market_fx_history`, `market_products`, `market_payment_methods`, `market_policies`, `market_tax_rules` |  |
| `markets.ts` | `markets`, `market_countries` | `platform_countries` |
| `notifications.ts` | `notification_tenant_rules`, `store_email_branding`, `notifications` | `notification_rules`, `platform_email_branding`, `platform_notifications` |
| `orders.ts` | `orders`, `order_items`, `order_adjustments`, `order_events`, `order_notes`, `number_sequences`, `action_tokens` |  |
| `payments.ts` | `payment_intents`, `payment_attempts`, `refunds`, `payment_methods` |  |
| `platform-auth.ts` |  | `platform_auth_providers`, `platform_google_client` |
| `platform-billing.ts` |  | `platform_billing_settings`, `platform_razorpay_plans`, `platform_intro_plans`, `platform_invoice_counters` |
| `platform-channel.ts` |  | `platform_channel_providers`, `platform_message_log` |
| `platform-email.ts` |  | `platform_email_settings`, `platform_email_log` |
| `platform-payments.ts` |  | `platform_payment_providers` |
| `platform-storage.ts` |  | `platform_storage_connections` |
| `platform.ts` | `tenant_feature_overrides` | `domains`, `feature_flags`, `platform_staff`, `platform_staff_invitations`, `support_sessions`, `tenant_deletions`, `tenant_closures`, `tenant_notes`, `export_files`, `platform_settings`, `platform_branding`, `platform_app_settings`, `platform_branding_versions`, `platform_backup_settings`, `platform_backup_checks`, `platform_restore_drills` |
| `policies.ts` | `store_policy_versions`, `store_policies` |  |
| `privacy.ts` | `privacy_settings`, `privacy_requests` |  |
| `product-import.ts` | `product_import_runs` |  |
| `quotas.ts` |  | `rate_limit_counters`, `quota_definitions`, `quota_tiers`, `quota_tier_limits`, `tenant_size_tiers`, `tenant_quota_overrides`, `quota_events`, `tenant_active_jobs` |
| `quotes.ts` | `quote_requests` |  |
| `redirects.ts` | `tenant_redirects` |  |
| `reviews.ts` | `reviews` |  |
| `saas.ts` | `onboarding_progress`, `exports`, `plan_change_requests` | `plans`, `plan_compare_rows`, `subscriptions`, `platform_invoices`, `platform_daily_metrics`, `platform_refunds`, `promotions`, `tenant_promotions`, `platform_audit_logs`, `platform_audit_log_archives`, `theme_templates`, `theme_previews`, `signup_leads`, `slug_reservations`, `reserved_slugs`, `tenant_owner_invites` |
| `search.ts` | `search_queries` |  |
| `settings.ts` | `store_settings`, `store_status`, `store_status_transitions`, `seo_settings`, `customer_account_settings` |  |
| `shipping.ts` | `fulfillments`, `fulfillment_items`, `tracking_events`, `returns`, `return_items`, `invoices`, `shipping_zones`, `shipping_rates`, `courier_pickup_points`, `courier_bookings`, `courier_quotes` |  |
| `social-auth.ts` | `store_social_auth`, `customer_identities` |  |
| `suppliers.ts` | `supplier_products`, `supplier_orders`, `supplier_shipments` |  |
| `system.ts` | `idempotency_keys`, `email_log` | `webhook_inbox` |
| `tax.ts` | `tax_classes`, `tax_registrations` |  |
| `tenant-secrets.ts` | `tenant_secrets` |  |
| `tenants.ts` |  | `organizations`, `tenants` |

### Older notes by file

What some tables are for, as written before. **Incomplete**: the generated list above is the full one. `T` = tenant table, `P` = platform table.

| File | Tables |
|---|---|
| `tenants.ts` | `organizations` P, `tenants` P |
| `identity.ts` | `users`, `sessions`, `accounts`, `verifications`, `two_factors` (Better Auth, platform staff only; `app_rw` has no access), `staff_two_factors` (store-staff authenticator, ADR-049), `security_events`, `user_notification_mutes` P, `push_subscriptions` P (phone push devices, ADR-063); `roles`, `memberships`, `staff_invitations`, `audit_logs`, `customer_sessions` T |
| `digital.ts` | `digital_assets`, `digital_entitlements`, `digital_download_events`, `digital_license_keys` T |
| `bookings.ts` | `booking_classes`, `class_sessions`, `class_bookings` T |
| `catalog.ts` | `media`, `media_usages`, `brands`, `locations`, `categories`, `products`, `product_options`, `variants`, `product_media`, `product_categories`, `collections`, `collection_products`, `inventory_levels`, `inventory_movements`, `reviews` T |
| `inventory-reservations.ts` | `inventory_reservations` T |
| `cart.ts` | `carts`, `cart_items` T |
| `customers.ts` | `customers`, `customer_security_events`, `customer_notes`, `customer_addresses`, `customer_consent_events`, `customer_segments`, `customer_segment_members`, `wishlist_items`, `wishlist_events`, `wishlist_shares`, `customer_otps` T |
| `orders.ts` | `orders`, `order_items`, `order_events`, `order_notes`, `number_sequences`, `action_tokens` T |
| `payments.ts` | `payment_intents`, `payment_attempts`, `refunds` T |
| `shipping.ts` | `fulfillments`, `fulfillment_items`, `tracking_events`, `courier_pickup_points` T, `courier_bookings` T, `courier_quotes` T, `returns`, `return_items`, `invoices`, `shipping_zones`, `shipping_rates`, `tax_classes`, `tax_registrations` T |
| `suppliers.ts` | `supplier_products`, `supplier_orders`, `supplier_shipments` T (supplier apps, ADR-078) |
| `lookbooks.ts` | `lookbooks` T (Lookbook app, ADR-079) |
| `marketing.ts` | `newsletter_subscribers`, `forms` (saved forms), `form_submissions`, `discounts`, `discount_redemptions`, `order_discount_applications`, `discount_codes` T |
| `content.ts` | `themes`, `pages`, `page_versions`, `menus` T |
| `branding.ts` | `brand_settings` T |
| `blog.ts` | `blog_categories`, `blog_posts`, `blog_slug_redirects` T (ADR-033) |
| `settings.ts` | `store_settings` (including `blog_settings` JSONB, `return_settings` JSONB, `order_settings` JSONB, `wishlist_settings` JSONB, `auto_publish_reviews`), `customer_account_settings`, `store_status`, `seo_settings` T |
| `search.ts` | `search_queries` T |
| `analytics.ts` | `analytics_events`, `analytics_traffic_daily`, `order_tracking`, `conversion_events`, `order_attribution` T (cookieless traffic events, their daily rollup, the server-side conversion context per order and per pre-order event, and the source of each order; ADR-047, migrations 0108, 0109, 0111, 0112 and 0113) |
| `system.ts` | `webhook_inbox`, `idempotency_keys`, `email_log` |
| `tenant-secrets.ts` | `tenant_secrets` T |
| `platform.ts` | `domains`, `feature_flags`, `tenant_feature_overrides`, `platform_staff`, `platform_staff_invitations`, `support_sessions`, `tenant_deletions`, `tenant_closures`, `tenant_notes`, `export_files` |
| `platform-storage.ts` | `platform_storage_connections` P |
| `platform-channel.ts` | `platform_channel_providers` P, `platform_message_log` P |
| `platform-payments.ts` | `platform_payment_providers` P (which payment gateways stores may connect; no secrets) |
| `platform-auth.ts` | `platform_auth_providers` P (Google sign-in switches), `platform_google_client` P (the platform Google client; secret encrypted) |
| `social-auth.ts` | `store_social_auth`, `customer_identities` T (a store's own Google sign-in for its customers) |
| `quotas.ts` | `rate_limit_counters`, `quota_definitions`, `quota_tiers` P, `quota_tier_limits` P, `tenant_size_tiers`, `tenant_quota_overrides`, `quota_events`, `tenant_active_jobs` |
| `saas.ts` | `plans`, `plan_compare_rows`, `subscriptions`, `platform_invoices`, `platform_audit_logs`, `theme_templates`, `signup_leads`, `slug_reservations`, `reserved_slugs`, `onboarding_progress`, `tenant_owner_invites`, `exports` |
| `quotes.ts` | `quote_requests` T |
| `markets.ts` | `markets` T, `market_countries` T, `platform_countries` P (ADR-040) |
| `markets-config.ts` | `market_prices`, `market_fx_history`, `market_products`, `market_payment_methods`, `market_policies`, `market_tax_rules` T (ADR-040) |
| `finance.ts` | `ledger_entries`, `expenses`, `fiscal_periods` T |
| `index.ts` | `_platform_meta` |

### Migrations (`packages/db/migrations/`, run only by `app_owner`)

| # | File | Adds |
|---|---|---|
| 0000 | `init` | base |
| 0001 | `extensions` | citext, pg_trgm |
| 0002 | `uuidv7` | uuid v7 function |
| 0003 | `m1_tables` | tenants, identity, RLS base |
| 0004 | `m2_tables` | catalog |
| 0005 | `m3_storefront` | cart, settings, content, branding |
| 0006 | `m4_payment_orders` | orders, payments |
| 0007 | `m5_fulfillment` | fulfillment, returns, invoices |
| 0008 | `m6_feature_flags` | feature flags |
| 0009 | `m7_rate_limits` | rate limit counters |
| 0010 | `m7_shipping_zones` | zones and rates |
| 0011 | `m75_membership_self_read` | membership self-read policy |
| 0012 | `m8_saas_platform` | plans, subscriptions, signups, quotas |
| 0013 | `m8_security_hardening` | hardening |
| 0014 | `m9_superadmin_saas` | super admin tables |
| 0015 | `m10_theme_library` | `theme_templates` draft/published, launch theme "Essential Commerce" |
| 0016 | `m10_theme_pages` | theme pages |
| 0017 | `platform_email` | `platform_email_settings` and email log (auth overhaul, phase A) |
| 0018 | `customer_auth` | `customers.phone` nullable, so customers can register with email + password |
| 0019 | `domain_bcom_si` | platform domain gobs.cloud -> bcom.si: rewrites platform `domains` hostnames and the default sender |
| 0020 | `preorders` | preorder flags on variants, ships_on on variants/orders/order_items, preorder_released_at |
| 0021 | `order_tags` | orders.tags text[] array for categorization and filtering |
| 0022 | `quotes` | products.price_on_request, quote_requests table with RLS and number sequences |
| 0023 | `returns` | returns & return_items resolution columns, product returnable flag, store returnSettings |
| 0024 | `catalog_indexing` | collections.indexable boolean for SEO indexing controls |
| 0025 | `categories_active_featured` | categories.is_active and is_featured columns |
| 0026 | `reviews` | reviews table with RLS, ratings check constraint, store_settings.auto_publish_reviews |
| 0027 | `product_categories_primary` | product_categories.is_primary column with unique index per product |
| 0028 | `customers_phase0` | customers is_guest, marketing consent fields, and customer_consent_events table |
| 0029 | `customers_phase1` | customer_notes table (staff notes timeline); migrates the single customers.note into the first note |
| 0030 | `customers_segments` | customer_segments and customer_segment_members tables (Customers Phase 2) |
| 0031 | `theme_template_archive` | `theme_templates.archived_at` (library draft / published / archived states) |
| 0032 | `theme_previews` | `theme_previews`: short-lived shareable snapshots of a theme draft (`/preview/<code>`); the web role can only read it |
| 0039 | `finance` | `ledger_entries`, `expenses`, `fiscal_periods` double-entry finance engine tables; expands `order_items.cost_price` (ADR-022) |
| 0040 | `settings_phase4` | `customer_account_settings` table (RLS), `store_settings.order_settings` JSONB, `customer_consent_events.text_version`/`ip_hash` |
| 0041 | `settings_phase5` | `payment_methods` catalogue table (RLS), `plan_change_requests` table (RLS) |
| 0042 | `settings_phase6` | `tax_classes` table (RLS), `order_items` tax snapshot (`taxable_value_paise`, `tax_paise`), `invoices.return_id`/`parent_invoice_id` |
| 0043 | `settings_phase7` | `store_policies` and `store_policy_versions` (append-only versions, no UPDATE/DELETE on versions for app_rw), `privacy_requests` table with anti-enumeration intake, action tokens, DPDP retention sweeps |
| 0044 | `settings_phase8` | `store_status` maintenance columns (`maintenance_starts_at`, `maintenance_ends_at`, `mode_before_maintenance`, `maintenance_allow_staff_preview`), `store_status_transitions` table (append-only, no UPDATE/DELETE for app_rw) |
| 0045 | `settings_flags_seed` | Seeds feature flags (`settings.gst_v2`, `settings.policies`, `settings.customer_accounts`, `settings.notifications`, `settings.storage`, `settings.maintenance`) with default_on = false |
| 0046 | `store_admin_no_payments` | Data fix: removes `payments.manage` from every existing `store_admin` system role (the seed had granted the full list); runs per tenant because `roles` is under forced RLS |
| 0047 | `platform_email_log_prune` | `app_rw` gets DELETE and column-level SELECT (`id`, `created_at`) on `platform_email_log` so the worker's 90-day retention prune can run, without reading recipient addresses |
| 0048 | `settings_update_offer_flag` | Seeds the `settings.update_offer` flag (default off): while on for a store, its owner is offered the new Settings features with an Update now / Don't update prompt (`admin.settingsUpdate.get/apply`, `admin/settings-update.ts`; applying writes per-store overrides for the six `settings.*` flags and audits `settings.update_applied`) |
| 0049 | `platform_storage_connections` | `platform_storage_connections` table (platform BYPASSRLS) with AES-256-GCM encrypted credentials, `media.storage_connection_id` column (nullable) |
| 0050 | `orders_archive` | `orders.archived_at` and `orders.archived_by` columns, `orders_tenant_archived_at_idx` index |
| 0051 | `quota_tiers` | `quota_tiers` and `quota_tier_limits` tables, backfill from `quota_definitions`, grants |
| 0052 | `channel_messaging` | `platform_channel_providers` (SMS & WhatsApp provider configuration with AES-256-GCM encrypted tokens), `platform_message_log` (zero-retention masked phone audit log, 90-day retention prune) |
| 0053 | `platform_payment_providers` | `platform_payment_providers` (Razorpay seeded enabled, Stripe disabled, per-provider live-mode switch; `app_rw` read-only), widens `payment_methods_provider_chk` to allow `stripe` |
| 0054 | `pages_hierarchy` | `pages.parent_id uuid NULL`, composite foreign key `(tenant_id, parent_id) -> pages(tenant_id, id)`, index on `(tenant_id, parent_id)` (max depth 3, hierarchical canonical URLs) |
| 0055 | `menus_kind` | `menus.kind text NOT NULL DEFAULT 'navigation'`, index on `(tenant_id, kind)` (navigation vs filter menus) |
| 0056 | `media_library` | `media` columns (kind, filename, title, alt, caption, duration_ms, status, trashed_at, width, height), `media_usages` table (RLS), quota keys `media_image_mb`, `media_video_mb`, `media_document_mb` |
| 0057 | `media_storage_key_uniq` | Unique index `media_tenant_storage_key_uniq` on `(tenant_id, storage_key)` (enforces storage key uniqueness per tenant) |
| 0058 | `media_usages_branding` | Backfills store branding columns (logo, dark logo, favicon, apple touch icon, social image) into `media_usages` |
| 0059 | `media_derivatives` | `media` columns: `derivatives` (jsonb), `dominant_color` (text), `focal_x` (real), `focal_y` (real) |
| 0060 | `collection_description` | `collections.description` (text, nullable, plain text up to 300 characters; shown on archive cards) |
| 0061 | `blog` | `blog_categories` (parent and child only), `blog_posts` (sanitised HTML body, draft / scheduled / published), `blog_slug_redirects`, `store_settings.blog_settings`, widens the `media_usages` owner types with `blog_post` and `blog_category` (ADR-033) |
| 0062 | `friendly_ids` | `products.product_number` (per-store running number shown as BCPID-n, unique with `tenant_id`), `tenants.store_number` (platform-wide, BCSID-nnnn, sequence `tenants_store_number_seq`); both backfilled in creation order |
| 0063 | `feature_flag_lifecycle` | `feature_flags.kind` (`release` or `kill_switch`), `description`, `retired_at` (a retired flag is always on); `catalog`, `checkout`, `fulfillment` become kill switches |
| 0064 | `audit_log_archives` | `platform_audit_log_archives` (insert/delete only; hides rows from the default audit view while `platform_audit_logs` stays append-only) |
| 0065 | `shipping_regions_tiers` | `shipping_zones.states` (empty = whole country), `shipping_rates` price tiers (`min/max_subtotal_paise`) and weight tiers (`min/max_weight_grams`), rate types `price_tier` and `weight_tier` |
| 0066 | `custom_fields` | `custom_field_definitions`, `custom_field_values` (tenant tables, forced RLS, ADR-034); `plans.features.custom_fields` (Growth and Pro) |
| 0067 | `promotions` | `promotions`, `tenant_promotions` (platform tables, ADR-035; promotions last at most 12 months, one active per store) |
| 0068 | `signup_default_template` | `theme_templates.is_signup_default` (at most one flagged; new self-service stores start with it, else the launch theme) |
| 0069 | `platform_billing_settings` | `platform_billing_settings` (one row: encrypted Razorpay test and live keys for charging merchants, mode, enabled, grace days; `app_platform` writes, `app_saas` reads; ADR-036) |
| 0070 | `billing_plans_and_invoice_series` | `platform_razorpay_plans` (Razorpay plan ids per plan, interval, mode and amount), `platform_invoices.provider_payment_id` (unique: one invoice per payment), `platform_invoice_counters` (gapless financial-year invoice numbers) |
| 0072 | `cashfree_gateway` | `platform_billing_settings` Cashfree test and live App ID and encrypted secret columns, `provider` check (`razorpay`, `cashfree`); `payment_methods.provider` check widened to include `cashfree`; `platform_payment_providers` row `cashfree` (disabled, live mode closed) (ADR-037) |
| 0071 | `billing_dunning_and_invoice_profile` | `subscriptions.past_due_since` and `dunning_stage` (billing B5); `platform_billing_settings` invoice issuer columns (`invoice_legal_name`, `invoice_address`, `invoice_state`, `invoice_gstin`, `invoice_sac`, `gst_rate_bps`) (billing B6) |
| 0073 | `platform_settings` | single-row `platform_settings` (id `default`): `require_staff_mfa` toggle for platform staff TOTP (Super Admin, platform_owner only); table created empty so absence means the environment default |
| 0074 | `category_types` | `categories.type` (manual or automated), `match`, `rules` and `sort_order`: categories use the collection model (expand-only; existing categories stay manual in assigned order) |
| 0075 | `collection_category_long_description` | `categories.description_json` and `collections.description_json` (JSONB, nullable): the long, formatted description shown below the product list, in the policy block format (headings, paragraphs with bold, italic and https links, lists, dividers; never HTML). The existing plain `description` is now the short description under the title (expand-only, no new table) |
| 0076 | `platform_google_auth` | `platform_auth_providers` (switches, row `google`: `enabled`, `staff_signup_allowed`, `customer_signin_allowed`, `one_tap_allowed`) and single-row `platform_google_client` (Client ID, AES-256-GCM secret, last test); read-only for `app_rw`; marks existing platform staff emails verified so Google can link (ADR-038) |
| 0077 | `customer_google_signin` | tenant tables `store_social_auth` (a store's own Client ID, enabled, one-tap, the verified Client ID and host) and `customer_identities` (customer to Google `sub`), forced RLS, composite foreign key to `customers` (ADR-038) |
| 0078 | `subscription_authorized_at` | `subscriptions.authorized_at` (when the merchant finished authorising automatic payment; set by the gateway webhook or by a direct Cashfree status check on Plan and billing) |
| 0079 | `platform_trial_policy` | `platform_billing_settings.trial_enabled` and `trial_days` (the free trial new stores get; Super Admin, Platform billing; read by signup and store creation, public `GET /api/saas/trial`) |
| 0081 | `domain_routing_checks` | `domains.routing_status`, `routing_detail`, `routing_checked_at`: what a custom domain's own DNS and a real HTTP probe showed (a domain is `active` only when it is `reachable`; `degraded` after 3 failed daily re-checks) |
| 0083 | `customer_identity_picture` | `customer_identities.picture`: the Google profile photo URL, display only (header avatar) |
| 0084 | `review_source` | `reviews.source` (`customer`, `manual`, `import`); review statuses now also `spam` and `archived` (no constraint, text column) |
| 0085 | `discount_show_on_storefront` | `discounts.show_on_storefront` (default false): lists the code in the product-page coupon cards; discount status gains `archived` |
| 0086 | `form_submissions` | `form_submissions` (tenant, forced RLS): contact-form messages from the theme's Contact form block, read in Admin > Form submissions |
| 0087 | `markets_foundation` | `markets`, `market_countries` (tenant, forced RLS), `platform_countries` (platform, seeded IN/US/CA, `app_rw` read only); `store_settings.unit_system`; `carts.market_id`, `orders.market_id/base_currency/fx_rate/base_grand_total`; backfills one base market per store (ADR-040) |
| 0088 | `markets_config` | `market_prices`, `market_fx_history`, `market_products`, `market_payment_methods`, `market_policies`, `market_tax_rules` (tenant, forced RLS); `markets.tax_collect/tax_shipping_too/compliance_ack_*`; `shipping_zones.market_id`; `orders.tax_breakdown/policy_snapshot`; PayPal in provider checks and `platform_payment_providers`; `plans.price_*_usd_cents` and `limits.max_extra_markets` (ADR-040) |
| 0089 | `market_scope_functions` | SQL functions `market_variant_price`, `market_product_visible` and the restrictive `market_visibility` policy on `products`: storefront reads inside `withMarketScope` see the shopper's market prices and catalog (ADR-040) |
| 0095 | `platform_site_kind` | `tenants.kind` (`store` default, `platform_site`), one `platform_site` row at most, reserved slug `bcom-platform-site`: the internal record holding bcom.si's content (ADR-042) |
| 0094 | `platform_invoice_currency` | `platform_invoices.currency` (INR default; USD for PayPal charges, with no GST); PayPal subscriptions' existing invoices backfilled to USD, tax 0 |
| 0097 | `tenant_apps_pinned` | `tenant_apps.pinned` (an installed app shown in the admin sidebar) |
| 0098 | `market_price_fast_path` | `market_variant_price` returns the variant's own price at once when no market or state scopes the request (same results, fewer lookups per listing) |
| 0099 | `platform_branding` | Single-row platform brand tokens (logos, favicon, colours, buttons); Super Admin Branding page, `platform.branding.*`; public `GET /api/brand` feeds the website, dashboards and sign-in pages (`@bs/ui` `loadPlatformBrand`/`PlatformLogo`) |
| 0101 | `order_discount_applications` | Discount engine phase 0 (ADR-045): what each discount did to an order (code and title snapshots, class, goods amount, waived shipping); tenant table, forced RLS |
| 0102 | `discount_rules` | Discount engine phase 1: `discounts.rules` jsonb (cap, exclude sale items, once per order, tiers, free-shipping limits, buy-x-get-y and bundle settings) |
| 0104 | `cart_auto_free_qty` | `cart_items.auto_free_qty`: how many units of a cart line the store added by itself for a free-item offer (section 22) |
| 0103 | `discount_code_lists` | Discount engine phase 4: `discounts.uses_code_list` and the `discount_codes` table of generated single-use codes (tenant, forced RLS) |
| 0107 | `seo_indexnow_watermark` | `seo_settings.indexnow_pinged_at` (nullable): when the IndexNow sweep last notified search engines of this store's changed pages; NULL = not enrolled (docs/SEO-GEO-AEO-PLAN.md Phase 2) |
| 0106 | `billing_region_gateways` | `platform_billing_settings.international_provider` (paypal or razorpay), `national_backup_enabled`, `international_backup_enabled` (primary and backup gateway per region, ADR-046); `platform_razorpay_plans.currency` (INR or USD) and its unique key now includes it |
| 0105 | `seo_reset_old_ai_crawler_defaults` | Data only: `seo_settings.ai_crawlers` rows still equal to the old default (five blocked AI bots) are set to NULL so existing stores follow the new default (`docs/SEO-GEO-AEO-PLAN.md` 3.1) |
| 0114 | `hot_path_indexes` | Platform audit A10-02: indexes only (no column or constraint change) for `audit_logs (tenant_id, created_at desc)`, `accounts (user_id)`, `memberships (user_id)`, `customer_sessions (tenant_id, user_id)`, `domains (tenant_id)`, `order_items (tenant_id, variant_id)` and `discount_redemptions (tenant_id, customer_id)`, which had none. Existing migrations are now locked by checksum (`packages/db/migrations/checksums.json`, checked by `pnpm docs:check`). |
| 0119 | `ai_access` | AI access over MCP (ADR-050): tenant tables `store_ai_settings`, `agent_connections`, `agent_call_log` (forced RLS); platform-scoped `oauth_clients`, `oauth_authorization_requests`, `agent_tokens` (no RLS, `app_rw` has narrow grants: select, insert, delete, update of named columns only); `plans.features.ai_access` (Growth and Pro), feature flag `ai_access`, six `ai_*` quota keys. Expand-only |
| 0120 | `store_redirects` | Store redirects (ADR-051): tenant table `tenant_redirects` (forced RLS; `from_path` citext, `to_path`, `status_code` 301/302/307/308, `source` manual/import/auto), unique per store and source path |
| 0121 | `platform_backups` | Backup monitoring (docs/BACKUP-DR-PLAN.md G10): platform tables `platform_backup_settings` (single row: alert thresholds, drill cadence, alert emails), `platform_backup_checks` (one row per worker check, pruned after 14 days) and `platform_restore_drills` (drill log). No tenant data, no RLS. Expand-only |
| 0122 | `variant_delete_keeps_order_history` | `order_items.variant_id` nullable, cleared when its variant is deleted (`ON DELETE SET NULL ("variant_id")`); `reviews_variant_fk` and `product_media_variant_fk` rebuilt the same way (their plain two-column SET NULL also cleared `tenant_id` and failed). A variant can be deleted once every order with it is cancelled, returned or delivered. Expand-only |
| 0123 | `refund_lifecycle` | `refunds.completed_at` (when the money moved; readers use `coalesce(completed_at, created_at)`) and `refunds.failure_reason` (ADR-055) |
| 0127 | `refund_approval` | `refunds.approved_at`: a store admin's approval of a large refund (ADR-055 amendment) |
| 0124 | `refund_details` | `refunds.reason_category` and `refunds.bank_reference` (ADR-055) |
| 0125 | `tax_class_any_rate` | `tax_classes.rate_bps` accepts any value from 0 to 10000 (was the seven GST slabs) |
| 0126 | `tax_rates_by_class` | `market_tax_rules.tax_class_id` and `mode` (add/replace), `order_items.tax_lines`, `tax_registrations` (tenant, forced RLS) (ADR-056) |
| 0128 | `order_gst_status` | `orders.gst_status`: the store's GST status when the order was placed (ADR-057). Expand-only |
| 0129 | `wishlist` | Wishlist reshaped, `wishlist_events`, `wishlist_shares`, `store_settings.wishlist_settings`, analytics event `add_to_wishlist` (ADR-059) |
| 0131 | `digital_products` | `products.kind` and `digital_settings`, `store_settings.digital_settings`, `digital_assets`, `digital_entitlements`, `digital_download_events`, `digital_license_keys` (forced RLS), quotas `digital_storage_mb` and `digital_file_mb` (ADR-060) |
| 0132 | `digital_rich_messages` | `digital_assets.body_rich` (formatted message) and `link_mode` (`show` or `redirect`). Expand-only |
| 0133 | `order_costs_backdating` | `expenses.order_id` (cleared if the order is deleted), `orders.paid_on`, empty default `store_settings.order_prefix`; clears auto-generated order prefixes (ADR-061) |
| 0134 | `form_submission_reference` | `form_submissions.reference` (short id filled by a volatile default, older rows included) and `choice_label`. Expand-only |
| 0135 | `store_sells_intent` | `store_settings.sells_physical` and `sells_digital` (what the owner said they sell at signup; both default true, stored now and enforced later). Expand-only |
| 0136 | `intro_offer` | `platform_billing_settings.intro_enabled`, `intro_months`, `intro_price_paise` (the introductory price after the trial, off by default, Super Admin > Platform billing), `subscriptions.queued_provider_subscription_id` (the second Razorpay subscription that starts when the intro months end), `platform_intro_plans` (the Razorpay plan behind the intro price per mode, currency and amount, created by the Super Admin plan sync). Expand-only |
| 0137 | `intro_plans_grants` | `platform_intro_plans` is revoked from `app_rw` and granted to `app_platform` (like `platform_razorpay_plans`); `app_saas` gets SELECT in `saas-grants.ts`. The web app only reads it |
| 0138 | `subscription_intro_details` | `subscriptions.intro_price_paise`, `intro_ends_at`, `intro_next_plan_code` (what the billing page and the sidebar trial card say about an introductory offer). Expand-only, nullable |
| 0139 | `b2b` | Eleven tenant tables for B2B ordering (ADR-062): `b2b_settings`, `price_lists`, `price_list_items`, `price_list_breaks`, `b2b_companies`, `b2b_contacts`, `b2b_orders`, `b2b_order_lines`, `b2b_order_versions`, `b2b_payments`, `b2b_claims`, all with forced RLS |
| 0130 | `editable_store_roles` | Data only (ADR-058): explicit permissions on existing roles and the three new system roles, per tenant under forced RLS |
| 0118 | `staff_two_factors` | Store-staff authenticator (ADR-049): table `staff_two_factors` and `users.store_two_factor_enabled`, separate from the platform-only `two_factors`. Expand-only. |
| 0117 | `customer_account_security` | Shopper account security (ADR-049): tenant table `customer_security_events` (forced RLS, composite FK) and `customers.consent_sms`, `consent_whatsapp`, `channel_consent_updated_at`. Expand-only. |
| 0116 | `account_profile_security` | Account and Profile (ADR-049): `users.job_title`, `timezone`, `date_format`, `time_format`, `default_landing`, `ui_density`; global tables `security_events` (append-only for `app_rw`) and `user_notification_mutes`. Expand-only. |
| 0115 | `platform_login_panel` | Adds nullable `platform_settings.login_panel` (jsonb): text, colours and optional https picture of the panel beside the store-admin sign-in form. NULL means the built-in default. Domain `platform/login-panel.ts` (validated, no HTML or CSS); Platform API `settings.getLoginPanel` (any staff) and `settings.updateLoginPanel` (platform_admin and up, audited as `platform_settings.login_panel`); public read `GET /api/public/login-panel` (web, 60 s cache; on the middleware public list, or the platform root host answers "Store Not Found"); Super Admin page `/login-page` ("Sign-in page"); admin `components/split-auth-shell.tsx` (form 60%, panel 40%). |
| 0113 | `order_attribution` | Merchant analytics Phase 2, attribution (ADR-047): where an order came from (referrer host, utm source, medium, campaign, landing path); tenant table, forced RLS, composite FK to `orders` (cascade), unique per order. Expand-only |
| 0112 | `conversion_events` | Merchant analytics slice 5c (ADR-047): server-side Meta `AddToCart` and `InitiateCheckout` events (event id, value, items, request details, status); tenant table, forced RLS, unique per store and event id. Expand-only |
| 0111 | `order_tracking` | Merchant analytics slice 5b (ADR-047): per-order consent, request details and per-platform status for the server-side conversion APIs; tenant table, forced RLS, composite FK to `orders` (cascade). Expand-only |
| 0110 | `privacy_settings.consent_settings` | Merchant analytics slice 5 (ADR-047): one nullable jsonb column for the cookie banner wording and optional GA4 / Meta Pixel ids; null = banner off. Expand-only |
| 0109 | `analytics_traffic_daily` | Merchant analytics slice 2 (ADR-047): daily traffic rollup (sessions, page views, product views, carts, checkouts, bounces by dimension and key); aggregate counts only; tenant table, forced RLS. Expand-only |
| 0108 | `analytics_events` | Merchant analytics slice 1 (ADR-047): cookieless storefront traffic events (type, visitor hash, path, referrer host, utm, country, device); tenant table, forced RLS, CHECKs on type and device. Expand-only |
| 0100 | `platform_branding_versions` | Append-only brand history (last 20 kept); `platform.branding.history` / `restore`; brand also carries name, tagline and an enumerated font, derives a primary shade ramp, and feeds `GET /api/brand/og` (share image) and `/api/brand/manifest` (web manifest) |
| 0096 | `apps_state_pricing` | Apps framework and State Pricing: `platform_apps`, `platform_in_states`, `platform_in_pincodes` (platform data, `app_rw` read only), `tenant_apps` and `state_prices` (tenant, forced RLS), `carts.price_region`, `orders.price_region`, `market_variant_price` now state-aware while `app.price_region` is set (ADR-043, ADR-044) |
| 0093 | `platform_billing_paypal_enabled` | `platform_billing_settings.paypal_enabled` (PayPal on or off for stores outside India); `provider` is now the national gateway only (razorpay or cashfree), and a row that had `provider='paypal'` becomes `paypal_enabled=true`, `provider='razorpay'` |
| 0090 | `platform_billing_paypal` | PayPal sandbox/live credential columns on `platform_billing_settings` (platform secrets, encrypted); platform billing of non-India merchants by PayPal Orders v2 links per cycle (ADR-040, WP-5) |
| 0091 | `product_import_runs` | Tenant table (FORCE RLS) tracking each product CSV import: status, counters, image progress and up to 1,000 problems |
| 0092 | `plan_editor` | `plans.tagline/audience/badge/card_bullets` (customer-facing copy; a bullet can link to a limit so the printed number is the enforced one) and platform table `plan_compare_rows` (the long comparison table: group, label, hint, optional `limit_key`, per-plan cells, sort, visibility); seeds copy for the three plans and the table, prices and limits unchanged |
| 0082 | `notification_manager` | `notification_rules` and `platform_email_branding` (platform, `app_rw` read only), `notification_tenant_rules`, `store_email_branding` and `notifications` (tenant, RLS), `platform_notifications` (Super Admin inbox; `app_rw` INSERT, DELETE, SELECT(id, created_at)), function `notification_platform_recipients(roles)` (the only way the worker learns Super Admin recipients). ADR-039 |
| 0080 | `subscription_payment_required` | `subscriptions.payment_required` (a self-service store created with the free trial off; the admin shows "Activate your store" until the first payment; cleared by the first charge) |
| 0140 | `push_subscriptions` | Global table `push_subscriptions`: phone push devices per person (ADR-063). Expand-only |
| 0141 | `b2b_credit` | `b2b_companies.credit_limit`, `hold_when_overdue` (ADR-062) |
| 0142 | `b2b_margin` | `price_lists.method` (percentage or margin off MRP) |
| 0143 | `b2b_claim_photos` | `b2b_claims.photos` (private return-photo media) |
| 0144 | `b2b_schemes` | `price_list_items.free_every`, `free_qty` (buy N, get M free) |
| 0145 | `platform_app_settings` | Platform table: name, icon, colours and release log of our mobile apps (ADR-064). Expand-only |
| 0146 | `b2b_plan_and_receipt` | `plans.features.b2b` (Growth and Pro) and `b2b_orders.received_at`, `received_by` (ADR-062). Expand-only |
| 0147 | `b2b_vouchers` | `b2b_payments.voucher_number` (receipt and refund vouchers, ADR-062). Expand-only |
| 0149 | `order_channel` | `orders.channel` (`online` or `offline`, default `online`, CHECK): where the sale happened, for the analytics channel split. Expand-only |
| 0150 | `order_shipping_adjustment` | `orders.shipping_adjustment` (signed bigint, default 0, store currency): the merchant's internal correction to the shipping cost of one order. Expand-only |
| 0151 | `order_extra_charges` | `orders.extra_charges` (jsonb `[{ label, amount }]`, default `[]`): named charges (packaging, handling...) that are part of `shipping_total` and are shown as their own lines. Expand-only |
| 0152 | `order_adjustments` | New tenant table `order_adjustments` (RLS forced): internal signed adjustments per order (`shipping`, `damage_claims`, `other`, with remarks); copies existing `orders.shipping_adjustment` values in as shipping adjustments (old column kept, no longer read). Expand-only |
| 0153 | `price_list_item_ignore_stock` | `price_list_items.ignore_stock` (boolean, default false): the quantity override. Buyers on the list may order any quantity of that variant; the B2B stock check, reservation and deduction are skipped. Expand-only |
| 0154 | `order_adjustment_direction_fix` | Data fix: flips the sign of `order_adjustments` rows entered through the form (`posted = true`) and posts a correcting ledger entry for each. Stored amount: positive = cost to the store, negative = money in (claim or refund); the form's Subtract is a cost, Add is money in |
| 0148 | `b2b_design_updates` | `b2b_messages`; `b2b_orders.archived_at` and status `draft`; readable ids (`code`, `entry_no`). Expand-only |
| 0155 | `saved_forms` | `forms` (tenant, forced RLS; handle unique per store, `kind` contact/subscribe/lead, `status`, versioned `config` JSON) and nullable `form_submissions.form_id` (composite FK, `ON DELETE SET NULL (form_id)`). Expand-only; the older Contact form block is unchanged |
| 0156 | `form_submission_answers` | `form_submissions.answers` (jsonb, nullable): every answer of a saved form in field order as `{id, kind, label, value}`. Expand-only; older rows keep the fixed columns |
| 0157 | `forms_archived_status` | Widens `forms_status_chk` to allow `archived` (forms are archived before they can be deleted). Expand-only |
| 0158 | `promotion_archive_lifetime` | `promotions.archived_at` (archived promotions are always off; only archived ones can be deleted), `tenant_promotions.promotion_code` (code kept after delete) and `comped_subscription`, kind `lifetime_free` on both tables (ADR-035 addendum) |
| 0168 | `app_theme_numbers` | `platform_apps.app_number` (shown as BCAID-0001) and `theme_templates.theme_number` (BCTID-0001), each from a sequence. Expand-only. |
| 0167 | `superadmin_insights` | `platform_daily_metrics` (one row per IST day: recurring revenue and store counts, written by the hourly trial sweep), `tenant_notes.pinned_at`, corrected Delhivery description. Expand-only. |
| 0166 | `auth_suspension` | Auth management (ADR-069): `users.suspended_at`, `users.suspended_reason`, index on `security_events.created_at`. Expand-only. |
| 0159 | `promotion_razorpay_offer` | `promotions.razorpay_offer_id_test` and `razorpay_offer_id_live`: the Razorpay Dashboard offer that discounts a percent-off promotion |
| 0160 | `b2b_min_order_value` | `price_lists.min_order_value` (paise; null = none). Expand-only |
| 0161 | `theme_copies` | `themes.base` and tenant table `theme_copies` (ADR-066). Expand-only |
| 0162 | `delhivery_app` | Delhivery app (ADR-067): `courier_pickup_points`, `courier_bookings` (tenant, forced RLS), `tracking_events.external_key`, private catalog row. Expand-only |
| 0163 | `delhivery_environment` | `courier_bookings.environment` and `courier_pickup_points.environment` (`test`/`live`, default test); pickup uniqueness now per environment |
| 0164 | `courier_quotes` | New tenant table `courier_quotes` (forced RLS): the courier rate used as a manual order's shipping charge. Expand-only |
| 0169 | `courier_boxes` | `extra_boxes` (jsonb) on `courier_bookings` and `courier_quotes`: boxes after the first in one shipment (ADR-070). Expand-only |
| 0170 | `cart_recovery` | `cart_recovery_messages` and `cart_recovery_suppressions` tenant tables and `carts.recovered_from_cart_id` (ADR-074). Expand-only |
| 0171 | `bookings_app` | `booking_classes`, `class_sessions`, `class_bookings` (forced RLS) and the Bookings app row (ADR-073). Expand-only |
| 0172 | `tenant_closures` | A store its owner closed (ADR-075): who, why, previous state, `retain_until`. Platform-owned, no access for `app_rw`. Expand-only |
| 0173 | `changelog` | `changelog_entries` (platform content; `app_rw` SELECT only) and `changelog_reads` (one row per user), plus draft entries. ADR-076. Expand-only |
| 0174 | `business_compliance` | `compliance_documents` (tenant table) and `store_settings.sells_food`: GSTIN and FSSAI for stores in India (ADR-077). Expand-only |
| 0175 | `supplier_apps` | Supliful and Roastify apps (ADR-078): `supplier_products`, `supplier_orders`, `supplier_shipments` (tenant, forced RLS), two private marketplace apps. Expand-only |
| 0176 | `lookbook` | Lookbook app (ADR-079): `lookbooks` (tenant, forced RLS), `lookbook` media owner type, one private marketplace app. Expand-only |
| 0177 | `changelog_draft_fixes` | Data fix for draft changelog rows only (`status = 'draft'`): corrects 3 `try_path` links, spelling `"Customize"`, area of `promo-codes-apply-at-payment`, and adds 2–4 sentence bodies from `CHANGELOG.md` (7-F2). |
| 0178 | `marketplace` | Marketplace phase 1 (ADR-080, ADR-081): `marketplace_categories` (platform), `marketplace_sellers`, `marketplace_listings`, `marketplace_listing_products`, `marketplace_listing_prices`, `marketplace_memberships` (owned by `tenant_id`, readable across stores by their own forced RLS policies), private `marketplace` app. Expand-only |
| 0179 | `marketplace_wholesale` | Marketplace phase 2: `marketplace_purchases`, `marketplace_reviews` (shared, own forced RLS policies and a reply-only trigger), `marketplace_imports`, `marketplace_receipts` (tenant), `marketplace_listing_products.details`. Expand-only |
| 0180 | `marketplace_private_label` | Marketplace phase 3: `marketplace_label_jobs` (shared by two stores, forced RLS, a trigger that lets each side change only its own columns) |
| 0181 | `marketplace_dropship` | Marketplace phase 4: `marketplace_held_stock`, `marketplace_courier_entries`, `marketplace_dispatches` (shared, forced RLS, ownership triggers), `marketplace_dropship_variants` (tenant), storage days on listing products |
| 0182 | `marketplace_declined_units` | `marketplace_dispatches.declined`: held units the reseller left out of a request because they were refunded |
| 0183 | `marketplace_declined_guard` | The dispatch guard also keeps the seller from rewriting `declined` |
| 0165 | `platform_refunds_billing_test` | `platform_refunds` (ADR-068), gateway ids on `platform_invoices`, test-plan columns on `plans`, `live_test_lock`, `subscriptions.pending_plan_id` |

How to write one (expand, migrate, contract; `forceRlsSql`): `docs/migrations.md`. **Never edit an applied migration.** The docs check fails if a migration file is missing from this table.
