# Architecture Decision Records

New decisions get an ADR **before** code (PLAN §15). Copy `template.md`, take the next number, open it as `Proposed`, merge as `Accepted`. Superseding an ADR: new ADR + set the old one's status to `Superseded by ADR-NNN`.

| ADR | Title | Status |
|---|---|---|
| [001](001-modular-monolith.md) | Modular monolith | Accepted |
| [002](002-tenant-isolation-rls.md) | Tenant isolation via Postgres RLS | Accepted |
| [003](003-postgres-source-of-truth.md) | PostgreSQL as the source of truth | Accepted |
| [004](004-nextjs-cache-components.md) | Next.js Cache Components for the storefront | Accepted |
| [005](005-orpc-over-trpc.md) | oRPC instead of tRPC | Accepted |
| [006](006-pg-boss-jobs.md) | pg-boss instead of a workflow engine | Accepted |
| [007](007-cloudflare-for-saas.md) | Cloudflare for SaaS for custom domains | Accepted |
| [008](008-payment-provider-adapter.md) | Payment provider adapter | Accepted |
| [009](009-versioned-block-registry.md) | Versioned block registry | Accepted |
| [010](010-no-merchant-code.md) | No merchant code execution | Accepted |
| [011](011-feature-flagged-rollout-and-fallbacks.md) | Feature-flagged rollout and per-tenant dynamic fallbacks | Accepted |
| [012](012-customer-session-architecture.md) | Customer session architecture and documented authentication gap | Accepted (documented gap and planned design) |
| [013](013-quota-and-rate-limit-architecture.md) | Platform-scoped quota and rate limit architecture | Accepted |
| [014](014-admin-auth-and-api-access.md) | Admin sign-in and how the admin SPA reaches the API | Accepted |
| [014](014-platform-billing-separation.md) | Platform billing separation from merchant customer billing | Accepted (number clash with the row above; kept so existing links work) |
| [015](015-quota-resolution-hierarchy.md) | Quota resolution hierarchy and immutable checkout invariant | Accepted |
| [016](016-tenant-provisioning-atomicity.md) | Tenant provisioning atomicity, idempotency and unified service architecture | Accepted |
| [017](017-custom-domain-provider-adapter.md) | Custom domain provider adapter and verification state machine | Accepted |
| [018](018-visual-theme-editor.md) | Visual theme editor on the block registry | Accepted |
| [019](019-customer-auth-and-platform-mailer.md) | Customer authentication and platform transactional mailer | Accepted |
| [020](020-settings-capability-families.md) | Settings capability families and granular authorization | Accepted |
| [021](021-settings-contract-schedule.md) | Settings rebuild deprecation and contract schedule | Accepted |
| [022](022-store-finance-ledger.md) | Store finance double-entry ledger, expenses, and fiscal periods | Proposed |
| [023](023-storage-connections-and-integrations-hub.md) | Storage connections in Super Admin and resilient media uploads | Accepted |
| [024](024-order-archive-and-delete.md) | Order archive vs permanent delete and Returns as a full page | Accepted |
| [025](025-quota-tiers-normalisation.md) | Quota tiers normalisation, display pricing, and safe resolution | Accepted |
| [026](026-page-hierarchy-and-canonical-urls.md) | Page hierarchy and canonical hierarchical URLs | Accepted |
| [027](027-navigation-and-filter-menus.md) | Navigation builder and faceted filter menus | Accepted |
| [028](028-media-library.md) | Media library: flat storage, usages junction table, per-kind quotas, trash lifecycle, and SVG ban | Accepted |
| [029](029-media-picker-and-usages.md) | Shared media picker, usage tracking, and cache fan-out | Accepted |
| [030](030-media-in-blocks.md) | Media in block documents and themes | Accepted |
| [031](031-media-delivery.md) | Media delivery, performance derivatives, and proof | Accepted |

| [032](032-theme-page-set.md) | Theme page set: template pages and default pages | Accepted |
| [033](033-blog-system.md) | Blog system: categories, posts, theme templates, widget | Accepted |
| [034](034-custom-fields.md) | Custom fields on products and collections | Accepted |
| [035](035-promotions-and-free-periods.md) | Promotions and free periods for store subscriptions | Accepted |
| [036](036-platform-billing-credentials.md) | Platform billing credentials in Super Admin (supersedes ADR-014 point 1) | Accepted |
| [037](037-cashfree-second-gateway.md) | Cashfree as a second payment gateway (platform billing and store connections) | Accepted |
| [038](038-google-sign-in.md) | Google sign-in: platform client for our team and store owners, store-owned client for customers | Accepted |
| [039](039-notification-manager.md) | Notification manager: event catalog, dispatcher, in-app inbox, branded email | Accepted |
| [040](040-markets.md) | Markets: one base market plus extra markets, merchant as seller of record | Accepted |
| [041](041-lucide-icons.md) | Lucide icons: named imports for UI chrome, allowlisted SVG data and lazy picker for content | Accepted |
| [042](042-platform-site-tenant.md) | bcom.si content lives under one internal tenant, edited from Super Admin | Accepted |
| [043](043-apps-framework.md) | Apps framework: first-party apps installed per store, managed from a Super Admin marketplace | Accepted |
| [044](044-state-pricing.md) | State Pricing: per-variant prices by Indian state, detected automatically, locked on the cart | Accepted |

