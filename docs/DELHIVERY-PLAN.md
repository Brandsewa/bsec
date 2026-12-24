# Delhivery courier app: research and plan

- **Status:** Phases 1 to 3 merged (#469); a per-store Test/Live switch added after it (owner, 2026-12-22, ADR-067 update). Where this plan says test only, that decision replaces it. Run section 7 before relying on either. Phase 4 not started.
- **Date:** 2026-12-22
- **Test mode limit:** only `staging-express.delhivery.com` and test tokens. The live option in the designs below is not offered, and the Phase 2 and 3 pilot and public roll-out wait for a new owner decision to go live.

## 1. What the merchant gets

1. Installs "Delhivery" from Apps, pastes their own Delhivery API token, tests the connection.
2. Registers a pickup address (a Delhivery "warehouse") from a store location.
3. On an order: checks the pincode, sees the estimated charge, books the parcel, gets the tracking number (AWB), prints a label, requests a pickup, or cancels.
4. Tracking updates by itself. The shopper sees it on the account order page and `/track`.

Freight is billed by Delhivery to the merchant's own account. bsec never holds that money.

## 2. What we already have

| Piece | Where | Reuse |
|---|---|---|
| Apps framework (install per store, Super Admin marketplace, private rollout) | ADR-043, `packages/domain/src/apps/` | The app itself. Private visibility gives a pilot |
| Provider interface | `packages/shipping/src/types.ts` | Add `DelhiveryProvider`; extend for connection test, pickup address, pickup request |
| Fulfillments, items, tracking events | `packages/db/src/schema/shipping.ts` | Keep |
| Fulfillment state machine | `orders/fulfillment-state-machine.ts` | Keep; all status changes go through it |
| Shopper tracking view | `customers/orders.ts`, `/track`, account order page | Already renders shipments and scans |
| Encrypted per-store secrets | `tenant_secrets` | Token and webhook header secret |
| Manual "ship items" | `orders/manual-lifecycle.ts` | Stays as the fallback |

The Shiprocket code is not a template to copy. It is never wired to booking, and three habits in it must not be repeated:

- `getTenantPaymentSecrets` falls back to platform environment variables, so one account could serve any store. Courier credentials get **no fallback**.
- Its webhook path moves only the fulfillment. It does not move the order or record cash on delivery as collected.
- It treats any status containing "delivered" as delivered, which also matches return statuses.

## 3. What Delhivery offers

Source: [Delhivery's public API reference](https://delhivery-express-api-doc.readme.io/reference/7-steps-of-integration), read 2026-12-22. Hosts: `staging-express.delhivery.com` (test), `track.delhivery.com` (live). Auth: `Authorization: Token <token>`.

| Capability | Endpoint | Notes |
|---|---|---|
| Pincode serviceability | `GET /c/api/pin-codes/json/?filter_codes=` | Prepaid, COD, pickup flags. One pincode per call. Empty list = not served |
| Charge estimate | `GET /api/kinko/v1/invoice/charges/.json` | `md` (E/S), `cgm` grams, `o_pin`, `d_pin`, `ss`. Approximate. **40 per minute per IP** |
| Reserve tracking numbers | `GET /waybill/api/fetch/json/`, `/bulk/json/` | Bulk: up to 10,000 per call |
| Pickup address | `POST /api/backend/clientwarehouse/create/`, `/edit/` | Name is case-sensitive |
| Book parcel | `POST /api/cmu/create.json` | Body is `format=json&data=...`. Characters `& # % ; \` break it. Weight in grams |
| Edit / cancel | `POST /api/p/edit` (`cancellation: "true"`) | Only before delivery or return |
| Label | `GET /api/p/packing_slip?wbns=` | Returns data, not a PDF. We render it, with a Code 128 barcode |
| Pickup request | `POST /fm/request/new/` | One open request per pickup address |
| Tracking (pull) | `GET /api/v1/packages/json/?waybill=` | Up to 30 numbers. **750 per 5 minutes per IP** |
| Tracking (push) | Webhook | Delhivery sets it up per client, by request, in 5 to 6 working days. No signature, only a header we choose |
| Failed delivery actions | `POST /api/p/update` | Re-attempt, defer, edit details |
| Reverse pickup | Same booking call, `payment_mode: Pickup` | For returns |

Business rules: e-waybill above ₹50,000; seller GSTIN and HSN are listed as mandatory; a prepaid account needs at least ₹500 wallet balance to book.

**Not confirmed** (check in the test environment or with Delhivery):

- The current portal (`one.delhivery.com/developer-portal`) is behind login and did not load. A third-party listing shows a newer "Delhivery One" API on a different host. Confirm which API a new account gets.
- Dimension units, pickup request field names, rate limits of the other calls, the response shape of the charge estimate (the docs contradict themselves).
- The delivery-time (TAT) API was not found.
- Token: one Delhivery page says the account manager issues it, another says the merchant generates it under Settings > API Setup.

## 4. Design

### 4.1 Where things live

- App key `delhivery` in `APP_MANIFESTS`. Non-secret settings in `tenant_apps.settings`: environment (test/live), client name, shipping mode, default package size.
- Secrets in `tenant_secrets` (provider `delhivery`), write-only, shown as set or not set.
- Adapter in `packages/shipping`; logic in `packages/domain`; contracts first; admin screens under `/apps/delhivery` plus a card on the order page. Permissions: `apps.manage` to connect, `orders.write` to book and cancel.

### 4.2 Data (additive migrations only, all `tenantTable()` with forced RLS)

- `courier_pickup_points`: store location to exact Delhivery warehouse name.
- `courier_bookings`: order, fulfillment, provider, status (`booking`, `booked`, `failed`, `unknown`, `cancelling`, `cancelled`), our reference (unique), AWB, items, weight, size, COD amount, estimated charge, courier status, next poll time, last error.
- `tracking_events`: add a unique key per courier scan so polling and webhooks never duplicate.

### 4.3 Booking without double shipments

1. Lock the order, check remaining quantities, write a `booking` row. A second click is refused.
2. Reserve a tracking number and save it.
3. Call Delhivery outside any database transaction.
4. Success: create the fulfillment at `label_created`. Do **not** walk it to `in_transit` as the manual flow does.
5. Timeout or unclear reply: mark `unknown`, then look the tracking number up before any retry. Never retry blindly; it can create two parcels and two charges.

COD amount is computed on the server from what is still owed. In the first release a COD order ships as one parcel.

### 4.4 Tracking

Polling is the main route; the webhook is an optional speed-up, because each merchant has to request it from Delhivery.

- A pg-boss sweep polls due parcels, grouped by store, 30 per call: out for delivery often, in transit every few hours, stopping at a final state.
- One platform-wide limiter, because Delhivery counts by IP and all stores share ours.
- The webhook has a per-store address and secret header. It only triggers a pull, so a forged call cannot change an order.

| Delhivery (type, status) | Our fulfillment |
|---|---|
| UD Manifested, UD Not Picked | `label_created` |
| UD In Transit, UD Pending | `in_transit` |
| UD Dispatched | `out_for_delivery` |
| DL Delivered | `delivered` |
| RT (any) | `rto` |
| DL RTO | `rto_delivered` |
| Anything else | scan stored, no change |

Rules: walk missing steps in order; never move backwards; "delivered" goes through the same domain path as the staff "Mark delivered" (order status and COD collection); send the shipping email once; store scan fields only, not the raw reply, which contains the shopper's details.

### 4.5 Existing actions that must learn about live bookings

Without these, a parcel can be collected for an order the store thinks is cancelled.

- Cancel order: cancel at Delhivery first, or block.
- Revert order status (ADR-054): it cancels shipments locally today; block while a booking is live.
- Delete or archive order: block while a booking is live.
- Address change by the shopper: already blocked once a shipment exists; confirm it covers bookings in progress.
- Uninstall app, or Super Admin suspends it: stop new bookings, keep tracking parcels already moving, warn first.

### 4.6 Security

- Fixed test and live hosts in code. Merchants never enter a URL.
- Token in the header only, never in a query string (some Delhivery examples do that), and scrubbed from logs and Sentry.
- Timeouts on every call; plain error messages to merchants.
- Audit log for connect, book, cancel.
- Delhivery receives shopper name, phone and address under the merchant's own account: update the privacy and subprocessor documents.
- Real-database tests for tenant isolation of every new table and procedure.

## 5. Phases

| Phase | Scope | Done when |
|---|---|---|
| 0. Access and proof | Owner gets a test token; script the calls against staging; save redacted sample replies as test fixtures | Every "not confirmed" item in section 3 has an answer; ADR-067 written |
| 1. Connect | App, settings, token, connection test, pickup address, pincode check | A pilot store connects; token never readable back; isolation tests pass |
| 2. Book | Estimate, book, label, pickup request, cancel, the guards in 4.5 | Double click and timeout tests produce one parcel; cancel reaches Delhivery |
| 3. Track | Polling, status mapping, shopper view, emails, COD on delivery, RTO | A test parcel goes to delivered with no staff action; returns map correctly |
| 4. Later | Webhook, live rates or delivery check at checkout, failed-delivery actions, reverse pickup for returns, bulk booking, COD remittance matching | Planned separately |

Roll out with the app set to private for one pilot store, then public. Manual shipping keeps working throughout.

**Why live rates at checkout are in Phase 4:** the estimate limit is 40 per minute for all stores together, the figure is approximate, it is the merchant's cost rather than the price to charge, and checkout totals must be recomputed on the server. It needs cached quotes, a fallback to the store's own rates and a markup rule.

## 6. Owner decisions and actions

1. Done: Delhivery allowed in test mode only (rule 14).
2. Get a Delhivery account with a test token and registered client name. Put the token in a local env file or password manager, never in chat.
3. Ask Delhivery: which API for new accounts; is there a platform or partner arrangement for a SaaS connecting many merchants; can the per-IP limits be raised; can merchants self-serve tokens and webhooks.
4. Confirm live rates at checkout can wait.
5. Is the app free (apps are free today, ADR-043)?

## 7. First run with a real token

For a first live run: ask Delhivery what a cancelled booking costs and whether our label is accepted, send one small order to yourself, check it in Delhivery's dashboard, cancel before requesting a pickup, and check the wallet.

Everything was built from the public API pages and tested against a stand-in. With the token, check in this order and fix what differs:

1. Test connection (pincode reply, tracking number reply).
2. Add a pickup address (registration fields).
3. Check charge (reply shape; the docs contradict themselves).
4. Book a parcel: body format, required GST fields, size units, success and refusal replies. Also whether the same tracking number is refused twice.
5. Request a pickup (field names are guesses).
6. Cancel, then tracking (URL, reply shape, status names, the status after cancellation).
7. Ask Delhivery whether our label has every field they require.

Differences from the design in section 4: the usual parcel size and client name are app settings; uninstalling the app keeps tracking parcels already booked and does not warn first.

## 9. Multiple boxes, pickup and label (2026-12-24)

- Up to 5 boxes per shipment (`extraBoxes`). Sent as Delhivery MPS: one waybill per box, `shipment_type`, `master_id`, `mps_children`, `mps_amount`; cash on delivery only on the master box. Their public reference confirms MPS and a waybill per box but **does not publish these field names**: confirm on a first live multi-box booking (prepaid).
- The rate is one call with the summed chargeable weight. Not confirmed that Delhivery bills MPS this way.
- One pickup request counts and marks every booked box waiting at that address. Delhivery refuses pickups when the merchant's wallet is under their minimum (seen live: 500); we cannot bypass it.
- The label is always drawn by us; Delhivery's PDF option (undocumented) stretched logos and was removed.
- Courier-neutral rule: ADR-070.

## 8. After the first live test (2026-12-22)

Status at end of day: live (#469, #470, #472). The owner reports most features working and is still testing; open items are listed in `progress.md`.

Booking and labels worked live. Built next: Delhivery rate on manual orders, A6 label, booking and order-card redesign, pickup slots, full tracking history, and two fixes (ADR-067). Still to confirm on a live order: whether their PDF label option works, the volume-weight divisor, whether the rate includes the COD fee, and that a pickup request is accepted. B2B needs Delhivery's API documents.
