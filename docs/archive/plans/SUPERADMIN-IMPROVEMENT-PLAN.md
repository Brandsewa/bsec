# Super Admin: audit and improvement plan

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

- **Date:** 2026-12-23
- **Author:** claude
- **Status:** live since 2026-12-23 (#484). All six phases built on `feat/superadmin-redesign` (record: `docs/changes/2026-12-23-claude-superadmin-redesign.md`). Left out: full churn history, and requiring two-factor (owner). The text below describes the state before the work.
- **Scope:** `apps/superadmin`, plus the platform API and domain functions behind it.

## 1. Short version

The Super Admin does a lot, but it grew page by page. Three things hold it back:

1. **Some numbers and labels are wrong.** Monthly revenue is overstated, store plans show wrong names, dollar invoices show as rupees, and domains look healthy when they are not.
2. **It does not use the merchant dashboard's list design.** The shared table (search, filters, columns, row menu, pages, phone cards) already exists. Only the Access page uses it; 20 files build their own tables.
3. **Things live in the wrong place.** Billing is spread over eight places in three menu groups. Store actions, app settings and tools have no fixed home.

The plan has six phases. Phase 1 fixes wrong information and safety. Phases 2 to 5 do the redesign. Phase 6 polishes.

## 2. How the audit was done

- Opened the live Super Admin at desktop width in dark mode, page by page. Navigation and tab clicks only; nothing was changed.
- Checked Tenants, a store page, Platform billing and Access at 375 px, and Tenants and Feature flags in light mode.
- Read the code behind the main pages.

**Not checked:** the page, blog and theme editors; website Navigation, Search engines and Privacy settings; SMS and WhatsApp channels; the individual gateway pages; a store's Domains, Members, Health and Notes tabs; most dialogs and drawers; a full keyboard or screen-reader pass. No tests were run.

**Labels used below:** *Seen* = seen on the live site. *Code* = read in the code, not triggered live.

## 3. Problems to fix first

### 3.1 Safety

| # | Problem | Evidence | Fix |
|---|---|---|---|
| S1 | **An outside script runs inside Super Admin and can change without us knowing.** The Ruttl feedback widget loads from a moving `@main` address with no integrity check. Any code in it can act as the signed-in owner. The storefront copy was already fixed; this one and the merchant admin copy were not. | Seen and Code: `apps/superadmin/src/lib/ruttl.ts`, `apps/admin/src/lib/ruttl.ts` | Remove it from Super Admin, or pin it to a commit with an integrity hash as the storefront does. Fix the merchant copy the same way |
| S2 | **Feature flags: "Turn Off" on catalog, checkout and fulfillment acts at once, with no confirmation.** One wrong click can affect every store. | Code: `Features.tsx`, `handleToggle` | Confirm with the effect written out. For these three, ask for the typed key |
| S3 | **Two-factor sign-in is optional for platform staff**, and the only owner account has not set it up. | Seen | Owner sets up an authenticator, then turns on "required" |
| S4 | **Reset billing arrives with every store ticked** except free-for-life ones. A typed phrase still guards it. | Seen | Start with nothing ticked; "Select all" is a choice |
| S5 | **"Reset platform data" (deletes every store) sits at the bottom of System & Queues.** A server switch and a phrase guard it. | Seen and Code | Hide it unless the server switch is on; move it to a Danger zone page |

### 3.2 Wrong information

| # | Problem | Evidence | Fix |
|---|---|---|---|
| B1 | **Monthly revenue is overstated.** It showed ₹10,009: ₹9,999 from a store that is free for life and ₹10 from a billing test plan. Trial-to-paid conversion counts the same way. | Seen and Code: `getPlatformOverviewMetrics` | Count only paying stores: leave out free-for-life and test plans, apply discounts, convert yearly to monthly, separate INR and USD |
| B2 | **Total sales adds different currencies together and shows ₹.** Same on the store page. | Code | Use the stored base-currency total, or show one figure per currency |
| B3 | **"Orders today" starts at 05:30 IST**, because the server day is UTC. | Code | Use the IST day |
| B4 | **The Plan column on Tenants is wrong.** It says "Subscribed" or "Starter (comped)". Stores on a Growth trial show as "Starter (comped)". | Seen and Code | Read the real subscription: plan name plus Trial, Paid, Free for life, Past due |
| B5 | **Dollar invoices show in rupees on the store page** (₹31.24 there, $31.24 in the invoice list). | Seen | Return the currency from the API and show it |
| B6 | **Domains always look healthy.** Every status is green, and "DNS verified" is printed for a domain still pending. | Seen and Code | Colour by real status; say "Waiting for DNS" with the reason |
| B7 | **Merchants can ask for a plan change and nobody hears about it.** The merchant is told "Platform staff have been notified". No job handles that notice, and Super Admin has no screen for requests, although the API to list and decide them exists. | Code: `plan.change_requested` has no consumer; `plans.listRequests` and `decideRequest` have no screen | Requests tab under Billing, a count on Overview, and a real notification |
| B8 | **Tenant search promises domains but does not search them.** | Seen | Search domains too |
| B9 | **Lists stop silently.** Tenants, domains, signups and invoices stop at 100; refunds and transactions at 200; support sessions at 500. No total is shown. The Marketplace store picker has the same limit. | Code | Server-side pages with a total (section 5) |
| B10 | **An unknown store page loads forever.** Plans, Quotas and System use the same pattern. None of the 15 main pages checked shows a load error. | Seen (store page) and Code | "Not found" and "Could not load, try again" states everywhere |
| B11 | **Integrations describes payments wrongly.** It says Stripe is "Ready to Enable" and PayPal "Coming later"; both are enabled. The text is fixed in the code. | Seen and Code | Show the real state |
| B12 | **Quotas and Plans disagree.** Tiers carry their own prices (₹999, ₹1,999) while plans cost ₹1,999, ₹4,999 and ₹9,999. | Seen | Remove prices from tiers; show which plan gives which tier |
| B13 | **Quotas points to per-store limits that staff cannot see or set.** The store already obeys them (`resolveEffectiveQuota`); only the Super Admin side is missing. | Seen and Code | Build it (section 7.3) or remove the text |
| B14 | **Dropdowns are blank or show code words** such as "all", "growth" and "platform_owner". | Seen | Give every option a proper label |
| B15 | **Staff page contradicts itself:** "Required at Login" while two-factor is optional. | Seen | Show the real state: Set up, Not set up |
| B16 | **Change plan always starts on Starter** and offers hidden test plans. | Code | Start on the current plan; hide test plans |
| B17 | **Promotion preview quotes Starter** for stores with no recorded plan, and says billing is not live when it is. | Code | Use the same plan lookup as the grant itself |
| B18 | **Plans shows 0 stores on Growth** because trials are not counted. | Seen and Code | Show paid and trial counts |
| B19 | Delhivery's description says "Test mode only", which is out of date. | Seen | New migration to correct the text |
| B20 | Store page counts are really limits: Audit stops at 25, Health at 10. Support sessions and Audit log show cut-off IDs instead of store names. | Seen and Code | Real totals; store names with links |

## 4. New menu

Today "Commerce & Stores" has 11 items, and billing is split between that group, Integrations and Quotas.

| Group | Pages |
|---|---|
| **Overview** | Overview |
| **Stores** | Stores · Domains · Signups · Support sessions |
| **Accounts & billing** (new) | Summary · Subscriptions · Invoices · Refunds · Plans & limits · Promotions · Billing settings |
| **Apps & themes** | Marketplace · Themes |
| **BCOM website** (now "Storefront") | Pages · Blog · Navigation · Media · Settings |
| **Integrations** | Store payment gateways · Email, SMS, WhatsApp · Storage · Sign-in providers · Notifications |
| **System** | Health & queues · Backups · Feature flags · Audit log |
| **Settings** | Staff · Access · Sign-in page · Branding · Mobile apps |

Rules for the move:

- Old addresses redirect, so bookmarks and the Razorpay, PayPal and other dashboard links to our pages keep working. Webhook addresses do not change.
- Use one word: **Stores**, not "Tenants" in some places and "Stores" in others.
- Search (Ctrl+K), shortcuts and browser tests change in the same piece of work.

### What goes in Accounts & billing

| Page | Holds |
|---|---|
| **Summary** | Real monthly revenue, paid, trial, past due, trials ending in 7 days, failed payments, open plan requests |
| **Subscriptions** (new) | Every store: plan, state, gateway, next charge, amount. Tabs: All, Trial, Paid, Past due, Free, **Plan requests** |
| **Invoices** | Platform invoices only: view, download, refund. Store sales transactions move to a "Store payments" tab, clearly separate |
| **Refunds** | As today; the design is already good |
| **Plans & limits** | Plans, feature comparison, limits per tier on one page |
| **Promotions** | As today; the design is already good |
| **Billing settings** | Tabs: General (on/off, live mode, grace days), Gateways, Tax & invoice details, Tools (billing test, reset billing) |

## 5. One list design for every page

Copy the merchant Orders page, using the shared kit already in `@bs/ui`:

```
Title and one line of help                         [Export] [+ Main action]
All 48 | Active 31 | Trial 9 | Needs attention 3
[Search............] [Filter] [Filter] [Filter]                  [Columns]
Active filter chips                                              Clear all
Table: tick box, sortable headers, status badge, row menu (...)
1-25 of 48                                            25 per page   < 1 2 >
```

- **Server-side** search, filter, sort and paging, always with a total.
- Filters live in the address, so a view can be shared or bookmarked.
- One row menu (`...`) instead of several buttons per row.
- Phone: each row becomes a card. Today the Tenants table is 880 px wide inside a 342 px space.
- Loading, empty, no-match and error states on every list.
- Compact 32 px controls and **one** filled button per page; all others outlined.

| Page | Filters | Row actions |
|---|---|---|
| Stores | Status, plan, billing state, trial ending, country, created date | Open, storefront, support session, change plan, suspend |
| Domains | Type, status, SSL, primary, store | Recheck, copy, open store, visit |
| Subscriptions | State, plan, gateway, currency, renewal date | Open store, invoices, change plan |
| Invoices | Status, currency, gateway, date, store | View, download, refund |
| Signups | Step, date, finished or not | Open created store |
| Support sessions | Active or ended, staff, store, date | End, open store |
| Themes | Status, industry | Edit, details, download, archive |
| Staff | Role, two-factor, status | Change role, remove |
| Audit log | Person, action, store, date | View detail |

## 6. The pages you named

### 6.1 Stores list

- Columns: store and address, status, plan with billing state, owner, orders in 30 days, created. Country, tier, products and last activity are optional.
- Tabs: All, Active, Trial, Needs attention, Suspended, Deletion queued.
- "Needs attention" means past due, trial ending in 7 days, or a failed domain.
- Bulk actions: export, extend trial. No bulk suspend or delete.

### 6.2 Store page

**Today:** eight tabs and five equal buttons plus More. Overview repeats the header and Usage repeats Overview. It never shows the plan, renewal date, payment state, owner, country or currency.

**Proposed layout:**

```
Store name   [Active]  [Growth, trial, 12 days left]       [Open store] [Actions v]
address · owner · country · currency · store ID (copy)

[ Plan and billing ]   [ Usage against limits ]   [ Needs attention ]

Overview | Billing | Domains | People | Apps & features | Activity | Notes
```

- **Actions menu, grouped:** *Access* (support session, transfer ownership) · *Billing* (change plan, extend trial, activate, add promotion) · *Data* (export) · *Danger* (suspend, archive, delete), last and in red.
- **Overview:** plan, usage bars, owner and contact, primary domain, recent orders count, latest activity.
- **Billing:** subscription, promotions, invoices with view, download and refund.
- **Domains:** status, reason, recheck, set primary.
- **Apps & features (new):** installed apps, feature switches and limits for this one store.
- **Activity:** audit and health together, with the person and what changed.
- **Notes:** edit and pin.
- Each tab gets its own address, so a link can open it directly.

### 6.3 Domains

- The list design above, with tabs: All, Needs attention, Custom, Subdomains.
- A click opens a drawer: DNS records to copy, SSL state, last check, error in plain words, **Recheck now**, link to the store.
- Rechecking needs a new audited platform action; the existing one belongs to the merchant side.

### 6.4 Marketplace

- A compact list, one row per app: icon and name, category, who can see it, stores using it, on or off, row menu.
- A click opens a drawer (about 40% wide) with tabs:
  - **Overview:** description, install count, on/off for the whole platform
  - **Stores:** who has it, suspend for one store, allow a private app for a store (searchable picker with no 100 limit)
  - **Settings:** only what that app has. The pincode directory upload moves here, under State Pricing
- Filters: category, visibility, on or off. This still works at 30 apps.

### 6.5 Billing

See section 4.

## 7. Other pages

### 7.1 Small updates

| Page | Update |
|---|---|
| Overview | "Needs attention" list first, then figures with a 30-day trend. Remove the generic shortcut cards |
| Create store | Proper option labels; check the address is free while typing; preselect sensible defaults |
| Plans | Hide test plans behind "Show test plans"; use a drawer to edit |
| Signups | Funnel counts per step; readable step names instead of `CREDENTIALS_ENTERED` |
| Support sessions | Store name, time left, reason; "Active now" tab |
| System & Queues | Show queues with work or failures first; hide the empty ones; plain names |
| Backups | Outlined Refresh button. No change to how backups work |
| Notifications | One home, under Integrations; today it appears in two places |
| Integrations | Compact list with real status; fix the cut-off button text |
| Feature flags | Plain names with the code key below; on/off switch; emergency stop set apart. In light mode the emergency label is red on green and very hard to read |
| Staff | Correct two-factor state; last sign-in; role explained |
| Access | Already uses the shared table; keep. Dates need the common format |
| Audit log | Person, store and change in plain words; shared date picker; export |
| Website: Blog, Media | They say "your store"; should say "the BCOM website" |
| Website: Visibility | Shared date picker instead of the browser one |
| Themes | Row menu instead of four or five filled buttons |

### 7.2 Design clean-up everywhere

- One tab style (today there are three), with proper keyboard support.
- One date format: `23 Dec 2026`, time only where it matters.
- One status badge. `StatusBadge` is used in only 3 files.
- One page width and one gap between sections.
- Visible tick boxes in dark mode.
- Loading shapes that match the page.
- No developer words on screen: `provisionTenant()`, `pg-boss`, `PLAN §6.2`, `ADR-025`.
- Larger tap targets: 30 links and buttons on the phone Tenants page are under 24 px tall.

### 7.3 New features worth adding

| Feature | Why | Size |
|---|---|---|
| Subscriptions page and plan requests | Requests are lost today (B7) | M |
| "Needs attention" on Overview | One place to start the day | M |
| Per-store limits and feature switches | The page already promises it; useful for special deals | M |
| Domain recheck from Super Admin | Solves a common support request without opening the store | S |
| Trial ending and failed payment alerts to staff | Act before a store is lost | M |
| Export on every list | Accounts and follow-up | S |
| Revenue trend and churn | Needs stored daily figures first | L |

## 8. Phases

Each phase is its own branch and pull request, or several small ones.

| Phase | What | Size | Done when |
|---|---|---|---|
| **1. Correct and safe** | S1, S2, S4, S5 and B1 to B20 except B9 and B13. B7 gets a simple request list and a working notification | M | Every figure matches a real-database test; no page loads forever; each fix checked in the browser |
| **2. Menu and billing home** | Section 4: menu, Accounts & billing, redirects, one word for stores | M | Every old address lands on the right page; search, shortcuts and browser tests updated |
| **3. Lists** | Shared list standard; Stores and Domains first, then Subscriptions, Invoices, Signups, Support, Themes, Staff, Audit (B9) | L | All use the shared table; totals correct with more than 100 rows; works at 375 px |
| **4. Store page** | Section 6.2, plus per-store limits and features (B13) | L | Plan, owner and renewal visible without a click; every old action still reachable; each change audited |
| **5. Marketplace and Integrations** | Section 6.4 and compact Integrations | M | App settings open in a drawer; status is real |
| **6. Overview and polish** | Needs attention, trends, section 7.1 and 7.2 leftovers | M | No hand-made tables, tabs or badges left; keyboard pass done |

**Order:** 1 first, because later pages would otherwise show the same wrong numbers in a nicer design. 2 before 3, so pages are not redesigned and then moved.

**Rules that apply to every phase** (`AGENTS.md`):

- Contract first, logic in `packages/domain`, permission checks there, and an audit row for every change.
- Real-database tests for money, permissions and billing.
- Modern Web Guidance lookup and `legacy-scan` for screen work; checked at 375 px and desktop, light and dark.
- Built and tested on local data only, never the live platform.
- The reference screen in `docs/admin-ui-standards.md` changes to the new Stores list.

## 9. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| 1 | Feedback widget (Ruttl) in Super Admin: remove or pin? | Remove. Keep it, pinned, on the review store only |
| 2 | Menu name "Accounts & billing"? | Yes |
| 3 | "Stores" everywhere instead of "Tenants"? | Yes |
| 4 | Merge Quotas & Tiers into Plans & limits? | Yes; one page stops the two disagreeing |
| 5 | Require two-factor for all platform staff? | Yes, after your own authenticator is set up |
| 6 | Per-store limits and feature switches? | Yes, in phase 4 |

**Please also check, in Billing settings:** live mode is on, but live payments are locked to test stores, so other stores cannot pay yet. PayPal is active with a "keys missing" warning. The SAC code on invoice details looked empty; confirm it with your accountant.
