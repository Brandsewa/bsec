# ADR-078: Supplier apps (Supliful, Roastify) on one shared base

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** `docs/SUPPLIER-APPS-PLAN.md` (extends ADR-043, ADR-006, ADR-070)

## Context
Merchants sell products that a supplier makes and ships for them. Both suppliers have a public API with an order endpoint and tracking. The supplier is outside our database: a reply can be lost after the order was accepted, sending an order costs the merchant money, and supplier data must not overwrite what the merchant wrote.

## Decision
- Two first-party apps, `supliful` and `roastify` (ADR-043), seeded private with no allowed stores. One domain module (`packages/domain/src/suppliers`) holds the behaviour; each supplier is an adapter (`SupplierClient`) over `fetch` with a fixed host.
- The key is the store's own, encrypted in `tenant_secrets`. No platform or environment fallback.
- Three tenant tables: `supplier_products` (which of our variants a supplier fulfils, with cost and artwork), `supplier_orders` (one per order per supplier, unique) and `supplier_shipments` (one per supplier parcel, unique).
- Orders are found by a worker sweep (`supplier.sweep`, every minute) reading committed data, not by hooks in each payment path, so every way of paying is covered. A row is claimed with one conditional update before the call; the idempotency key and the exact request body are stored first and reused on every retry. An unconfirmed Roastify order is looked up by our reference before it is sent again.
- Only paid orders go automatically. Cash on delivery and unpaid confirmed orders wait for approval.
- Availability is expressed with the existing variant switch: not tracked while the supplier can make it, tracked (zero stock, so sold out) while it cannot. We never write the inventory ledger.
- Tracking is polled and applied through the existing fulfillment and order state machines, as manual shipping does. This is not a courier integration (ADR-070, rule 14): we book nothing and call no carrier.

## Consequences
- A third supplier is a new adapter, a manifest and a migration row.
- Sending can lag by about a minute; status by up to 30 minutes.
- A paid order can be sent without a person looking at it (the default). Stores that do not want that switch to approval.
- Not built: webhooks, shipping rates, design or artwork tools, per-unit stock mirroring, supplier returns.

## Alternatives considered
- Webhooks first: each store would have to register a URL and paste a signing secret; polling is needed anyway for missed events.
- Enqueue from each payment path: there are many, and a missed one silently never ships.
- Stock ledger entries for supplier stock: they would fight reservations and the merchant's own adjustments.
