# B2B ordering: journeys and build plan

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: **built, merged and live** (13 December 2026). ADR-062. How it behaves today: `docs/B2B-GUIDE.md`; pending work: `docs/B2B-BACKLOG.md`. This file is the original plan.

Flow in one line: **price list → purchase order (buyer) → sales order (merchant) → payment → dispatch → balance and claims → closed.**

## 1. Words used

| Word | Meaning |
|---|---|
| Company | The business that buys. Has contacts (people who sign in), GSTIN, addresses and one price list |
| Purchase order (PO) | What the buyer submits. A request: no payment, no stock held |
| Sales order (SO) | The merchant's final offer on that PO: quantities, prices, charges, payment terms |
| B2B order | An ordinary bsec order, created when the buyer places the sales order |
| Claim | The buyer's report of damaged, short or wrong goods, with the amount they are holding back |

There is **no quote system** in B2B (owner decision 2026-12-12).

## 2. Journeys

### 2.1 Merchant

1. Creates price lists. Distributor, Retailer and Reseller are provided as starting lists; custom lists can be added.
2. Creates a company, adds contacts and GSTIN, assigns a price list, sets default payment terms, sends the sign-in invite.
3. Gets an email and a dashboard alert for each new PO.
4. Reviews it: stock beside each line; changes quantities or removes lines; adds shipping, packaging and other charges; sets payment terms and payment methods; sets a validity date.
5. Sends the sales order, or declines the PO with a reason.
6. Confirms bank transfers the buyer reports. Online payments record themselves.
7. Dispatches (transporter, LR or tracking number) and marks delivered. The GST invoice issues at dispatch.
8. Reviews any claim: accept, accept part, or reject.
9. The order closes itself when nothing is owed and no claim is open.

### 2.2 Buyer

1. Receives the invite and signs in on the merchant's store.
2. Sees only their own prices, minimum quantities and slabs.
3. Fills the cart and presses **Submit purchase order** (adds their PO number and notes). No payment.
4. Gets the sales order by email and in their account.
5. Accepts and pays the amount due now (online or bank transfer), or asks for a change, or declines.
6. Follows dispatch and delivery; can confirm receipt.
7. Pays the balance. To pay a different amount, gives a reason, with photos for damage.
8. Sees the order closed and downloads the invoice and any credit note.

### 2.3 Flow

```mermaid
flowchart TD
  A[Merchant: company + price list] --> B[Buyer: sees own prices, adds to cart]
  B --> C[Buyer: submits purchase order]
  C --> D[Merchant: checks stock, adds charges and terms]
  D -->|cannot supply| X[Declined with reason]
  D --> E[Sales order sent]
  E -->|asks for change| D
  E -->|declines or validity ends| X
  E --> F{Amount due now?}
  F -->|none| H[Buyer confirms]
  F -->|some or all| G{How is it paid?}
  G -->|online| I[Recorded automatically]
  G -->|bank transfer| J[Buyer enters reference, merchant verifies]
  H --> K[B2B order created, stock reserved]
  I --> K
  J --> K
  K --> L[Dispatch and GST invoice]
  L --> M[Delivered]
  M --> N{Balance owed?}
  N -->|no| Z[Closed]
  N -->|pays in full| Z
  N -->|pays less, with reason| O[Merchant reviews claim]
  O -->|accepts| P[Credit note] --> Z
  O -->|accepts part or rejects| N
```

### 2.4 Payment terms

Every case is two settings: **advance %** and **when the balance is due**.

| Case | Advance | Balance due | Dispatch waits for |
|---|---|---|---|
| Full advance | 100% | none | verified payment |
| Advance, balance before dispatch | e.g. 60% | before dispatch | both payments verified |
| Advance, balance on delivery | e.g. 60% | on delivery | advance verified |
| Advance, balance after delivery | e.g. 60% | N days after delivery | advance verified |
| Net 15 / 30 | 0% | N days after invoice | nothing |
| Cash on delivery | 0% | on delivery, cash | nothing |

With 0% advance the buyer presses **Confirm order** instead of paying.

### 2.5 Worked scenarios (order of ₹1,00,000)

| Scenario | What happens | End |
|---|---|---|
| A. Full advance | Pays ₹1,00,000, dispatch, delivery | Closes on delivery |
| B. 60/40 | Pays ₹60,000, dispatch, delivery, pays ₹40,000 | Closes by itself |
| C. 60/40 with damage | Pays ₹60,000; after delivery reports ₹5,000 damaged and pays ₹35,000 | Merchant accepts: ₹5,000 credit note, closed |
| C2. Claim partly accepted | Merchant allows ₹2,000 | ₹2,000 credit note, buyer owes ₹3,000 more |
| C3. Claim rejected | Merchant states why | ₹5,000 still owed |
| D. Full advance with damage | Claim after delivery, nothing left to hold back | Merchant refunds, or keeps it as credit for the next order |
| E. Net 30 | Confirms, dispatch, pays within 30 days of invoice | Closes; shows overdue if late |
| F. Bank transfer not found | Merchant rejects the reference | Amount owed again; dispatch stays blocked; merchant may cancel |
| G. Stock gone before payment | Buyer cannot place the order | Merchant revises and resends |
| H. Pays part of the balance | Reason "paying the rest later" | Stays open with the remaining amount |

