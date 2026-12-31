# Marketplace plan: wholesale, private label and dropship between stores

**Status:** draft 3, owner's direction agreed. Nothing is built. **Date:** 2026-12-31. **Next ADR:** 080.
**Replaces:** `docs/DROPSHIPPING-PLAN.md`.

Committed on the feature branch only. The repository is public: the owner decides before any push whether an unreleased feature plan belongs in it.

## 1. The idea

One optional app, **Marketplace**, built on the live B2B feature. A **seller** publishes B2B price lists. A **reseller** finds them, joins, buys, and sells to their own **customers**.

```mermaid
flowchart LR
  S[Seller: B2B price list] -->|Publish| M[(Marketplace)]
  M -->|search and join| R[Reseller]
  R -->|purchase order and payment| S
  S -->|goods| R
  R -->|sells on own store| C[Customer]
```

Brand Sewa provides the software. It owns no goods and holds no money.

## 2. Three ways of selling

| Way | Reseller gets | Brand | Goods go to |
|---|---|---|---|
| **Wholesale** | Seller's products in quantity | Seller | Reseller |
| **Private label** | Products with the reseller's label or packaging | Reseller | Reseller |
| **Dropship** | Prepaid stock the seller holds and ships per customer order | Seller's, or the seller's label option | Customer |

A reseller joins **one way per seller**. They can join another seller a different way. Switching way means leaving one list and joining another; orders already sent keep their prices.

## 3. Publishing (seller)

```mermaid
flowchart LR
  L[Price list in B2B] --> B[Publish to marketplace button] --> W[Choose way and tick products] --> T[Terms] --> ON[Live]
```

- **Only published lists appear.** All other custom lists stay private, exactly as today.
- One published list per way. Unpublish hides it; resellers already joined keep it.
- Prices, slabs, minimums, case step, minimum order value, hidden items and stock sync by themselves. The seller keeps one inventory.
- Products are ticked, because a percentage list covers the whole catalogue.
- Terms: minimum order, dispatch time, returns and cancellation. Private label adds label templates, setup fee and production time. Dropship adds minimum stock purchase, courier rate card, minimum courier balance, storage period and expiry warning.
- Needs: B2B switched on (Growth plan or above), verified GSTIN, FSSAI for food, Super Admin approval of the seller.

## 4. Finding and joining (reseller)

1. Choose Wholesale, Private label or Dropship, then a category, or search.
2. Results show that way's price, minimum, seller and dispatch time.
3. Open the seller profile: seller ID (BCSID), name, city, verified badges, products, terms, reviews. No phone, email or street address.
4. Press **Join** and accept the terms.

```mermaid
flowchart TD
  J[Join] --> O{List open?}
  O -- yes, the default --> C[Company created in seller's B2B with that list]
  O -- on request --> A[Seller approves] --> C
  C --> E[Email: set your password on the seller's store]
  E --> N[Sign in and shop at those prices]
```

- Nobody retypes anything: name, GSTIN and address come from the reseller's verified profile.
- **A joined reseller starts on full advance.** Today a new company takes the store's default payment term, which could be credit or cash on delivery. The seller can change it afterwards.
- A company with the same GSTIN already there: the seller is asked to link it.
- The seller can block a reseller.

## 5. Wholesale: the B2B flow as it is today

```mermaid
sequenceDiagram
  participant R as Reseller
  participant S as Seller
  R->>R: Signs in on seller's website, adds products
  R->>S: Submit purchase order
  S->>S: Arrives in B2B orders
  S->>R: Sales order with shipping, charges and terms
  R->>S: Pays
  S->>R: Dispatch, tracking, GST invoice
  R->>R: Receives: stock and cost added to own store
```

No change to the ordering screens. New, on the reseller's side:
- **Add to my store:** copies joined products (images and details) as drafts. Reseller sets retail price and text; these are never overwritten.
- **My purchases:** orders from all sellers in one place, with **Receive stock**.
- Reviews of the seller, once an order is delivered.

## 6. Private label: the same flow, plus the label

```mermaid
flowchart LR
  PO[Purchase order with label artwork] --> SO[Sales order with setup fee] --> PF{Reseller approves proof?}
  PF -- changes --> SO
  PF -- yes --> PAY[Pay] --> MK[Production] --> SHIP[Dispatch]
```

