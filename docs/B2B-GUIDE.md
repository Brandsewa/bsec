# B2B ordering: what the merchant and the buyer do

Status: live in production since 13 December 2026, on the Growth plan and above. This is the guide to how it behaves today. Why it is built this way: [ADR-062](adr/062-b2b-ordering.md). What is still open: [B2B-BACKLOG.md](B2B-BACKLOG.md). Tax research: [B2B-GST-NOTES.md](B2B-GST-NOTES.md).

In one line: **price list → purchase order (buyer) → sales order (merchant) → payment → dispatch → balance and claims → closed.**

## 1. Words

| Word | Meaning |
|---|---|
| Company | The business that buys. Has buyers (people who sign in), a GSTIN, an address and one price list |
| Price list | What a kind of trade buyer pays |
| Purchase order (PO) | What the buyer sends. A request: no payment, no stock held |
| Sales order | The merchant's offer on that PO: quantities, prices, charges, payment terms, validity |
| Claim | The buyer's report of damaged, missing or wrong goods |
| Credit note | Reduces what the buyer owes after an accepted claim |
| Receipt / refund voucher | Proof of money received or returned before the tax invoice exists |

There is no quote system in B2B. The separate Quotes feature on product pages is not part of it.

## 2. Merchant journey

### Step 1. Check the plan and switch it on
1. B2B needs the **Growth** plan or higher.
2. **Settings > B2B**: tick **Take trade orders on your store**.
3. **Payment terms**: four are provided and can be edited, added to or removed.

| Term | Advance | Balance due |
|---|---|---|
| Full advance | 100% | before dispatch |
| 60% now, 40% on delivery | 60% | on delivery |
| Net 30 | 0% | 30 days after invoice |
| Cash on delivery | 0% | on delivery |

4. Choose the **default term**.
5. **How buyers pay**: online (your own Razorpay account, set up in Settings > Payments), bank transfer, or both. Write your **bank details**.
6. **Claim window after delivery** (0 to 90 days, default 7) and **Sales order validity** (1 to 180 days, default 7).
7. For GST documents, the store needs its GSTIN in the tax settings. Receipt vouchers are issued only when it is there.

### Step 2. Price lists (B2B > Price lists)
1. **Distributor**, **Retailer** and **Reseller** exist from the start. **Add list** makes a custom one.
2. A list starts from **product prices** or from **another list**, then goes lower or higher by a percentage (chains up to three deep). A list can instead work as a **margin off MRP**.
3. Per item you can set: a **fixed price**, **minimum** quantity, **step** (case size), **quantity slabs** (`10:90, 50:85`), a **scheme** (buy N, get M free) and **hide**.
4. Which price wins: matching slab, then fixed price, then the list rule, then the parent list, then the product price.
5. Prices follow the store's tax setting (with or without GST).
6. **CSV**: export, edit, import. A column you delete stays as it is, a blank cell clears the setting, bad cells are listed by row, and nothing changes until you confirm.

