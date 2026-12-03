# ADR-053: Search and keyboard shortcuts in the two dashboards

- **Status:** Accepted (owner, 2026-12-03)
- **Date:** 2026-12-03
- **Plan reference:** [`ADMIN-SEARCH-MERCHANT-PLAN.md`](../ADMIN-SEARCH-MERCHANT-PLAN.md), [`ADMIN-SEARCH-SUPERADMIN-PLAN.md`](../ADMIN-SEARCH-SUPERADMIN-PLAN.md)

## Context
Merchants and platform staff need to reach any record, page or create form without walking the menus. The two
dashboards read different data under different isolation: the store API is bound by row-level security, the platform
API runs as a role that bypasses it.

## Decision
- Two separate procedures, `admin.search.global` and `platform.search.global`, each a domain service with a fixed table
  of queries per record type. There is no shared query code and no search index; PostgreSQL `ILIKE` with escaped input,
  a per-type `LIMIT` and a 2 second statement timeout.
- The server drops record types the caller may not read. The platform service has no query over shoppers, shopper
  orders, store catalog or content, so that boundary holds without row-level security.
- Both are reads sent as POST so that names, emails and phone numbers stay out of URLs and logs. They write no audit
  row, never log the query, and are rate limited per person. (A support session still audits every request.)
- The server returns ids, not URLs; each app decides where a result opens.
- Only presentation and key handling are shared (`@bs/ui/command`). Each app has one command registry that feeds its
  sidebar, palette, shortcuts and help. Commands only navigate or open a form.
- Single-character shortcuts can be switched off (WCAG 2.1.4) and never act while typing or behind a dialog.

## Consequences
A new searchable type needs a query spec, a permission or role, a result target and a real-database test. `ILIKE`
without trigram indexes will slow down on large stores; measure before adding indexes.

## Alternatives considered
- A search service or index table: more moving parts and a second place where isolation could fail, not needed at the
  current size.
- Calling the existing list endpoints from the palette: several match fewer columns, return whole rows and load more
  than needed.
