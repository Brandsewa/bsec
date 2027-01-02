# ADR-081: The marketplace sells through B2B

- **Status:** Accepted
- **Date:** 2026-12-31
- **Plan reference:** `docs/MARKETPLACE-PLAN.md` (builds on ADR-062 and ADR-043)

## Context
Sellers already sell to businesses through B2B price lists, companies and purchase orders. Owner decision 2026-12-31: publish chosen price lists, joining open by default, one way of selling per seller, orders stay in B2B.

## Decision
- The marketplace is a first-party app (`marketplace`), private until the pilot opens.
- A seller **publishes a price list** as wholesale, private label or dropship, one list per way. Other price lists are never exposed.
- What a listing shows is **what the price list shows**: active products not hidden on the list. There is no second tick-list, because a joined buyer sees the whole list in the seller's store; hiding is done on the price list.
- **Joining creates a B2B company and contact** in the seller's store with that list, and always on a full-advance payment term. Credit is never automatic. One way per seller means B2B's one list per company is enough.
- A reseller whose GSTIN already belongs to a company of the seller must be approved by the seller and keeps that company's price list.
- Leaving or blocking sets a company the marketplace created to inactive.
- Sellers need the B2B plan, B2B switched on, verified compliance documents and Super Admin approval.

## Consequences
- Ordering, payment, dispatch and claims need no new screens in phase 1.
- A seller who wants a narrower public catalogue makes a list for it.

## Alternatives considered
- A separate marketplace order system: two places for sellers to work.
- A tick-list of products in the marketplace only: the buyer would still see everything in the seller's store.
