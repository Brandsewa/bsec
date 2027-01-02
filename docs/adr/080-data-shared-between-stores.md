# ADR-080: Data shared between stores (listed and two-party tables)

- **Status:** Accepted
- **Date:** 2026-12-31
- **Plan reference:** `docs/MARKETPLACE-PLAN.md` section 9 (extends ADR-002)

## Context
Every tenant table is visible to exactly one store. The marketplace needs a store to read what another store published, and needs rows that concern two stores. `app_platform` (BYPASSRLS) must not serve store requests.

## Decision
- Keep `tenant_id` as the **owner** column, so store deletion and its verification keep working unchanged.
- **Listed tables** (`marketplace_sellers`, `marketplace_listings`, `marketplace_listing_products`): the owner reads and writes; any store context may read rows that are approved or published.
- **Prices are a separate table** (`marketplace_listing_prices`). Another store reads a price only if the list is open or that store has an active membership.
- **Two-party table** (`marketplace_memberships`, `tenant_id` = seller, `reseller_tenant_id`): both read. The seller writes freely. The reseller may only create or move its own row to `requested` or `left`, or to `active` when the list is open. The database enforces this, not only the service.
- These tables use forced row-level security with their own policies, so they are not declared with `tenantTable()`. A dedicated real-database test proves each rule, including a third store.
- A store never reads another store's own tables. It reads the published snapshot. Work that must happen inside the other store (creating its B2B company) runs in a separate transaction that acts as that one store, as worker jobs already do.

## Consequences
- What is published is a copy and can be a few minutes old; a worker sweep refreshes it.
- Every new shared table needs its own policies and its own isolation test.

## Alternatives considered
- Serving the catalogue through `app_platform`: removes the database as the isolation boundary.
- `SECURITY DEFINER` functions: the same rules hidden in SQL, harder to test.
