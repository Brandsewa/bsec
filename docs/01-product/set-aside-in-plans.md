# Set aside in earlier plans

- **Owner:** the owner decides what is still wanted.
- **Status:** draft. **Made:** 2027-01-02, by copying the headings about later or excluded work out of the archived plans.

**Not checked against the code.** Some of these have been built since. Look in the [feature register](feature-register.md) before raising a task.

## [ADMIN-SUPERADMIN-POLISH-PLAN](../archive/plans/ADMIN-SUPERADMIN-POLISH-PLAN.md)

**Phase 2: Medium features**

- **PR-02 / SA-02 friendly IDs.** Per-store counter table (atomic increment) + `products.number`, platform sequence + `tenants.store_number`; expand-only…
- **PR-04 media lightbox.** Click an image to open a dialog with prev/next, keyboard arrows, counter; does not conflict with drag reorder.
- **P-01/P-02/P-04 payments.** Remove placeholder cards; two catalogue cards (Manual, Online gateways); pick a gateway, add it, Configure opens the drawer;…
- **F-01 domains.** Pre-add guide card (which records, where to add them, how long it takes, copy buttons); after adding, show records at once; "Check status"…
- **PO-01 rich text policies.** One editor per tab, saved into a validated JSON document (reuse the blog/editor pipeline), auto-convert existing blocks on…
- **SA-06 flags.** Migration adding `kind` (release / kill_switch), `description`, `retired_at`; "Retire" action with confirm and audit; "Show retired"…
- …and 4 more in the plan

## [B2B-PRICE-LISTS-PLAN](../archive/plans/B2B-PRICE-LISTS-PLAN.md)

**Phase 2: buyer prices and purchase orders**

- A guest or retail customer never receives a B2B price in HTML, JSON or feeds.
- Minimums, steps and slabs are enforced by the server.
- A PO changes no stock and counts in no revenue report.
- A new PO alerts the merchant in the dashboard and by email.

## [BLOG-PLAN](../archive/plans/BLOG-PLAN.md)

**14. Open questions for the owner (recommended default first)**

- **Editor:** Tiptap WYSIWYG (recommended) or a simpler editor? It adds a direct dependency (already in the lockfile through Puck).
- **Post URL:** flat `/blog/<slug>` (recommended; category changes never break links) or `/blog/<category>/<slug>` (WordPress-style, riskier)?
- **Category depth:** 2 levels (category + subcategory) as asked, or allow 3?
- **Permission:** reuse `content.write` (recommended, no role data-fix) or add `blog.write` (finer control, needs a per-tenant role migration)?
- **Author:** display name taken from the signed-in staff member and editable per post (recommended), or one fixed store author?
- **Scheduling and RSS** in v1: yes (recommended) or later?
- …and 3 more in the plan

## [CUSTOM-DOMAIN-ROUTING-PLAN](../archive/plans/CUSTOM-DOMAIN-ROUTING-PLAN.md)

**8. Open questions for the owner**

- Accept "shared Cloudflare IPs, resolved live" as the answer to "exact IP"? A truly fixed IP needs Cloudflare Enterprise/BYOIP.
- Should a `degraded` domain notify the merchant by email (email delivery is not live yet), or admin banner only?
- Pin `www` as the recommended default in the UI copy, with apex as the advanced option?

## [CUSTOMERS-IMPLEMENTATION-PLAN](../archive/plans/CUSTOMERS-IMPLEMENTATION-PLAN.md)

**Phase 2: segments (4 steps)**

- **2A.** Migrations (`customer_segments`, `customer_segment_members`), schema, the Zod rule schema, and the rule compiler `segments/compile.ts` with…
- **2B.** Domain services, contracts, handlers, isolation-suite entries, audit rows, the count refresh job `segments.refresh_counts` (every 6 hours) and the…
- **2C.** Admin UI: Segments list, the create and edit form (manual members, automatic condition builder with live preview), segment detail with members table…
- **2D.** Integration: the Segment filter and Add to segment bulk action on the Customers list, the Segments card on the customer detail, docs and change record.

## [DIGITAL-PRODUCTS-PLAN](../archive/plans/DIGITAL-PRODUCTS-PLAN.md)

**Phase 2: Checkout without shipping**

- `needsShipping` in cart, checkout and `placeOrder`; address-less checkout with billing country/state; COD refused for digital lines; consent stored;…
- **Accept:** digital-only order placed in test mode with no address; mixed cart charges shipping only for physical lines; COD attempt with a digital line…

## [DISCOUNTS-PLAN](../archive/plans/DISCOUNTS-PLAN.md)

**Phase 2: amount off order upgrades + free shipping upgrades**

- Order: tiers `[{ minSubtotal | minQty, valueType, value }]`, highest reached tier wins; optional "count only eligible products towards the minimum".
- Free shipping: flat (any order) or above an amount (exists); add limit to shipping zones / markets and "waive up to ₹X" (so express is not fully free).…

## [MARKETING-AGENT-FIRST-PLAN](../archive/plans/MARKETING-AGENT-FIRST-PLAN.md)

