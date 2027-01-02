# Marketplace between stores

- **Owner:** whoever changes the area.
- **Status:** built, not released. **Last checked:** 2027-01-02.

## 31. Marketplace between stores (ADR-080, ADR-081, plan `docs/MARKETPLACE-PLAN.md`)

Phases 1 and 2: publish, find, join, and wholesale (copy products, purchases, receive stock, reviews). The app is grant only: Super Admin names the stores that may use it. Ordering uses B2B as it is. Phase 3 adds private label (label, proof approval, production), phase 4 dropship.

- **Domain** `packages/domain/src/marketplace/`: `seller.ts` (profile, publish a price list, requests), `reseller.ts` (search, seller profile, join, leave), `provision.ts` (B2B company and buyer inside the seller's store, full advance), `sync.ts` (the published snapshot), `platform.ts` (Super Admin approval).
- **Wholesale** `purchases.ts`: `addToStore` makes drafts from the published details; a seller's orders are copied to `marketplace_purchases` (written as the seller) when the reseller looks; `receiveStock` adds a delivered order to stock once and sets each variant's cost.
- **Private label** `labels.ts`: label and artwork from the reseller, proof from the seller, approval, production. `assertLabelApproved` runs in the fulfillment state machine, so a private label order cannot be dispatched without an approved proof. Files are in the private bucket under `marketplace-labels/`.
- **Dropship** `dropship.ts`: the seller holds a paid purchase (the order is completed, so its stock leaves and it is invoiced); the worker (`marketplace.dropship_sweep`, every minute) turns the reseller's paid orders into dispatch requests and puts the seller's tracking on the reseller's order; courier money is a ledger the seller confirms. Checkout refuses cash on delivery for carts with such goods.
- **Data:** shared between stores, see ADR-080. These tables are not `tenantTable()`; `test/marketplace.int.test.ts` proves their policies.
- **Screens:** admin `/apps/marketplace` and `/apps/marketplace/$sellerId`, "Publish to marketplace" on a price list; Super Admin `/marketplace-sellers`. API `admin.marketplace.*`, `platform.marketplaceSellers.*`.
