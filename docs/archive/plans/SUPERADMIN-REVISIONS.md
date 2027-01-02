# Super Admin revisions, round 1

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

- **Status:** live since 2026-12-24 (#485, 649254dc).
- **Started:** 2026-12-24, after the redesign went live (#484).

## Owner's updates

- [x] O1. Sidebar narrower and more compact, without cutting off text.
- [x] O2. Overview: greeting with the person's name instead of the title; no Create store button; 70% stat cards and charts, 30% a Needs attention column as a plain list with thin lines between items.
- [x] O3. Stat cards everywhere in the style of the merchant dashboard's Analytics cards.
- [x] O4. Lists: a Filter button after the search; the filters show only when it is pressed.
- [x] O5. Stores, plan column: badge on top, plan name below, as in the status column.
- [x] O6. More padding in table rows.
- [x] O7. Pagination font and icons match the table, on every table.
- [x] O8. Invoices: View and Download give an internal server error. Find and fix.
- [x] O9. Gateway page in tabs: webhook deliveries (with pages), plans, settings (keys). "Not in use" badge right after the gateway name.
- [x] O10. Marketplace: an app ID for every app; drawer with two tabs, Settings and Active stores (one line per store, domain name).
- [x] O11. Themes: an ID column and a theme ID for every theme.
- [x] O12. Email branding: brand name and logo can be set; colours, font sizes and footer links in accordions; intro text removed; settings left, live preview right.

## Found by Claude on the live site, 2026-12-24

### Wrong or misleading
- [x] C1. Overview and Billing summary show trial end dates raw (`2026-12-24T13:06:20+00`). Use the normal date format.
- [x] C2. Plans page says "Not sold outside India" when a plan has no dollar price, but billing charges rupees / 80 (`billing-plans.ts`). Show the converted price.
- [x] C3. Integrations shows File storage as "Not set up" while it holds 1,269 files. Find what serves the files and show the real state.
- [x] C4. PayPal is on and set as the backup with its keys missing. Say on the page that it cannot take payments. (Adding keys or switching it off is the owner's.)
- [x] C5. Past due: Billing summary says 0, Subscriptions says 3. The summary leaves out stores queued for deletion. Make them agree.

### Polish
- [x] C6. Health & queues and Feature flags are narrower than the other pages.
- [x] C7. Wording: "Ai access", "Settings gst v2", "18 of 5,000 count", "Cycledays", "free_months", "2026-11".
- [x] C8. Stores queued for deletion still show "Payment past due".
- [x] C9. Pencil icons on the store's Limits & features tab are too large.
- [x] C10. The "New stores a day" chart shows fractions of a store.

### Left over from the redesign
- [x] C11. Every page has the same browser-tab title.
- [x] C12. Charts have no text version.

## With this update, not before
- Change record of #484: set the Branch line to merged (7d4aa40a); remove the `progress.md` in-flight line. Notion. Remove the worktree.

## Not part of this
- cosmicdost.com: the customer is probably fixing its DNS. The owner will ask if help is needed.

# Round 2

- **Status:** live since 2026-12-24 (#486, ac14fc48). Round 1 is live (#485, 649254dc).

## Owner's updates

- [x] E1. Integrations, Payment gateways: a Settings button at the end of the drawer that opens the page of that gateway.

## Found by Claude on the live site, 2026-12-24
- [x] D1. Cashfree deliveries were hard to tell apart. Correction: only 4 of 29 are named "WEBHOOK" (test messages), not all. Readable names now, and a status change says which status.
- [x] D2. An empty tab or filter (for example Subscriptions, Past due) says "No subscriptions yet". Say that nothing is in this tab. Applies to every list.
