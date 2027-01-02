# Bookings app

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 30. Bookings app (ADR-073, plan `docs/BOOKINGS-PLAN.md`)

First-party app: online classes attached to products. **Data** (`packages/db/src/schema/bookings.ts`): `booking_classes`, `class_sessions` (`taken` changes only by guarded updates), `class_bookings` (held, confirmed, cancelled). **Code** (`packages/domain/src/bookings/`): `places.ts` (take, release, confirm; used by cart, checkout, held orders, cancel and refund), `sessions.ts` (weekly dates 90 days ahead), `customer.ts`, `admin.ts`, `sweep.ts` (the minute job), `ics.ts`. The chosen dates travel on the cart line's `properties.booking`; `orders/checkout.ts` takes the places inside the order transaction. **Surfaces:** `admin.bookings.*`, `GET/POST /api/storefront/bookings`, `/account/bookings`, admin `/apps/bookings`.
