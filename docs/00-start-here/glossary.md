# Glossary

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

| Term | Meaning |
|---|---|
| Tenant, store | One merchant's shop. A row in `tenants`, not a server. Every store table carries `tenant_id` |
| RLS | Postgres row-level security: the wall between stores |
| `withTenant` | Runs a database transaction for one store so RLS applies |
| Shopper, merchant, platform staff | The store's customer; the store owner or staff; Brand Sewa operators |
| Super Admin | The platform staff app |
| Support session | Time-limited staff access to a store's admin, which the merchant approves |
| Domain service | Business logic in `packages/domain` |
| Block, theme, template | A page building piece; a look a store can install; a platform-authored starting point |
| App | A feature a store switches on under Apps (bookings, lookbook, supplier apps, courier) |
| Market | A country or region with its own currency, prices and shipping (multi-market) |
| Plan, quota tier | What a store pays for; the limits attached (XS, S, M, L) |
| Transactional outbox | A job is saved in the same transaction as the change and run after it (pg-boss) |
| COD | Cash on delivery |
| B2B, price list | Trade ordering; the prices a trade buyer sees |
| MCP, AI access | How AI apps such as Claude connect to a store |
| ADR | Architecture decision record, in `docs/adr/` |
| Change record | One file per change in `docs/changes/` |
| The gate | The checks that must pass before a push (`AGENTS.md` section 4) |
| Coolify | The self-hosted service that runs the production containers |
