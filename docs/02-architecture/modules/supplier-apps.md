# Supplier apps

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 20b. Supplier apps (ADR-078, plan `docs/SUPPLIER-APPS-PLAN.md`)

Supliful and Roastify, private apps on one base: `packages/domain/src/suppliers` (adapters `supliful.ts`, `roastify.ts`; `catalog.ts` import and sync; `orders.ts` sending, tracking, cancellation; `sweep.ts`). Admin pages `/apps/supliful`, `/apps/roastify`; `admin.suppliers.*`. Keys per store in `tenant_secrets`. Orders are found by the sweep, not by payment hooks; only paid orders go by themselves; test orders never create a shipment.
