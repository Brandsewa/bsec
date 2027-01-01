# Apps and packages

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../ISSUE-LOG.md) were moved as written, not re-verified.

## 3. Repository map

pnpm workspace + Turborepo. Node `26.15`, pnpm `10.34.5`, TypeScript 6, ESLint 10, Vitest 5. Workspaces: `apps/*`, `packages/*`, `e2e`.

### Apps

| Path | Package | Stack | Purpose | DB role |
|---|---|---|---|---|
| `apps/web` | `@bs/web` | Next.js 16 (Cache Components), React 19 | Storefront, marketing and `/signup`, customer account, Store API at `/api` | `app_rw` (+ `app_saas`) |
| `apps/platform` | `@bs/platform` | Hono + oRPC, Better Auth (platform) | Platform/Super Admin API, MFA, support sessions, tenant lifecycle | `app_platform` |
| `apps/admin` | `@bs/admin` | Vite, React 19, TanStack Router (file routes), shadcn on Base UI | Store admin SPA, plus `/platform` and `/support` shells | none (HTTP only) |
| `apps/superadmin` | `@bs/superadmin` | Vite, React 19 | Platform staff SPA | none (HTTP only) |
| `apps/worker` | `@bs/worker` | Node, pg-boss | Queue consumers, schedules, `/health` | `app_rw` (+ `app_saas`) |
| `apps/mobile` | `@bs/mobile` | Capacitor 9, Android | Test APK: a shell that loads the live admin, with alerts and Google sign-in (ADR-064) | none (HTTP only) |

### Packages

| Path | Package | What it holds |
|---|---|---|
| `packages/db` | `@bs/db` | Drizzle schema (`src/schema/*`), `tenantTable()` helper, migrations (`migrations/`), role bootstrap and migrate scripts (`src/scripts`), queue registry (`src/queues.ts`) |
| `packages/domain` | `@bs/domain` | **All business logic.** Services per area (catalog, orders, returns, return-photos, return-settings, order-settings, preorders, quotes, customers, themes, saas, platform, system), `TenantContext`, `withTenant` runtime, cache tags and invalidation, job handlers (`jobs.ts`), logger |
| `packages/contracts` | `@bs/contracts` | oRPC contracts + Zod schemas: `admin.ts`, `storefront.ts`, `platform.ts`, `index.ts` (`storeContract`, `platformContract`) ; also the shared address and phone rules and data (`src/addresses/`, `src/phone.ts`, ADR-072), used by forms (`@bs/ui` `AddressFields`, `PhoneInput`; storefront `components/forms/PhoneField`) and the server |
| `packages/agent-capabilities` | `@bs/agent-capabilities` | Protocol-neutral AI capability layer (ADR-050, section 24): the capability registry (`capabilities/*`), the policy check (permission matrix AND the approving user's store permission), input validation, usage limits, output shaping, stable errors and the call log, behind one function `runCapability`. Imports `@bs/domain` only |
| `packages/mcp` | `@bs/mcp` | The MCP adapter (ADR-050, section 24): turns the capability registry into MCP tools and serves them over stateless Streamable HTTP. The only MCP-specific code; a future protocol is another adapter |
| `packages/auth` | `@bs/auth` | Better Auth configs (`staff.ts`, `platform.ts`, `customer.ts`), plus the pure permission model in `permissions.ts` (`STORE_PERMISSIONS`, `PLATFORM_ROLES`, six system roles editable per store except the owner (ADR-058); CSV export is owner/admin only, ADR-022). **Browser code imports `@bs/auth/permissions`, never the package root** (the root pulls pg and drizzle into the bundle and crashes Settings with "Buffer is not defined") |
| `packages/blocks` | `@bs/blocks` | Versioned block registry (Zod schemas + views), document validation, sanitiser, tree renderer, theme page templates, `--bs-*` theme variables |
| `packages/content-admin` | `@bs/content-admin` | Blog, menu, media and Pages screens (with the table helpers they use) shared by the store admin and the Super Admin Storefront section. Each app calls `configureContentHost` at startup with its own API client and paths (ADR-042) |
| `packages/block-editor` | `@bs/block-editor` | Puck-based visual editor config, theme settings panel, media field, preview. Lazy-loaded by the admin; never shipped to shoppers. The canvas draws the theme's header and footer around the page being edited (read-only `frame` prop, resolved through the same render data, so the store's menus show); the General (announcement bar), Header and Footer tabs in the left rail edit those blocks from any page (`onFrameChange`); the toolbar's Preview opens the Super Admin theme preview link, or the store's storefront (`previewHref`) |
| `packages/payments` | `@bs/payments` | Provider adapter (ADR-008): `cod`, `razorpay`, `mock`; secret encryption helper |
| `packages/shipping` | `@bs/shipping` | Courier adapters: `manual`, `shiprocket` (never called), `delhivery` (test and live hosts, ADR-067) |
| `packages/icons` | `@bs/icons` | Lucide icons for content (ADR-041): generated name allowlist (`@bs/icons`), server `IconSvg` (lazy table under the `browser` condition), picker catalog and search (`@bs/icons/catalog`). Regenerate with `pnpm --filter @bs/icons generate` |
| `packages/ui` | `@bs/ui` | Unified design system across Vite and Next: tokens (`styles/tokens.css`), components (primitives, forms, feedback, media), patterns (data-table, metric cards, auth shell), composed skeletons, and server-safe `deriveAccent` (`@bs/ui/server`) |
| `packages/config` | `@bs/config` | Shared tsconfig, ESLint factory `defineBsConfig` (with `bs/*` rules), esbuild bundler, Vitest config, Tailwind base |

