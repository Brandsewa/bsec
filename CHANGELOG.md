# Changelog

What changed in the Bs Commerce platform, newest first, in plain language. This is the short version for people and AI chats who need the picture in one read.

- **Detail and verification** for every change: one file per change set in [`docs/changes/`](docs/changes/README.md).
- **Merchant-facing release notes** (the owner publishes these): the Notion *Release Notes* database under BCOM Platform OS.
- **Status and known gaps:** [`progress.md`](progress.md). **How it is built:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

There are no version numbers or git tags yet, so entries are grouped by month. Keep it current: when a change record has a merchant-visible `## Release note`, add one line here under the right month (Added, Changed, Fixed). Internal-only work (CI, refactors, dependency bumps, audits, infra) is not listed; find it in `docs/changes/`.

## 2026-12

- **Changed:** customer account is cleaner on phones and desktop; returns have tabs, B2B tables are easier to scan, and Sign out is in the header account menu.
- **Stock:** B2B buyers can order products marked "any quantity" even with no stock left, and reserved stock with no order behind it can be cleared in Inventory.
- **Changed:** tidier dashboard: new page and menu colours, more compact Settings pages (SEO health in tabs) and a smaller notification panel.
- Customer accounts: a new, tidier design with an overview of orders and anything waiting for the shopper.
- Merchant dashboard: smaller buttons and fields, and tabs that are easier to see.
- **Added:** store owners can close their store from Settings, Close store, and reactivate it while the data is kept (at least 90 days).

- **Added:** "What's new" in the store dashboard and a searchable changelog site.
- **Added:** stores in India can give their GSTIN and FSSAI details; a verified FSSAI number shows on invoices and in the footer.
### Added
- **Abandoned checkout emails that work:** up to three reminders you choose, your own message to one shopper, a link that brings their cart back on any device, and what the emails recovered.
- **What is reserved:** click a reserved number in Inventory to see the orders holding that stock. Fixed: stock could stay reserved after a cancelled online payment.
- **Connections:** set up Google Analytics, the Meta Pixel, Search Console and Merchant Center in one place, with step by step help.
- **Bookings app**: sell online classes with limited places, one-off or weekly, with monthly passes, reminders and calendar invites. Switch it on under Apps.
- **One address and phone field everywhere**: pick the country and get its states or provinces; phone numbers have a country code. Fixes stores outside India being offered only Indian states.
- **Supliful and Roastify:** connect your supplier account under Apps, import products at your own price, and paid orders are sent to the supplier to pack and ship, with tracking added to the order.
- **Lookbook app:** two widgets, a full-width lookbook of styled outfits and a clothing rail that swings as shoppers slide it. They pick sizes and add a piece, or a whole look, to the cart.
- Merchant dashboard: white menu and cards on a soft grey page in light mode, and Home and Analytics loading screens that match the page.
- Merchant dashboard: cleaner table headers, clearer dark mode, your sidebar colour now covers the top bar, and a clearer B2B order page.
- **A refreshed dashboard** in light and dark: today's sales, work waiting and latest orders on Home, setup steps under "To do", and new sign-in pages.
- **Several boxes in one Delhivery shipment:** give each box its own weight and size when creating an order or booking; each gets its own label.
- **Delhivery labels, pickups:** a compact label laid out like Delhivery's; one pickup request covers every parcel waiting; a clear message when the Delhivery wallet is too low.
- **Payment notices and refunds:** you are told when a plan payment is received; refunds show under your invoices with a credit note.
- **Full tracking history:** shoppers can open every tracking update of a parcel, not only the latest one.
- **Themes like a theme library:** installed themes you can customise, publish or delete, and a preview that opens in a new tab.
- **Themes:** an Active mark, duplicate and rename, updates that keep your old theme, and preview links that stay in the preview.
- Fixed: the starter About, Privacy and Terms pages of a new store open instead of showing "not found".
- **B2B minimum order value** per price list.
- **B2B pill and filter** in the order list, and a purchase order PDF.
- **Theme updates keep your changes:** preview before publishing, and saved copies to switch back to.
- **All downloadable documents** now share the new invoice design.
- **Sign in with an emailed code:** shoppers and store staff can get a 6-digit code by email instead of typing a password. Accounts with an authenticator app still use it. Details: [`docs/changes/2026-12-23-claude-email-sign-in-code.md`](docs/changes/2026-12-23-claude-email-sign-in-code.md).