| [045](045-discount-engine.md) | Discount engine: classes, stacking and a pure evaluator | Accepted |
| [046](046-embedded-checkout-and-billing-gateway-order.md) | Embedded checkout and the gateway order for platform billing | Accepted (Stripe part superseded by 048) |
| [047](047-first-party-analytics.md) | First-party merchant analytics, cookieless collector, orders as the source of truth | Accepted |
| [048](048-stripe-payment-element.md) | Stripe Payment Element inline at the store checkout | Accepted |
| [049](049-account-security-model.md) | Account and sign-in security model (profile, sessions, authenticator, security trail) | Proposed |
| [050](050-ai-access-mcp.md) | AI access for stores over MCP: layered capabilities, OAuth connections, a permission matrix | Accepted |
| [051](051-store-redirects.md) | Store redirects: a tenant table answered from the storefront gate | Accepted |
| [052](052-strict-content-security-policy.md) | Enforced, nonce-based strict Content-Security-Policy on the storefront | Accepted |
| [053](053-dashboard-search-and-shortcuts.md) | Search and keyboard shortcuts in the two dashboards | Accepted |
| [054](054-order-status-revert-and-one-invoice.md) | Staff can step an order status back; one tax invoice per order | Accepted |
| [055](055-refund-lifecycle.md) | Refunds have a lifecycle and a log | Proposed |
| [056](056-tax-rates-by-class-and-suggestions.md) | Tax rates by region and class, registration numbers, suggested rates | Proposed |
| [057](057-gst-registration-status.md) | A store's GST status decides tax, documents and where it delivers | Proposed |
| [058](058-editable-store-roles.md) | Six store roles with permissions the merchant can edit | Accepted |
| [059](059-wishlist.md) | Wishlist, saved-product insights and alerts | Proposed |
| [060](060-digital-products.md) | Digital products: files, links, messages and licence keys, delivered from the buyer's account | Accepted |
| [061](061-order-ids-backdating-costs-delete.md) | Short order IDs, back-dated orders, order costs, deleting any archived order | Accepted |
| [062](062-b2b-ordering.md) | B2B ordering: price lists, sales orders, part payments, claims | Accepted |
| [063](063-mobile-admin-app-and-push.md) | Merchant mobile app: the admin as an installable web app, with web push | Proposed |
| [064](064-android-app-shell.md) | Android shell around the live admin, with Firebase alerts and our own order sound | Proposed |
| [065](065-ai-media-upload.md) | AI apps can upload images to the media library | Accepted |
| [066](066-theme-updates-and-files.md) | Theme updates keep the store's changes; themes can be files | Accepted |
| [067](067-delhivery-courier-app.md) | Delhivery courier app: per-store account, book-then-record, polled tracking (test mode) | Accepted |
| [068](068-platform-refunds-and-live-billing-tests.md) | Platform refunds with credit notes, and hidden live-billing test plans | Accepted |
| [069](069-auth-management.md) | One auth management surface in Super Admin, sign-in code by email, suspension | Accepted |
| [070](070-courier-neutral-shipping.md) | Delhivery is one courier; shipping stays courier-neutral | Accepted |
| [071](071-merchant-admin-theme.md) | The merchant admin has its own theme file | Accepted |
| [074](074-abandoned-cart-recovery.md) | Abandoned cart recovery emails and links | Accepted |
| [072](072-shared-address-and-phone-fields.md) | One source for addresses and phone numbers; numbers carry a country code | Accepted |
| [073](073-bookings-app.md) | Bookings app: classes on products, places taken inside the order transaction | Accepted |
| [075](075-merchant-store-closing.md) | A merchant closes their own store | Accepted |
| [076](076-merchant-changelog.md) | The product changelog for merchants | Accepted |
| [077](077-business-compliance.md) | GSTIN and FSSAI for stores in India | Accepted |
| [078](078-supplier-apps.md) | Supplier apps (Supliful, Roastify) on one shared base | Accepted |
| [079](079-lookbook-app.md) | Lookbook app: looks and a wardrobe rail shown by two blocks | Accepted |
| [080](080-data-shared-between-stores.md) | Data shared between stores: listed and two-party tables | Accepted |
| [081](081-marketplace-on-b2b.md) | The marketplace sells through B2B | Accepted |

**Next number: 082.**
