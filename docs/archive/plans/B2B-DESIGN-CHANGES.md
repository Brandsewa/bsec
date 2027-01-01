# B2B design changes (owner's list)

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: **built** (owner said start, 2026-12-13; a second review round the same day). In the pull request for `feat/b2b-design-updates`.
Branch `feat/b2b-design-updates`. Everything ships together.

## 2. Admin: single B2B order (`apps/admin/src/routes/_store/b2b/orders_.$id.tsx`)

Asked:

1. Cards in two columns: left about 60%, right about 40%.
2. Left: Revise the sales order, then Charges and payment, then Payments.
3. Right: the delivery address of the order.
4. A conversation / timeline card with everything said between merchant and buyer (for example "can you make the
   shirts 12"), so several messages can be followed in one place. The owner first said "end of the first column", then
   "a card in the second column". Read as: right column, under the delivery address.
5. Header: status (for example "Change asked") on the right, opposite the order number and the company / PO line.

Notes for the build:

- Today only the latest message of each kind is kept (`change_note`, `merchant_note`, `buyer_note`, `decline_reason`),
  and `change_note` is cleared when a revised sales order is sent. A real conversation needs a new tenant table for
  messages (migration, real-database test); existing values and sales order versions can seed what survives.
- The buyer's order page on the store writes the same messages; the thread must be fed from both sides.
- Cards not mentioned: Claims goes in the left column after Payments. Status-row extras (Overdue, receipt
  confirmation, validity, "Open order to dispatch") move to the header with the status.
- One column on narrow screens. The line-item table has six columns, so it needs checking at 60% width.

Decided by the owner (2026-12-13):

- The merchant can reply in the conversation without sending a revised sales order.
- The buyer sees the same conversation on their order page on the store.
- Every new comment or request on an order sends an email notification: to the buyer when the merchant writes, to the
  store team when the buyer writes (in-app too, as other B2B notifications do). Sent after commit, via pg-boss.

## 3. Admin: Companies list (`apps/admin/src/routes/_store/b2b/companies.tsx`)

Asked:

1. The companies table in the same style as the B2B orders table.
2. "Export for Tally" becomes a button at the top, next to "Add company", instead of a card under the table.
3. Both buttons a little smaller.
4. Every company gets a company ID, assigned by us.
5. Column order: Company ID, Company name, Price list, GSTIN, Buyers, Status, then anything else.

Notes for the build:

- The Tally button opens a dialog with the From and To dates and "Download XML", keeping the ledger-name help text.
  It stays limited to people with `finance.read`.
- Customers have no visible ID today (the owner thought they did). Products (`BCPID-1042`) and stores (`BCSID-0001`)
  do, in `packages/contracts/src/friendly-ids.ts`. Proposed for companies: `BCCID-0001`, numbered per store.
- Needs `b2b_companies.company_number` (migration with backfill in creation order, unique per store, safe under two
  companies being added at once, never reused after a delete) and a real-database test. Show it on the company page too,
  and let search find it.
- "Similar table" is read as the same look. Whether it also gets checkboxes and bulk actions is not confirmed.

## 4. Admin: single company page (`apps/admin/src/routes/_store/b2b/companies_.$id.tsx`)

Asked:

1. Show the saved information as information, not as an open form.
2. Header: an **Edit** button (company details, delivery address and the rest) and a **Create order** button.
3. Two tabs under the company name: **Details** and **Statement**.
4. Details tab: left column has recent orders; right column has the saved company information, delivery address and
   buyers.
5. Remove the "What they see" card.
6. Remove the "Place an order for them" card (the SKU, quantity text box).
7. Create order opens a pop-up like the collection page's product picker: search, thumbnail, product name, variants,
   easy selection. The pop-up is split, with the order being built on the other side. The created order appears on the
   B2B orders page.
8. Statement tab: the statement as a proper table.

Notes for the build:

- Columns about 60 / 40 as on the order page; one column on narrow screens.
- Recent orders as a table: order number, date, status, total, owed, linking to the order.
- Edit uses the existing form (also used by "Add company"), with Save and Cancel; Delete moves into edit mode.
  Inviting and removing buyers stays in the Buyers card.
- Create order: reuse the existing product picker (`components/order/product-picker-dialog.tsx` or
  `components/product/product-picker-dialog.tsx`). It must show this company's prices, minimum quantity, case size,
  scheme and hidden items, with totals recomputed on the server. It keeps the rule that a buyer must have set a
  password and the company must be active; say so on the button when it cannot be used.
- Removing "What they see" means a company's prices are visible to the merchant only in the Create order pop-up.
- Statement columns: Date, Type, Order, Debit, Credit, Balance; keep amount owed, overdue and Download CSV.

## 5. Admin: price lists (`apps/admin/src/routes/_store/b2b/price-lists.tsx`)

Asked:

1. **Add price list** button at the top, opposite the "Price lists" header, opening a pop-up. Replaces the
   "Add a custom list" card.
2. The lists in a table like the other B2B tables: price list ID, name, then the other essential details.

Notes for the build:

- Columns: Price list ID, Name, Price rule (and what it is based on), Item rules, Companies, delete action.
- ID proposed as `BCPL-0001`, per store, same method as the company ID (new column, backfill, never reused).
- Pop-up fields: Name and Based on, as today.

## 6. Admin: single price list (`apps/admin/src/routes/_store/b2b/price-lists_.$id.tsx`)

Asked:

1. **Export CSV** and **Import CSV** as plain buttons at the top, replacing the "Import and export" card.
2. Then the list rule card, then the item prices.
3. A very long product name must not push the other columns: truncate it, with fixed column widths and gaps.
4. Group the items like the bulk editor and the multi-state pricing table: the product on its own row with its general
   price, its variants grouped under it.

Notes for the build:

- The import check (ready rows, errors, blank-cell warnings, confirm) moves into a pop-up, so nothing is applied
  without confirmation, as today. The how-to text goes there too.
- The full product name stays available on hover / to screen readers.
- Items are paged by variant today (50 a page), so a product could split across pages. Page by product instead.
- Reuse the grouped-row pattern of the existing bulk editor and state pricing table; a single-variant product stays one
  row.

## 7. Store: buyer's B2B page (`apps/web/src/app/account/(dashboard)/trade/`)

Asked:

1. Rename "Trade orders" to **B2B orders** (menu and page).
2. Remove "Order from a list", the product search, the product list, "Submit purchase order" from the page, and the
   "Shop the store at your prices" link.
3. Three tabs: **Orders**, **Purchase orders**, **Statement**. Empty state when there is nothing.
4. Simple tables like the admin's, not cards, so filters can be added later.
5. A **Create purchase order** button at the top, where the links are now.
6. It opens a split pop-up, 60 / 40: products with search and quick add on the left; the order and totals on the right.
7. From the pop-up: **Save as draft** or **Send purchase order**.
8. The purchase order list shows each one's status (draft, sent, archived and so on).

Notes for the build:

- Tabs read as: **Purchase orders** = everything before the order is placed (draft, sent, sales order received, change
  asked, declined, cancelled, expired); **Orders** = placed orders, ongoing and finished.
- Draft is new: a new `b2b_orders` status (migration), editable and deletable by the buyer, not visible to the merchant
  until sent. No email until sent. Real-database tests, including that another company cannot read or send it.
- The pop-up shows the buyer's own prices, minimum, case size, quantity prices and schemes, with totals recomputed on
  the server. Use `ModalDialog` from `@bs/blocks/native-dialog`; one column on phones; keep the JS budget in mind.
- Removing the list means buyers lose "paste or upload a CSV of SKUs" unless the pop-up offers it.
- Buyers can still shop the store at their prices and submit from the cart; only the link goes.
- Other places saying "Trade orders" (invite email, `docs/B2B-GUIDE.md`) get the new name too.
- The order page's conversation (section 2) and status names apply on this side as well.

Decided by the owner (2026-12-13):

- Archiving is for the merchant only. Buyers have no archive action and no "Archived" status; the merchant archiving an
  order changes nothing in what the buyer sees.

## 8. Store: buyer's single purchase order page

Asked:

1. Header: purchase order number and status on the left; the "Waiting for the seller to send your sales order" line on
   the right.
2. Below it, two columns about 60 / 40: purchase details on the left; status notes and the conversation on the right
   (for example "Declined: this basket is being discontinued"), the same conversation as section 2.

Notes for the build:

- Existing fault seen in the screenshot: a **declined** order still says "Waiting for the seller to send your sales
  order". The line must follow the status.
- One column on phones.

## 9. Create order pop-up: charges and address (adds to sections 4 and 7)

Asked:

1. Below the added products: shipping, other and additional costs.
2. Shipping address: the company's delivery address by default, with a way (a small pop-up) to give a different one.
3. Applies both when the buyer creates a purchase order and when the merchant creates one for them.

Notes for the build:

- A different address applies to that order only; it does not change the company's saved address.
- The delivery state decides the GST split, so totals are recomputed on the server when the address changes.
- Merchant pop-up: shipping, packaging and other (with what it is for) are entered and carried into the sales order.

Open:

- Buyer pop-up: proposed that the buyer does **not** type charges (they are the seller's to set); it shows "Shipping
  and other charges are added by the seller in the sales order". Not yet confirmed.

## 10. Store: customer account sidebar

Asked:

1. Profile block stacked: avatar on top, then name, then email; then a space and a divider (like the one above Sign
   out), then the menu.
2. A small collapse button opposite Sign out. Collapsed, only the avatar and menu icons show, leaving more room for the
   page.
3. Collapsed: hovering an icon shows the menu name; clicking it opens that page. The sidebar can be expanded again.

Notes for the build:

- This sidebar is shared by every customer account on every store, not only B2B buyers.
- Names also show on keyboard focus and stay the links' accessible names; the toggle has `aria-expanded`.
- The collapsed choice is remembered; applies at desktop width only, phone layout unchanged.
- The long email truncates instead of breaking mid-word.
- "Trade orders" here becomes "B2B orders" (section 7).

## 11. Statement / ledger, buyer and merchant (adds to sections 4 and 7)

Asked:

1. Every entry has an ID that can be tracked.
2. Payment entries also record the transaction ID.
3. A professional layout with cards and a proper table, with filters. Same treatment on both sides.

Notes for the build:

- Summary cards: owed, overdue, credit limit, credit available.
- Columns: Date, Entry ID, Type, Order, Transaction ID, Debit, Credit, Balance.
- Entry ID proposed as `BCTX-000001`, per store, stored (not worked out from position), so it never changes. It needs a
  number on each thing the statement is built from (placed order, payment, refund, claim credit), with a backfill.
  Invoice, receipt voucher and credit note numbers are shown where they exist.
- Transaction ID: the bank UTR, the online payment ID or the cheque / cash reference already stored on the payment.
  Blank where none was entered.
- Filters: date range, type, search by entry ID, order or transaction ID. The running balance always comes from the full
  history; a date filter shows an opening balance.
- CSV download on both sides, with the new columns.

## 1. Admin: B2B orders list (`apps/admin/src/routes/_store/b2b/orders.tsx`)

Asked:

1. A date filter at the right end of the search row, like the one on the Orders page.
2. PO number in its own column, not under the company name.
3. Checkboxes before the first column, as on the Orders page.
4. Actions on orders: cancel, archive, delete. An order is archived first; only archived orders can be deleted.

Proposed rules (not yet confirmed by the owner):

- Archived orders get their own tab and are hidden from the other tabs.
- Cancel: allowed until the goods are dispatched and while no received money is left unrefunded.
- Archive: finished orders only (closed, declined, cancelled, expired), as on the Orders page. An open order is cancelled first.
- Delete: archived orders only, with typed confirmation and the `orders.delete` permission. For a placed order this also
  removes the linked order and its GST invoices, the same rule the Orders page has (decision 2026-12-08).
- A Date column, so the result of the date filter can be seen.

Notes for the build:

- Needs a new column `b2b_orders.archived_at` (new migration) and bulk procedures under `admin.b2b.orders`
  (each mapped in `packages/domain/test/isolation.int.test.ts`), with real-database tests.
- Reuse `DateRangePicker`, `useTableSelection`, `BulkBar` and the Orders page's delete dialog.
- Delete should share the per-order deletion in `packages/domain/src/admin/orders.ts` (`deleteOrders`), in one transaction.
- Check that B2B order numbers are not reissued after a delete.