- **Percentage promo codes now apply at payment** (Razorpay monthly billing and PayPal).
- **Promo codes in Plan and billing:** apply a code after signup too. A free-months code now replaces the free trial, and your dashboard shows the promotion and when it ends.
- **Tell your stores apart in AI apps:** each store reports its own name and domain, and Settings > AI access suggests a name to use when adding it to Claude, ChatGPT or Google Antigravity. Details: [`docs/changes/2026-12-21-claude-mcp-store-identity.md`](docs/changes/2026-12-21-claude-mcp-store-identity.md).
- **AI apps can upload images** (Claude, ChatGPT, Google Antigravity and others): a new Media library row in Settings > AI access lets them add images to your library and use them on blog posts, products and pages. Details: [`docs/changes/2026-12-21-claude-ai-media-upload.md`](docs/changes/2026-12-21-claude-ai-media-upload.md).
- **ChatGPT and Codex can connect** to a store from Settings > AI access, like Claude. Details: [`docs/changes/2026-12-21-claude-ai-chatgpt.md`](docs/changes/2026-12-21-claude-ai-chatgpt.md).
- **Forms library:** create contact forms, newsletter signups and lead forms (with a free download) once under Forms, then pick them on any page, inline or as a pop-up. The existing Contact form block keeps working.
- **Forms list:** every form has an ID, you can tick several forms to archive them, and delete archived forms for good. Forms can email several extra addresses, the submit button can be full width or aligned left, middle or right, and the Form widget in the page builder now has no extra spacing of its own.
- **Form builder:** build each form from your own list of fields (name, phone, company, dropdown, checkbox, consent and more), choose what happens after sending (thank-you message, free download or redirect), and style the form with a live preview.
- Orders: mark an unpaid order as paid (online or bank transfer, optional transaction ID); every order has a sales channel (Online or POS / Offline) that analytics can filter by; Analytics shows gross and net profit; a new order fills the picked customer's phone and saved address.
- B2B: trade buyers confirm receipt of an order, see the public price beside theirs with minimum, case size and quantity prices, and sort and filter by their own prices. B2B ordering is now part of the Growth plan and above.
- Slider arrows show on desktop again, auto scroll no longer sticks on the last page, and the image carousel can scroll continuously at a chosen speed.
- Page builder: Image carousel widget; headings with line breaks, bold, italic and links; heading levels and per-screen text sizes in Multi card.
- Search palette and keyboard shortcuts in the store admin and Super Admin.
- Refund log, refund detail page with gateway status, one flow for returns and cancellations, approval for large refunds, and refund search.
- Six editable store roles for staff.
- Wishlist, saved-product insights, alerts and share links.
- Digital products: files, links, messages and licence keys, delivered from the buyer's account.

### Changed
- Account and plan emails (sign-in codes, password changes, invitations) carry the platform logo, colours and name.
- Page builder: a spinner while saving and publishing, preview reuses its open tab, picture settings show the picture instead of its link.
- Fixed in the page builder: new pictures appear without a reload, and trust strip icons line up with their titles.
- GST invoice PDF redesigned around the required particulars; one downloadable invoice per order; order status can be stepped back.
- Tax: stores outside India are never charged GST; stores that are not GST-registered or on composition charge no GST; rates by region and class on one Taxes screen; editable tax classes; the cash-on-delivery fee is taxed the same at checkout and on the invoice.
- Modern Web Guidance pass: dialogs, forms, menus and the mobile drawer follow current web standards for keyboard, screen reader and Indic-keyboard use.
- State prices show on product cards in grids, carousels and search.

### Fixed
- Market product visibility, platform-address redirect, branding errors, negative margins, header logo, footer and product description fixes.

## 2026-11

### Added
- Apps area with State Pricing (state-wise prices, bulk grid); pincode directory from the Super Admin Marketplace.
- Discounts engine: free-item offers, automatic discounts, discount links, and offers shown in the cart, mini cart, checkout and product page.
- Bulk editor for products, categories and collections.
- Embedded checkout: Stripe Payment Element and Razorpay forms inside the store checkout.
- Page version history with safe restore; homepage versions with one live.
- AI access over MCP: connect Claude or Google Antigravity to a store (Settings > AI access); products, categories, collections, blog, pages, menus and redirects.
- Account and Profile pages for store staff, platform staff and shoppers.
- Page builder: copy and paste sections, Tabs widget, variant cards, movable product-page reviews.
- Cloudflare Turnstile bot check at checkout.
- Redirects, canonical domain and link-health report.
- Rich product descriptions.
- Admin dashboard colours in Branding (light and dark).
- Super Admin: platform branding, marketing website section and builder, backups page.

### Changed
- Storefront SEO: structured data, share image and favicon, hreflang, image sitemap, headings, blog titles (two audits).
- Markets: silent country detection, footer country selector, shipping zones on a market.
- Storefront speed: responsive hero images and video, footer layout shift, link prefetch on intent.

### Fixed
- Checkout re-checks every cart line against the catalog; signed-in customers can order when guest checkout is off.
- Theme editor no longer saves the old page's blocks after a page switch.
- Product editor: stale storefront price, option pickers, image upload before save, variant delete with finished orders.

## 2026-10

### Added
- Orders: abandoned checkouts, returns and exchanges, quotes, pre-orders, create-order parity, archive and delete, order page redesign, partial shipments and shopper tracking.
- Catalog: categories, collections, brands, locations, reviews; product bulk export and import.
- Customers: rebuilt list and profile, CSV import, consent history, segments.
- Settings rebuilt into groups (store, branding, domains, checkout, payments, shipping, taxes, notifications, privacy).
- Finance: double-entry accounting, reports, expenses.
- Media library; blog; navigation builder.
- Online payments at checkout: Razorpay, Stripe, Cashfree; orders appear only once paid.
- Multi-market stores (currency, shipping, SEO per market; PayPal for international).
- Notification manager; Google sign-in for owners and customers.
- Visual page builder: responsive per-device controls, global colours, Button widget; new widgets (Multi card, Collection products, Blog slider, Trust strip) and an icon library.
- Super Admin: platform billing (Razorpay, Cashfree, PayPal), restore a deleted store, reset platform data.

### Changed
- One design system across the store admin and Super Admin; pages no longer scroll sideways on phones.
- Custom domains: clearer DNS steps, ownership proven first, "connected" means reachable.
- Plan and billing screens: choose-a-plan prompts, automatic-payment status, activation.
- Phone storefront polish: header, cart, checkout, sign-in, search, variants, footer.

### Fixed
- Cancelling an order before it ships gives its stock back.