8. **Minimum order value** (in the list's rule card): the smallest goods total a purchase order on this list may have. The buyer's cart and order pop-up say how much is missing, and neither the buyer nor your staff can send it until it is reached. Drafts can be saved. A sales order you send below it only shows a warning. A list does not take its parent's minimum.

### Step 3. Companies and buyers (B2B > Companies)
1. **Add company**: name, GSTIN, price list, usual payment terms, delivery address, internal note, status.
2. **Credit limit** (empty means none) and **When a payment is overdue**: still allow credit, or full payment only.
3. **Buyers**: enter a name and email, press **Invite**. They get an email to set a password. Until they do, the list shows "Has not set a password" and they see no trade prices. One person buys for one company.
4. **Create order** (on the company page): pick products at their prices, add shipping, packaging or other charges and, if needed, another delivery address.
5. **Statement** tab: every order, payment, refund and claim credit with an entry ID (`BCTX-000001`), transaction ID and running balance, with filters and CSV. Companies have IDs too (`BCCID-0001`).
6. A company with orders cannot be deleted; set it to inactive.

### Step 4. A purchase order arrives (B2B > B2B orders)
The team is alerted. Tabs: **All, Needs you, New purchase orders, Sales orders sent, Placed, Archived**, with a date filter.

1. Open the order. Each line shows what was asked and what is **in stock**.
2. Change quantities (0 removes a line). A changed price needs a **reason**.
3. Add **shipping**, **packaging** and **other** charges.
4. Choose the **payment terms** (or type advance % and due date), **validity**, and which ways to pay. Add a note.
5. **Check totals**, then **Send sales order**. Or **Decline** with a reason.
6. Until money arrives you can **Send revised sales order**. Only the newest version can be accepted.

**Conversation.** Each order has one thread. Write without sending a new sales order; the buyer is emailed, and you are alerted when they write.

**Cancel, archive, delete** (tick orders in the list):
- **Cancel** until the goods are dispatched. Stock is released and confirmed money shows as due back.
- **Archive** finished orders (closed, declined, cancelled, expired) with nothing due back and no open claim. The buyer sees no change.
- **Delete** archived orders only. A placed order also loses its ordinary order, invoices and book entries. This cannot be undone.

### Step 5. Payments
- A buyer's bank transfer shows **To check**. Press **Money received** or **Not received** (with a reason; the buyer is told).
- Online payments record themselves.
- **Record a payment** for bank, cash, cheque, other, or a **refund** to the buyer.
- Money received before the invoice gets a numbered **receipt voucher** (refunds: a refund voucher), downloadable beside the payment.
- If the advance is in but an item ran out: add stock and press **Create the order now**, or refund.

### Step 6. Dispatch and delivery
1. When the buyer accepts and pays (or confirms, when nothing is due), an ordinary order is created and stock is reserved.
2. Press **Open order ... to dispatch**. Add the transporter and tracking number there.
3. Dispatch is **blocked** until the money due before dispatch is confirmed.
4. The **GST invoice** is issued at dispatch. Mark the order delivered. The buyer can also confirm receipt, which marks it delivered.

### Step 7. Claims
1. A claim shows type, lines, amount, note and photos.
2. **Accept** in full, **Accept part** (amount and a note), or **Reject** (with a note).
3. Accepting issues a **credit note** with the same GST as the invoice and reduces what the buyer owes. After 30 November following the invoice's financial year it has no GST adjustment.
4. If the buyer is GST registered, check in the GST portal (IMS) that they accepted the credit note.
5. If they had already paid, the order shows **Due back to buyer**: pay them and record a refund.

### Step 8. Closing and books
- An order shows **Closed** once delivered, with nothing owed and no open claim.
- **Companies > Export for Tally**: sales, credit note and receipt vouchers as XML for a date range. Tally needs ledgers Sales, CGST, SGST, IGST, Round Off, Bank and one per company with the same name. Voucher numbers are fixed; to import the same dates again, set TallyPrime to overwrite vouchers with the same GUID (not yet tried in TallyPrime).

## 3. Buyer journey

### Step 1. Get access
1. Receive the invite email, set a password with **Set your password**, sign in on the store.
2. Open **B2B orders** in the account. A signed-in trade buyer is always in trade mode; personal shopping needs another account.

### Step 2. Make a purchase order
**B2B orders** has three tabs: **Orders** (placed), **Purchase orders** (not yet placed, including drafts) and **Statement**.

Press **Create purchase order**: search, add products at their own prices, give a PO number, a note or another delivery address, then **Send purchase order** or **Save as draft**. The seller does not see a draft. Shipping and other charges are added by the seller.

Buyers can also browse the store as usual: pages show their own prices and the cart button reads **Submit purchase order**. No coupons, offers or "Buy it now".

**The cart becomes the Purchase order page**, laid out like checkout:
- **Business details**: company, company ID, tax ID (GSTIN; only the seller can add it), and the buyer.
- **Billing & Shipping Address** in one card. **Ship to a different address?** adds a shipping card, where the buyer picks a saved address, the company address or types a new one (business name optional). It starts ticked when the buyer's default saved address differs from the billing address; unticked, the order ships to the billing address.
- PO number and note, then **Create purchase order** or **Save as draft**.
- **Order summary** on the right (collapsed on phones), with quantity buttons and remove.

The **Create purchase order** pop-up in the account starts from the buyer's default saved address, or the company's.

### Step 3. After sending
Nothing is paid and no stock is held. The order page has a **Conversation** with the seller.

Digital products are not part of B2B: they stay in the cart, keep the retail price and are paid at normal checkout.

### Step 4. Answer the sales order
The buyer gets an email. On the order they can **Download sales order (PDF)** and:
- **Pay** the amount due, online or by bank transfer (enter the UTR and press **Mark as paid**). The order is placed; goods leave after the seller confirms the money.
- **Confirm order** when nothing is due now.
- **Ask for a change** with a note, or **Decline**.
They cannot change a price themselves.

### Step 5. Follow it
- **Track** the dispatch, download **invoices**, credit notes and **receipt vouchers**.
- **Pay the balance** any time, part or full. Paying less than is due needs a reason and a note.
- Reminder emails: 3 days before the due date, on the day, and weekly once overdue (from the day after).

### Step 6. After delivery
- **Have the goods arrived?** confirm receipt once everything is dispatched.
- **Report damaged, missing or wrong goods** within the claim window: pick lines, quantities and amount, add up to 5 photos, **Send claim**. One claim can wait at a time. The disputed amount is held back from what is due.
- **Statement** shows everything they owe.

## 4. Scenarios (order of ₹1,00,000)

| # | Situation | What happens | End |
|---|---|---|---|
| 1 | Full advance | Buyer pays ₹1,00,000, seller confirms, dispatches | Closed on delivery |
| 2 | 60/40 | ₹60,000 first, then ₹40,000 after delivery | Closes by itself |
| 3 | Net 30 | Buyer confirms with no payment; pays within 30 days of invoice | Closed; "Overdue" if late |
| 4 | Cash on delivery | Buyer confirms; seller records cash | Closed |
| 5 | Bank transfer not found | Seller presses Not received; amount is owed again, dispatch stays blocked | Buyer pays again, or seller cancels |
| 6 | Buyer wants a change | Asks for change; seller revises and resends | Newest version only |
| 7 | Offer runs out | Validity passes with no money | Seller revises and resends |
| 8 | Stock gone before payment | Buyer cannot pay | Seller revises |
| 9 | Damage, claim accepted | ₹5,000 claim; buyer pays ₹35,000 of the ₹40,000 | ₹5,000 credit note, closed |
| 10 | Claim partly accepted | Seller allows ₹2,000 | ₹2,000 credit note; buyer still owes ₹3,000 |
| 11 | Claim rejected | Seller says why | ₹5,000 still owed |
| 12 | Damage after paying in full | Claim accepted | Refund due; seller pays and records it |
| 13 | Over the credit limit | Credit acceptance is refused | Buyer pays in full, or seller raises the limit |
| 14 | Overdue, with hold on | No new credit | Full payment only |
| 15 | Scheme "10 + 1" | 25 ordered gives 2 free units on their own line | Invoiced at ₹0 |
| 16 | Phone or WhatsApp order | Seller places it for the company | Same flow from Step 4 |
| 17 | Store drops below Growth | Data kept; placed orders can be finished | No new trade orders; buyers shop as ordinary customers |

## 5. Not included
One dispatch per order. No replacements, no carrying a claim amount to the next order, claims are not posted to Finance, India only (other markets excluded), B2B is for physical goods. See [B2B-BACKLOG.md](B2B-BACKLOG.md).

## 6. For developers
Services `packages/domain/src/b2b/`; contracts `packages/contracts/src/b2b.ts`; admin `apps/admin/src/routes/_store/b2b/`; buyer pages `apps/web/src/app/account/(dashboard)/trade/`; tables, routes and jobs in `docs/ARCHITECTURE.md` section 29; tests `packages/domain/test/b2b.int.test.ts`. Change records: `docs/changes/*b2b*`, `*claim-photo*`, `*voucher*`.
