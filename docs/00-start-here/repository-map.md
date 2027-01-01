# Repository map

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

A pnpm and Turborepo monorepo. The detailed version is [apps and packages](../02-architecture/components.md).

## Apps

| Path | What it is |
|---|---|
| `apps/web` | Next.js: storefront, marketing site, signup, customer account, and the Store API at `/api` |
| `apps/admin` | Merchant admin (single-page app) |
| `apps/platform` | Platform API, used only by Super Admin |
| `apps/superadmin` | Platform staff app |
| `apps/worker` | Background jobs and schedules (pg-boss) |
| `apps/mobile` | Android shell around the live admin |

## Packages

| Path | Holds |
|---|---|
| `packages/domain` | **All business logic** |
| `packages/db` | Schema, migrations, database roles, queue list |
| `packages/contracts` | API contracts and validation (oRPC, Zod) |
| `packages/auth` | Sign-in setups and the permission model |
| `packages/ui` | Design system |
| `packages/blocks`, `block-editor`, `content-admin`, `icons` | Page blocks, visual editor, shared content screens, icons |
| `packages/payments`, `shipping` | Payment and courier adapters |
| `packages/agent-capabilities`, `mcp` | AI access |
| `packages/config` | Shared TypeScript, lint, build and test settings |

Also: `infra/` (Docker, Coolify, backups, runbooks), `e2e/` (browser tests), `scripts/`, `themes/`, `docs/`.

## Where to look for a job

| Job | Start at |
|---|---|
| Checkout | `packages/domain/src/orders/checkout.ts`; the page is `apps/web/src/app/checkout/` |
| A merchant admin action | contract in `packages/contracts/src/admin.ts`, handler in `apps/web/src/server/api.ts`, service in `packages/domain/src/` |
| A Super Admin action | `packages/contracts/src/platform.ts`, `apps/platform/src/app.ts` |
| A background job | `packages/db/src/queues.ts`, `packages/domain/src/jobs.ts` |
| A table | `packages/db/src/schema/`, then a new migration |

Only `packages/db` and `packages/domain` may touch the database.