**8. Open items for the owner**

- Brand guideline review for the three AI logos.
- Real product photos for the demo cards (placeholders are gradients).
- Keep the monthly and yearly pricing toggle? (prototype shows monthly only; current page has both)
- Mobile menu style.

## [MEDIA-LIBRARY-PLAN](../archive/plans/MEDIA-LIBRARY-PLAN.md)

**12. Later phases (not for Phase 1)**

- **Phase 2: Shared picker and wiring.** `MediaField`, `MediaGalleryField`, `openMediaPicker({ accept, multiple, max })` with Library + Upload tabs; replace…
- **Phase 3: Theme and page builder.** Block editor host uses `openMediaPicker`; `video` and `file` block prop kinds (block version bumps, ADR-009); Video…
- **Phase 4: Performance and polish.** `mediaSrc`/`mediaSrcSet` helper with responsive widths and focal point; blur/dominant-colour placeholders; video poster…
- **Phase 5 (owner decisions needed). Deferred 2026-10-14 by the owner: not started, log for a future build.** Folders, HEIC conversion, video poster frames…

## [MOBILE-APP-PLAN](../archive/plans/MOBILE-APP-PLAN.md)

**Later**

- Per-store app icon and name (today one BCom icon).
- "Today's sales" amount on Home (needs a day-bounded stats query).
- Mark paid and fulfil shortcuts from the list; camera for product photos; wider phone pass over returns, refunds, customers and inventory.
- POS (separate plan).

## [NOTIFICATION-MANAGER-PLAN](../archive/plans/NOTIFICATION-MANAGER-PLAN.md)

**9. Open questions**

- Which roles exist for Super Admin routing (owner/admin/staff roles in `packages/auth/src/permissions.ts`)? Confirm the list when building the recipients picker.
- Cap on extra emails per event (proposed 5) and whether extra recipients receive the same content as the owner (proposed yes).
- Branding colour presets: how many themes, and whether the accent may be any hex (proposed: any hex with a contrast check).
- Resolved 2026-10-27: store-facing billing mail uses the platform brand; customer mail uses the store brand (section 6c).
- Resolved 2026-10-27: platform font size is a base size plus a heading scale (owner confirmed).

## [ORDER-TRACKING-PLAN](../archive/plans/ORDER-TRACKING-PLAN.md)

**6. Open questions for the owner**

