# Shipping and integrations: what exists today

Read from the code on 2026-12-24 (main `ac14fc48`). Nothing here was exercised in a running app. This is the baseline for the work on `feat/shipping-and-integrations`.

## 1. Merchant settings

| Screen | What it controls | Code |
|---|---|---|
| Settings > Shipping | Zones (countries, states, default zone) and rates: flat, free above, order-value tier, weight tier; rate name, speed (standard/express), delivery days | `apps/admin/.../settings/shipping.tsx`, `orders/shipping-rates.ts`, `orders/shipping-rules.ts` |
| Settings > Markets > Shipping | Only says whether the market has rates and links to Settings > Shipping | `components/markets/market-shipping-tab.tsx` |
| Settings > Orders > Order tracking | Public `/track` page on/off, lookup by email or phone, timeline and carrier visibility, estimated delivery days, message, notify by default, carrier list with `{awb}` links | `admin/order-settings-config.ts` |
| Settings > Checkout | Shipping section title and the word shown for free | `admin/checkout-config.ts` |
| Settings > Policies | Shipping policy text (`/shipping-policy`) | `policies/service.ts` |
| Locations | Stock locations; Delhivery pickup addresses are made from them | `locations` screens |
| Product editor | Variant weight (grams), used by weight tiers and courier charges | `variants.weight_grams` |
| Discounts | Free-shipping discounts, optionally capped and limited to markets | `discounts/engine.ts` |
| Apps > Delhivery | See section 3 | |

## 2. How shipping is priced

One function, `getTenantShippingRates`, prices the cart, checkout and admin-made orders: pick the zone (state, then country, then default), drop rates that do not apply, keep the cheapest per speed. Checkout re-prices on state change (`/api/storefront/checkout/shipping-rates`) and again on the server when the order is placed. Digital-only carts skip shipping. Product structured data and agent "buying terms" read the same rules (`storefront/seo-offers.ts`, `buying-terms.ts`).

On admin orders a Delhivery quote can replace the store rate (`courier_quotes`); staff can also add a shipping adjustment and named extra charges.

## 3. Couriers and integrations

| Integration | State |
|---|---|
| **Delhivery** (ADR-067, plan `docs/DELHIVERY-PLAN.md`) | Live. Private app, Super Admin picks the stores. Per-store Test/Live switch and token, pickup addresses, pincode check, charge estimate, book, label, pickup request, cancel, tracking polled every 5 minutes, COD collected on delivery, guards on cancel/revert/delete/address change |
| **Manual shipping** | Staff type carrier and tracking number (order page, bulk "shipped" on the orders list). Behind the `fulfillment` kill switch |
| **Shiprocket** | Adapter, webhook route and database column exist; no settings screen and no booking flow. Off limits under AGENTS.md rule 14 |

Delhivery code: `packages/shipping/src/providers/delhivery.ts` (adapter), `packages/domain/src/shipping/` (account, bookings, quotes, sync, progress, guards), admin `/apps/delhivery`, label page and order card.

## 4. Shopper side

Cart estimate (pincode), checkout shipping options, free-shipping progress bar and announcement token, order pages and `/track` with per-parcel timeline, shipped and delivered emails and notifications, address correction link, returns requests (no reverse pickup).

## 5. Data

`shipping_zones`, `shipping_rates`, `fulfillments`, `fulfillment_items`, `tracking_events`, `courier_pickup_points`, `courier_bookings`, `courier_quotes`, `returns`, `return_items`, `tenant_apps` (Delhivery settings), `tenant_secrets` (tokens). Permission: `shipping.manage` for rates, `apps.manage` to connect a courier, `orders.write` to book.

## 6. Gaps and oddities found while mapping

From reading the code, not reproduced:

1. **Free-shipping threshold ignores markets.** `getFreeShippingThresholdPaise` takes the lowest threshold across all zones and markets, so the cart bar can show a number from another zone, or from a market in another currency.
2. **New stores are seeded with rates the merchant never chose** (free standard, 150 express, in `loadZones`), against AGENTS.md rule 12.
3. **Cart pincode check always says serviceable.** No courier serviceability at cart or checkout.
4. **An unused older path defaults the carrier to "Shiprocket"** (`admin.orders.createFulfillment`); no admin screen calls it.
5. **Old procedures with no screen:** `admin.shipping.update` and `admin.shipping.preview` (the older save function is still used by demo-store setup). So there is no rate tester in the admin.
6. **Delhivery, not yet confirmed on live** (`progress.md`): their PDF label, pickup request, volume-weight divisor, whether the rate includes the COD fee, barcode scan, tracking email.
7. **Not built:** live courier rates at checkout, tracking webhooks, failed-delivery actions, reverse pickups, bulk booking, COD remittance matching, Delhivery B2B, a second courier.