### Everything else

| Path | Purpose |
|---|---|
| `docs/` | `ARCHITECTURE.md` (this), `PLAN.html`, `adr/`, `changes/` (change log), `runbooks/`, `audit/`, `superpowers/` (milestone plans/specs), `admin-ui-standards.md`, `BUILD-PLAN-M2-M9.md`, `AUTH-OVERHAUL-PLAN.md`, `FAST-LOCAL-TESTS.md`, `migrations.md`, `M1-BUILD-GUIDE.md`, `M8-FIXES-PROGRESS.md` |
| `infra/` | `docker/` (one Dockerfile per app + nginx confs), `coolify/RUNBOOK.md` (real UUIDs and config), `backups/`, `loadtest/` (k6 scripts), `monitoring/`, `runbooks/`, `uptime/` |
| `e2e/` | Playwright: `admin.spec.ts`, `superadmin.spec.ts` (run in CI against the ephemeral stack) |
| `scripts/` | `extract-plan.cjs`, `check-docs.mjs` (docs freshness check), `check-notion-sync.mjs` (lists change records and ADRs with no row in the Notion workspace; `pnpm notion:check -- --notion <export file>`; test: `node --test scripts/check-notion-sync.test.mjs`), `code-map.mjs` (`pnpm code:map callers|impact <name>`: callers, plus procedure to screen, queue to sender and cache-type to tag links; no index; test: `node --test scripts/code-map.test.mjs`) |
| `.github/workflows/ci.yml` | The only pipeline: gates (incl. `secret-scan`), images, staging smoke test, production deploy |
| `.github/` (other) | `dependabot.yml` (weekly updates), `CODEOWNERS`, `PULL_REQUEST_TEMPLATE.md`; `.gitleaks.toml` at the root configures the secret scan; `.claude/settings.json` denies agents reading `.env*`/keys and asks before force-push, `reset --hard`, `--no-verify` |
| `infra/docker/postgres.Dockerfile`, `postgres-entrypoint.sh`, `infra/backups/pgbackrest.conf`, `pitr-rehearsal.mjs`, `pitr-drill.ps1` | `bsec-postgres` image (postgres:18 + pgBackRest, archiving on only when `PGBACKREST_REPO1_*` are set), built by CI; point-in-time restore rehearsal (CI) and the real-repository restore drill (`pitr-drill.ps1`, run monthly on a PC). Live since 2026-11-25; backups scheduled by root cron on the VPS (Coolify databases have no scheduled tasks). Procedure: `infra/backups/PGBACKREST.md` |
| `docker-compose.yml`, `docker-compose.staging.yml`, `docker-compose.test-db.yml` | local stack, CI ephemeral stack, test database |
| `DEPLOYMENT.md` | Env vars per service, DB role table, operator tools, wildcard routing |
| `progress.md` | Milestone status board and known gaps |

Git: `main` is production (every push to `main` that passes CI **deploys**). Feature work happens on branches, often in sibling git worktrees (`bsec`, `bsec-m8fix`, `bsec-m9` next to each other under `bs-commerce-platform/`).
