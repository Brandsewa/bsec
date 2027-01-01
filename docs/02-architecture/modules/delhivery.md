# Delhivery courier app

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 20a. Delhivery courier app (ADR-067, plan `docs/DELHIVERY-PLAN.md`)

A shipment can be up to 5 boxes (`extra_boxes` on bookings and quotes; one waybill and label each). Shipping stays courier-neutral (ADR-070). Each store switches Test or Live (ADR-067 update); separate tokens, client names and pickup addresses. Services in `packages/domain/src/shipping/` (`delhivery.ts` account, `bookings.ts` book, cancel, pickup, label, `sync.ts` polling, `progress.ts` status to order, `guards.ts` blocks cancel, revert, delete and address change while a parcel is live). Contract `admin.delhivery.*`; screens `/apps/delhivery`, `/apps/delhivery/label/$bookingId` and the card on the order page. The worker runs `courier.sync_sweep` every 5 minutes. Tokens in `tenant_secrets` (provider `delhivery`, keys `api_token`, `api_token_live`); web and worker both need `TENANT_SECRETS_KEY`.
Manual orders can use a Delhivery rate (`shipping/quotes.ts`, `quoteDelhiveryForDraft`; `courierQuoteId` on `admin.orders.estimateDraft` and `createDraft`).
