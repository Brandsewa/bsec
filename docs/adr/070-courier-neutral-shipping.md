# ADR-070: Delhivery is one courier; shipping stays courier-neutral

- **Status:** Accepted
- **Date:** 2026-12-24
- **Plan reference:** extends ADR-008 (provider abstraction) and ADR-067 (Delhivery app)

## Context
Delhivery is the first courier app. Stores may use another courier, a shipping aggregator or their own delivery (owner, 2026-12-24). Nothing Delhivery-specific may become the way shipping works.

## Decision
- **Shared (any courier uses these):** `fulfillments`, `tracking_events`, `courier_bookings`, `courier_quotes` (both carry `provider`), the box list (`extra_boxes`; box 1 is in the row's own weight and size columns), the fulfillment state machine, the guards in `shipping/guards.ts`, and store rates (`orders/shipping-rates.ts`). Manual shipping always works without any courier.
- **Courier-specific:** the adapter in `packages/shipping/src/providers/<courier>.ts`, its settings and token, its status mapping, its limits and its label.
- **New work** must not add a Delhivery name or rule to a shared table, the order pages' data or the pricing code.
- **Before a second courier is added**, move book, cancel, pickup, rate and track behind one provider interface. Today the services (`shipping/delhivery.ts`, `bookings.ts`, `sync.ts`), the `admin.delhivery.*` contract and the admin components are still Delhivery-named; that refactor is that courier's first step, designed against two real cases.

## Consequences
- Easier: a second courier reuses bookings, boxes, tracking and guards without a data change.
- Harder: the next courier starts with a refactor, not only a new adapter.

## Alternatives considered
- Build the full interface now: one courier is not enough to design it well, and it would delay the fixes the owner needs.