## 3. Design

### 3.1 States

Three separate tracks, so one never has to stand for another.

| Track | Values |
|---|---|
| Document | `po_submitted`, `so_sent`, `change_requested`, `placed`, `declined`, `expired`, `cancelled` |
| Fulfilment | the existing order's (confirmed, fulfilled, delivered) |
| Money | `unpaid`, `verifying`, `part_paid`, `paid`, plus `claim_open` |

`amount owed = order total − verified payments − accepted deductions`. An unverified bank transfer is shown but not counted. **Closed** = delivered, nothing owed, no open claim.

### 3.2 Price lists

- A company has one price list. A list may be **based on another** (for example "Retailer less 5%").
- Methods: percentage off base price, margin off MRP (ex-GST = MRP × (100 − margin%) ÷ (100 + GST%)), and fixed price per variant.
- Optional per line: minimum, step (case size), quantity slabs, hidden.
- Order of precedence: matching slab, fixed price, list rule, parent list, base price.
- Prices are shown before or including GST, per list. The sales order can override any price, with a reason.
- A PO stores the prices the buyer saw. If a list changes before the SO is sent, the merchant sees both.

### 3.3 Data

All `tenantTable()` with `forceRlsSql` and composite foreign keys; append-only migrations.

| Table | Holds |
|---|---|
| `b2b_companies`, `b2b_company_locations`, `b2b_contacts` | Buyer business, GSTIN, addresses, default terms, linked customers |
| `price_lists`, `price_list_items`, `price_list_breaks` | As §3.2 |
| `b2b_orders`, `b2b_order_lines` | One record from PO to SO: requested and confirmed quantity and price, charges, terms, links to the order |
| `b2b_order_versions` | A frozen copy of each sales order sent |
| `b2b_payments` | Amount, method, reference, proof file, status (`submitted`, `verified`, `rejected`), who verified |
| `b2b_claims`, `b2b_claim_lines` | Type, quantity, amount, note, photos, decision |

### 3.4 Changes to existing code (these need ADR-060)

| Today | Needed |
|---|---|
| An online payment equals the order total (`settleProviderPayment` sets the order paid) | Several payments per order; paid only when they add up |
| An order is confirmed when paid or COD | Confirm on a verified or reported advance, or on credit terms |
| No part-paid state | Add it |
| Credit notes are tied to returns | Also tie them to claims |
| One invoice per order (ADR-054) | Kept: one dispatch per order in v1 |
| Public pages are cached | B2B prices are rendered per request and never cached |

### 3.5 Rules

- A B2B price never appears in a cached page, JSON-LD, product feed, search result or agent endpoint.
- B2B prices need a signed-in contact of an active company.
- No stock is held for a PO or SO. It is reserved when the order is placed; an online payment holds it while the buyer pays, as checkout does now.
- The server computes every price and amount. A buyer can never set a price, only report how much they paid.
- A bank reference typed by a buyer is **not** proof of payment. It places the order, but nothing ships until the merchant verifies it. Warn on a reused reference.
- Every merchant action on money is audit-logged and permission-checked.

## 4. Build phases

Each phase ships on its own, behind a per-store B2B switch, and meets the AGENTS gate (real-database tests, isolation suite, `pendingComponent` and `loading.tsx`, Modern Web Guidance for screens).

### Phase 0: decisions
ADR-060; answers to §6; CA answers to §7; confirm email delivery is configured.

### Phase 1: companies and price lists (merchant only)
Screens: Companies (list, detail), Price lists (list, editor, Excel/CSV import and export).
- [ ] Three starting lists exist and can be edited; a custom list can be based on another.
- [ ] "View as company" shows the same price the buyer will get, with why.
- [ ] Import previews errors and changes nothing until confirmed.
- [ ] Tenant A cannot read or assign tenant B's lists or companies.

### Phase 2: buyer prices and purchase orders
Screens: contact invite and sign-in, B2B prices on product, collection and cart, Submit purchase order, account "Purchase orders", admin PO inbox.
- [ ] A guest or retail customer never receives a B2B price in HTML, JSON or feeds.
- [ ] Minimums, steps and slabs are enforced by the server.
- [ ] A PO changes no stock and counts in no revenue report.
- [ ] A new PO alerts the merchant in the dashboard and by email.

### Phase 3: sales orders
Screens: PO review (stock, lines, charges, terms, methods, validity), sales order in the buyer account, PDF.
- [ ] Each send freezes a version; only the newest can be accepted.
- [ ] An expired or declined sales order cannot be placed.
- [ ] Totals and GST are correct with charges added (GST on charges per CA).