- Lookup default: order number plus email **or** phone, or email only? (Phone is friendlier for Indian shoppers; slightly easier to guess, so the rate limit…
- Should the `/track` page be added automatically to every store's menu, or left for merchants to add?
- Show carrier events from `tracking_events` to customers by default, or only the milestones (shipped, out for delivery, delivered)?
- Are the estimated-delivery window and the custom message wanted in the first release?
- Order of work: A first (value inside the account and email links at once), then B, C, D. Agree?

## [ORDERS-ABANDONED-CHECKOUTS-PLAN](../archive/plans/ORDERS-ABANDONED-CHECKOUTS-PLAN.md)

**5. Phase 2: recovery ladder (after D1 to D6, and after email delivery is live)**

- Migration (expand only): per-cart rung rows (`cart_recovery_emails`: cart, step, due_at, claimed_at, sent_at, status `pending|queued|sent|failed|skipped`,…
- Store settings for enabled, auto-send, and the schedule; the schedule is copied onto rungs when abandoned.
- Claim-then-send in the `cart.abandoned` consumer; never mail carts older than 7 days; reset the ladder on a second abandonment but keep unsubscribe.
- Unsubscribe link in every email, reusing the existing unsubscribe token flow.
- Recovery link endpoint on the storefront that restores the cart from its token, with a signed token (reuse `action_tokens`).
- Row actions: Send recovery email (with the five outcomes in 1.1), Payment timeline once payment attempts exist.
- …and 2 more in the plan

## [ORDERS-QUOTES-PLAN](../archive/plans/ORDERS-QUOTES-PLAN.md)

**3.3 Phase B: send a quote by converting it to an order (medium, depends on Create order Phase 2)**

- Button **Create quote order** in the sheet opens the admin **Create order** screen **prefilled** (customer from the request, the item and quantity, **unit…
- Saving creates a normal **pending order** linked to the request (`quote_requests.order_id`, status `quoted`, `valid_until` set from a field in the dialog,…
- The shopper gets an email with the **order link** and the **confirm link** (reuse `/o/[token]` and `/cod/[token]`): accepting is confirming the order. Until…
- If the quote's `valid_until` passes before confirmation, a daily job **cancels the pending order** (releasing reserved stock via the existing path) and…
- Stock follows the normal order rules at the time the order is created (no special quote stock logic).

## [PAGE-VERSION-HISTORY-PLAN](../archive/plans/PAGE-VERSION-HISTORY-PLAN.md)

**3.3 Out of scope**

- Auto-restore, scheduled publish, branching, per-block history.
- Cross-store or cross-theme restore.
- Changing how drafts are saved (that was #282).

**7. Open questions for the owner**

- Keep every version forever, or prune (for example keep the latest 200 per page)?
- Is "who saved it" (the `created_by` column) required for the first release?
- Is a block-level diff wanted in the first release, or preview only?
- Should staff without `theme.publish` be able to preview history but not restore? (Proposed: yes.)
- Priority against the go-live hardening items.

## [SETTINGS-REBUILD-PLAN](../archive/plans/SETTINGS-REBUILD-PLAN.md)

**Phase 2 — Identity, people, plan and storefront foundations**

- Deliver Store details, Users, Plan & billing read-only, Branding, Storefront availability, Domains status and Support access.
- Reconcile branding/theme draft-publish lifecycle; preserve current theme editor capability.
- Add activity/audit viewing where authorized.

## [SETTINGS-REBUILD-REMAINING-PHASES](../archive/plans/SETTINGS-REBUILD-REMAINING-PHASES.md)

**3. Phase 2 — permissions, users and settings activity**

- Write and accept an ADR for the permission migration:
- Add permissions through expand/migrate/contract. Existing roles retain only documented, least-privilege equivalents until the owner approves delegation.
- Rename/rework Team into `/settings/users` (legacy route redirects only after compatibility tests):
- Add `/settings/activity`:
- Every newly restricted mutation checks the new permission in its domain service; UI filtering is never the control.
- A support session never receives users, payment, export, refund or configuration capability.
- …and 7 more in the plan

## [SIGNUP-FLOW-PLAN](../archive/plans/SIGNUP-FLOW-PLAN.md)

**8. Open questions for the owner**

- **Q1 (engineering, I resolve in S1):** session cookie scope between the marketing host and the admin host.
- **Q2 (answered 2026-12-12):** the intro price is a flat base for every plan, whichever plan the merchant picks later: 99 rupees a month for 2 months in…
- **Q3:** after the 2 intro months, the next price is the chosen plan's normal monthly price, shown on the screen as "then <plan price> a month".
- **Q4 (new, international):** today international billing is PayPal one-time orders with **no auto-renewal**, and Razorpay USD is cards only and needs…

## [STATE-PRICING-PLAN](../archive/plans/STATE-PRICING-PLAN.md)

**6. Open questions for the owner**

- Does the customer need **states as zones** (grouped) or per-state prices on every product? (Plan supports both; changes the editor emphasis.)
- Are their products **MRP-bound**? Decides whether the MRP guard is mandatory.
- Is the customer's domain proxied through **Cloudflare**, and whose account/zone? The managed transform must be on for that zone; for our own `bcom.si`…
- Should unserved states be blockable (hide buying) in v1?
- Apps pricing: free for now, but should the manifest reserve a per-app price/plan gate for later?
- Checkout price basis when the shipping address state differs from the detected state: locked to detected (default proposed) or follows the address? And…
- …and 2 more in the plan

## [SUPPLIER-APPS-PLAN](../archive/plans/SUPPLIER-APPS-PLAN.md)

**3. Not possible, or not built in this version**

- Supliful gives **no supplier cost and no shipping cost** through the API, so the merchant types the cost (the variant's "Cost price") if they want profit…
- Neither API lets us design or publish a product. The merchant designs it at the supplier first; Roastify's artwork endpoint is not used.
- Roastify costs are in USD. They are written to the variant's cost price only when the store's currency is USD; otherwise the app page shows them and the…
- No shipping rates at checkout from the supplier. The store's own shipping settings apply.
- Stock quantity is not mirrored unit by unit: a product is either sellable or sold out. A supplier quantity lower than what a shopper orders is caught by the…
- New variants added at the supplier after import are not added automatically.
- …and 3 more in the plan

**6. To check later with a merchant's test key**

- `GET /v1/me` (Supliful) and the product list shape on a real account, including image URLs that download.
- A test order through `NEW`, `ACCEPTED`, ship and complete with Supliful's test transitions.
- The real error bodies for out of stock, bad address and duplicate `externalOrderId`.
- Which state codes Supliful and Roastify accept outside the US and Canada.
- Roastify: whether `imageUrl` of a user product is accepted as `artworkUrl`, the test-order limits, `/shipping` behaviour with the order simulator, and `GET…
- Rate limits under a large catalog.

## [THEME-TEMPLATES-PLAN](../archive/plans/THEME-TEMPLATES-PLAN.md)

**10. Open questions for the owner**

- **Failure page**: online payment is deferred. OK to build the page and test it with a simulated failed test-mode payment now?
- **Alternate templates**: required in v1 for product and collection (assignment per item), or ship defaults first and add alternates later?
- **Checkout customisation**: confirm checkout and result pages stay token-only (no blocks) for security.
- **Themes**: finish Essential Commerce only, or also build a second and third theme in this effort?
- **Demo store location**: local seed only, or also a permanent staging tenant? (Production is off limits without your yes.)
- **Extras** I added that you may want to drop: announcement bar, mini cart drawer, predictive search, free-shipping progress bar.
