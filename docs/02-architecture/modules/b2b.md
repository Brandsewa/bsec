# B2B ordering

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 29. B2B ordering (ADR-062)

- **Quantity override (2026-12-17, migration 0153):** a price list item can carry `ignoreStock`; `assertInStock` skips it for that company's list, and `placeB2bOrder` passes `unlimitedStockVariantIds` so `createAdminDraftOrder` reserves nothing for it (so nothing is deducted later). It is read from the company's own list only, not inherited from a base list. The price list screen folds variants under their product, shows no SKU lines, has (i) hints on Minimum, Step, Quantity slabs, Buy+free and Quantity override, and the CSV has a "Quantity override" column.

- **Extra charges (2026-12-16, migration 0151):** a placed B2B order keeps its packaging and other (labelled) charge in `orders.extra_charges`. They stay inside `shipping_total` (so tax, invoices and the books treat them as shipping, and profit counts them as shipping cost); the admin Summary, the buyer's order page, order emails and invoice PDFs split shipping from them. B2B orders get `channel = online`. The Orders list has an Order type column (`isB2b`, from `source = b2b`) and filters by channel (`admin.orders.list` `channel`); the Invoice column was removed.

- **Buyer access and tag (2026-12-16):** a buyer sees B2B only when the store has B2B switched on (Settings > B2B, off by default), the plan includes it, the company is active and the customer is verified (`findBuyer`); `admin.b2b.companies.get` now returns `access` so the company page says what is off. `addContact` links an existing customer by email without touching their password or name and sends a "sign in" email instead of "set your password" when they can already sign in; the company page has a customer search. `admin.customers.list` and `get` return `b2bCompany`, shown as a B2B badge.

`vouchers.ts` numbers receipt and refund vouchers for money verified before the tax invoice; PDFs at `/api/admin/b2b/vouchers/:id/pdf` and `/api/storefront/b2b/vouchers/[id]/pdf`.

**Minimum order value (2026-12-22):** `price_lists.min_order_value` is checked in `buyer.ts` when a purchase order is sent (buyers and staff; drafts may be below it). A sales order below it only warns.

**Documents:** every PDF uses `orders/pdf-document.ts`; `b2b/sales-order-pdf.ts` renders both the purchase order and the sales order.

How it behaves for merchants and buyers: `docs/B2B-GUIDE.md`; pending work: `docs/B2B-BACKLOG.md`.

Services in `packages/domain/src/b2b/`: `pricing.ts` (list resolution), `price-lists.ts`, `companies.ts` (who is a trade buyer), `buyer.ts` and `merchant.ts` (purchase order to sales order), `place.ts` (sales order to ordinary order), `payments.ts` (part, bank and Razorpay payments), `claims.ts` (credit notes), `money.ts` (what is owed, dispatch gate), `entitlement.ts` (B2B needs `plans.features.b2b`, Growth and above), `receipt.ts` (the buyer confirms the goods arrived). Storefront listings work out a trade buyer's prices for sort and filter in `storefront/catalog.ts`.

- Design updates (2026-12-13, migration 0148): `manage.ts` (cancel, archive, delete), `messages.ts` (the order conversation, table `b2b_messages`), `catalog.ts` (products for the create-order pop-ups), `ids.ts` (readable ids for companies, price lists and statement lines). `b2b_orders.status` gains `draft` (buyer only).
- Admin: `/b2b/orders`, `/b2b/companies`, `/b2b/price-lists`, `/settings/b2b`; API `admin.b2b.*` (`packages/contracts/src/b2b.ts`).
- Store: `/account/trade` (tabs `?tab=orders|purchase-orders|statement`; `/account/trade/orders` and `/statement` redirect there), `/account/trade/orders/[id]`; `POST /api/storefront/b2b`, sales order PDF at `/api/storefront/b2b/orders/[id]/pdf`.
- Storefront trade mode: `getMarketContext` resolves the signed-in trade buyer and adds `#<priceListId>` to the cached loaders' scope; `app.price_list` is read by the catalog; `/cart` sends a purchase order and checkout refuses trade buyers. Guests share no cache entry with trade prices.
- Also in `b2b/`: `credit.ts` (limit, overdue, statements), `extras.ts` (claim photos, staff orders), `reminders.ts`, `tally.ts`.
- Jobs: `b2b.email` (buyer emails), `b2b.reminder_sweep` (daily 10:00 IST balance reminders); team alerts use `notification.dispatch`.
