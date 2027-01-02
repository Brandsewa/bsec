# Owner batch: updates, bug fixes and features (started 2026-12-22)

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

- Branch: `feat/owner-batch-2026-12-22`
- Worktree: `.claude/worktrees/owner-batch`
- Status: **built** 2026-12-22; see `docs/changes/2026-12-22-claude-owner-batch.md`.

## How items are logged

Each item gets a number, a type (bug, update or feature) and the owner's description as given. Nothing is investigated yet.

## Items

### 1. Feature (B2B): minimum order value (MOV) per price list

**Request**

- The merchant can set an MOV on each price list.
- When a business customer on that price list has less than the MOV, the storefront cart shows a notice before they submit a purchase order, for example "MOV not reached, please add more products to reach the MOV".
- It must work on every route that creates a B2B order:
  1. Storefront: submitting a purchase order.
  2. The B2B customer's own dashboard, if ordering there is still enabled.
  3. The merchant creating a manual order for a price list that has an MOV.
  4. Any other route where price lists come into play.

**To check when work starts**

- Whether ordering from the B2B customer dashboard is still enabled.

**To confirm with the owner**

- Merchant manual orders below the MOV: blocked, or allowed with a warning and override? Current reading of the request: the same rule applies to the merchant.

### 2. Update (B2B): mark and filter B2B orders in the admin order list

**Request**

- B2B orders land in the main order list. Show a small pill beside every B2B order so the merchant can spot it, like the B2B pill already added for B2B customers.
- Add a filter at the top of the list to separate website orders from B2B orders.

### 3. Update: bring every downloadable document up to the new order invoice design

**Request**

The normal order invoice recently got a substantial redesign (design, alignment, information shown). Every other downloadable PDF is still very basic and should follow the same modern layout and level of information:

- B2B sales order invoices
- B2B purchase order invoices
- B2B receipt vouchers
- Subscription invoices (platform billing to merchants, super admin / merchant dashboard)
- Any other invoice, receipt, voucher or PDF not listed here

**Order of work (owner's instruction)**

1. Do a proper scan of the whole product and its features for every downloadable document.
2. List what was found.
3. Update them one by one.

### 4. Bug (themes): a freshly set up store gets an old theme version

**Reported**

- A brand new store shows an older theme version and offers "Update theme".

**Expected**

- A new store already has the latest theme version installed and loaded.

### 5. Bug / feature (themes): updating a theme wipes the merchant's customisations

**Reported**

- A store had a designed and customised website. A merchant user updated the theme and all the customisation was lost.
- Owner's note: the old version was recovered from the theme page builder history, so nothing is lost right now. The update flow still needs fixing.

**Expected (similar to Shopify)**

1. Clicking "Update" first saves a copy of the current theme.
2. The update is applied with the merchant's customisations carried over.
3. The merchant previews the result.
4. The merchant publishes it if it looks right.
5. If the new version does not work out, they can switch back and publish the old theme.

### 6. Bug (themes): super admin theme design does not show up for merchants

**Reported**

- A theme fully set up in super admin (colours, images and so on) does not appear that way in the merchant dashboard. Merchants should see a fully designed theme, not an empty shell.

**Expected (follow best practice)**

- The super admin design and demo content carry over to the merchant dashboard, at least in preview.
- On activation, the demo data is removed and replaced with placeholders for the merchant to fill in.

### 7. Feature (themes): build new themes locally, upload and publish through super admin

**Request**

- Who it is for: platform owners and super admins only, to make theme development and upload easier. Merchants do not upload themes.
- Theme code must be checked and meet our standards before it is used.
- Find out whether a new theme (new header and footer designs, product page layouts and so on, not only new colours and images) can be developed locally, within the guidelines and schema, then uploaded to super admin and published. This should be much faster than designing online.
- Create one rough test theme that looks clearly different from the current one: new header, footer and product page layouts. It can reuse existing widgets and settings and add new ones.
- Upload it and test the whole flow. If it works, refine it and use the process for future themes.

**To check when work starts**

- Themes are validated JSON blocks with no custom code (ADR-010). New layouts or widgets may need to be built in the codebase and deployed before an uploaded theme can use them.