### Phase 4: payments and order placement
Screens: pay the amount due (online or bank details), payment verification queue.
- [ ] Each case in §2.4 creates the order at the right moment and blocks dispatch correctly.
- [ ] A repeated or late gateway webhook records a payment once.
- [ ] Two payments at once cannot overpay or double-place (locked row).
- [ ] Rejecting a bank transfer restores the amount owed.

### Phase 5: delivery, balance and claims
Screens: dispatch details, "Pay balance" and "Report a problem", claim review, credit note.
- [ ] Scenarios B, C, C2, C3, D and H end as written in §2.5.
- [ ] Paying less than owed requires a reason; damage asks for quantity and photos.
- [ ] A claim cannot exceed the line value or be raised after the claim window.
- [ ] Accepted amounts produce a credit note once.

### Later
Built 2026-12-13: credit limit and overdue blocking, statements, reminders, Tally export, schemes, list upload by buyers, salesperson ordering. Still to do: several shipments per order, replacements, other markets.

## 5. Quotes

The existing Quotes and price-on-request features stay as they are; they serve product pages and are not part of B2B (owner, 2026-12-12).

## 6. Owner decisions

| # | Question | Recommended |
|---|---|---|
| D1 | Retire the live Quotes feature too? | No (owner, 2026-12-12) |
| D2 | Bank transfer: place the order on the buyer's report, or only after verification? | On report; dispatch waits for verification |
| D3 | Claim window after delivery | 7 days, set per store (returns use 7 today) |
| D4 | Credit days counted from | Invoice date for Net terms; delivery date for "after delivery" |
| D5 | Gateway in the first release | Razorpay only, test mode until you enable live |
| D6 | Can the buyer counter a price? | No; "ask for a change" with a note, and the merchant resends |
| D7 | Retail and wholesale in one store? | Yes |
| D8 | Which bsec plans include B2B? | Growth and above (owner, 2026-12-13) |

## 7. For a CA

- Credit note for damaged or short goods: timing (s.34) and the buyer reversing input credit.
- Post-sale discount rules changed on 1 November 2026 ([commentary](https://taxguru.in/goods-and-service-tax/gst-discounts-1-november-2026-section-15-3-credit-notes-itc-reversal-cbic-circulars.html); verify against the notification).
- Receipt vouchers for advances; GST on an advance for goods.
- GST on shipping and packaging charges.
- E-invoicing above ₹5 crore turnover is not in this plan.

## 8. Background research

From Shopify help pages and, for India, mostly vendor blogs.

- [Shopify B2B](https://help.shopify.com/en/manual/b2b): companies with locations and contacts; catalogs with percentage or fixed prices, quantity rules and volume breaks; Net terms; draft-order approval. Outside Plus, 3 active catalogs and none assigned to a specific company.
- [TallyPrime](https://tallysolutions.com/tally/price-lists-discounts-dealer-schemes-tallyprime/): named price levels per party, the model behind the starting lists.
- [PTR from MRP](https://www.logicerp.com/industries/distribution/price-to-retailer-ptr): trade prices derived from MRP.
- [Distributor apps](https://blog.massistcrm.com/massist-vs-fieldassist-vs-bizom-comparison): retailers see their rate, outstanding and limit.
- Owner's conversations with B2B customers: the PO and sales order cycle, mixed payment terms, and balance deductions for damage after delivery.

## 9. Trade buyers shop the normal storefront (built 2026-12-13)

Asked by the owner after testing: the order sheet lists names only, so picking variants is hard. A signed-in trade buyer should browse products as any shopper does, at their own prices.

**What the buyer sees**
- The same category, collection, search and product pages, with images and variant choices.
- Their price (and the public price struck through), minimum quantity, step and slabs on the product page.
- No coupons, offers or "Buy it now". The cart's checkout button reads **Submit purchase order**.
- `/account/trade` stays as a quick-order sheet for repeat buyers.

**How**
1. Prices: add the buyer's price list to the storefront price read, the way State Pricing adds `priceRegion`. The cached loaders' scope key gains the price list id, so lists never share a cache entry. The list id comes only from the server-side session.
2. Pages: product cards, product page, listings and search use that scope when the visitor is a trade buyer. Sitemap, JSON-LD, feeds and agent endpoints always use public prices.
3. Cart: the cart is priced from the list, discounts are off, and quantity rules are enforced. A short form (PO number, note, address) turns the cart into a purchase order through the existing service.
4. Retail checkout refuses a trade buyer on the server.

**Limits of a first version:** non-base markets are excluded. (Price filter and sorting use the buyer's prices since 2026-12-13.)

**Acceptance**
- A guest never receives a trade price on any page or API, checked with two buyers on different lists and a guest in the same cache lifetime.
- A buyer cannot complete retail checkout.
- Product page script stays within its budget.

**Built as recommended** (no retail buying from the same sign-in). The struck-through public price and the minimum, step and slabs on the product page were added on 2026-12-13.

**Decision taken:** may a trade buyer also buy at retail from the same sign-in? No. A trade buyer is always in trade mode; personal shopping uses another account.