- Artwork upload and proof approval are new: the B2B conversation carries text only.
- Files and fields only, no merchant HTML or CSS (rule 8). The seller confirms legally required label details on the proof.

## 7. Dropship (built last)

```mermaid
sequenceDiagram
  participant C as Customer
  participant R as Reseller
  participant S as Seller
  R->>S: Purchase order for the minimum stock (seller sets it, e.g. 5 or 10)
  R->>S: Pays goods and courier deposit
  S->>S: Prepares and holds the stock
  S-->>R: Stock appears in reseller's store
  C->>R: Orders and pays online. The customer's payment ends here
  R->>S: Order passed on automatically
  S->>C: Seller packs and ships, enters tracking
  S-->>R: Status and tracking; courier charge deducted
  R-->>C: Updates from reseller's store
```

- The stock purchase is a B2B order: the seller's sale, once. Each customer order is a **dispatch**, in its own tab inside B2B, so revenue is not counted twice.
- No cash on delivery. The reseller needs a working online payment gateway and sets customer shipping.
- Courier charge per parcel from the seller's rate card. A low balance holds dispatch. Unused balance is refunded on leaving.
- Any courier with a tracking number; Delhivery booking optional.
- Held stock is kept by batch and expiry; the storage period shown at purchase applies.
- Retail price may not exceed MRP.

### Returns, refunds, replacement (all ways)
The seller's published terms apply and are fixed on each order. Faulty, wrong, damaged or expired goods: seller bears goods and courier. The reseller alone refunds the customer. Disputes are visible to Super Admin, who can suspend a seller but cannot move money. B2B claims only reduce amounts today; replacement is new.

## 8. Money

Reseller pays the seller directly (seller's Razorpay or bank transfer). Customers pay the reseller. Brand Sewa collects nothing ([RBI payment aggregator rules](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12896&Mode=0)). Free in the pilot, part of a plan later.

## 9. Technical design

- **ADR-080, data between stores:** "listed" tables (owner writes, member stores read) and two-party tables (each row written only by its owner), forced row-level security, no bypass role. A reseller never reads the seller's own tables through the marketplace.
- **ADR-081, B2B as the engine:** joining creates a B2B company and contact with the published list. One list per company is enough, because of one way per seller.
- Code in `packages/domain/src/marketplace/`; screens follow `docs/MERCHANT-DESIGN-SYSTEM.md`; Quality Board audit per phase.
- Super Admin's app catalogue page, also called "Marketplace", is renamed "Apps".

## 10. Phases

| Phase | Delivers | Done when |
|---|---|---|
| 1. Publish, find, join | App, onboarding, Publish button, seller approval, categories, search, seller profile, join | On a local stack a joined reseller signs in on the seller's store and sees only that list's prices; other private lists never appear; a real-database test proves a third store sees nothing |
| 2. Wholesale | My purchases, add to store, receive stock, reviews, full-advance rule | A purchase order to delivery run; reseller stock and cost match; no existing B2B behaviour changes |
| 3. Private label | Artwork, proof approval, setup fee, production status | Production cannot start without an approved proof |
| 4. Dropship | Held stock, courier deposit, order forwarding, tracking sync, returns | Stock and balance match to the unit and rupee in every exception test |

**Pilot:** one seller, two resellers you know.

## 11. Before going live: CA and lawyer

1. Brand Sewa likely becomes an e-commerce operator: its own GST registration, and an FSSAI central licence if food is listed.
2. Dropship stock held at the seller's premises: whether the reseller must add that address or register in that state.
3. Invoicing for held goods and the courier deposit.
4. Private label food: the reseller's FSSAI and who is named on the pack.
5. Marketplace terms, privacy, return rules.

These need not stop building; they must be answered before real sellers join.

## 12. Decisions

**Made:** two roles; three ways; publish chosen price lists only; open joining by default; one way per seller; wholesale and private label keep the B2B flow; dropship on prepaid held stock with courier deposit; no cash on delivery for dropship; GSTIN and FSSAI collected; trial stores may join; free in the pilot.

**Assumed, correct if wrong:** wholesale resellers selling only in their own state may join without GSTIN; credit is never automatic.
