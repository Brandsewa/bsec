# Containers and deployment

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../ISSUE-LOG.md) were moved as written, not re-verified.

## Containers (C4 level 2)

```mermaid
flowchart TB
  edge[Cloudflare] --> proxy[Coolify and Traefik on one server]
  proxy --> web[web: storefront and Store API]
  proxy --> admin[admin: static app]
  proxy --> superadmin[superadmin: static app]
  proxy --> platform[platform: Platform API]
  admin -. browser calls .-> web
  superadmin -. browser calls .-> platform
  web -->|app_rw, app_saas| db[(PostgreSQL 18 with pg-boss)]
  worker[worker: jobs] -->|app_rw, app_saas| db
  platform -->|app_platform, bypasses RLS| db
  migrate[migrate: one shot] -->|app_owner| db
  web --> r2[(R2 storage)]
  worker --> r2
```

## 2. System at a glance

> A fuller picture (edge, backups, monitoring, CI/CD, languages) is in [`SYSTEM-DIAGRAM.md`](../SYSTEM-DIAGRAM.md). Keep it in step with this section.

```
                       Cloudflare (DNS, TLS, R2 media.bcom.si, Turnstile)
                                          |
                                  Coolify / Traefik (single VPS)
        +--------------+----------------+----------------+----------------+
        |              |                |                |                |
   bsec-web       bsec-platform    bsec-worker      bsec-admin     bsec-superadmin
   Next.js 16     Hono + oRPC      pg-boss          nginx + SPA    nginx + SPA
   :3000          :4000            consumers :4100  :8080          :8081
   app_rw (+saas) app_platform     app_rw (+saas)   (no DB)        (no DB)
        |              |                |
        +------+-------+----------------+
               v
        PostgreSQL 18  (RLS on every tenant table; pg-boss schema `pgboss`)
               ^
        bsec-migrate (one-shot before each deploy, app_owner)
```

- **bsec-web** serves the storefront (server-rendered, Cache Components), the marketing/signup pages, the customer account, and the **Store API** (oRPC at `/api/rpc`, REST-ish routes under `/api/storefront`, Better Auth at `/api/auth`, webhooks at `/api/webhooks`).
- **bsec-admin** is a static SPA that talks to the Store API on `<root>` with cookies shared across `.bcom.si` (ADR-014 admin auth).
- **bsec-platform** is the only service holding `BYPASSRLS` credentials. The Super Admin SPA talks to it. Its session cookie is host-only.
- **bsec-worker** runs side effects (email, reservation expiry, sweeps) after a business transaction commits, via pg-boss (transactional outbox, ADR-006).
- There is **no staging server**: CI starts an ephemeral compose stack from the freshly built images, smoke-tests it, tears it down, then deploys production.

## 4. Runtime topology, roles and deploy

### Database roles (ADR-002; `packages/db/src/sql/roles.ts`, `saas-grants.ts`)

| Role | Used by | Capability |
|---|---|---|
| `app_owner` | `bsec-migrate` only | Owns all tables, runs migrations. Never used at runtime |
| `app_rw` | web, worker | DML only, `NOBYPASSRLS`. Subject to RLS |
| `app_saas` | web, worker (second pool, optional) | Member of `app_rw` + write on a few platform-owned tables, for signup, billing webhook and trial sweep only. Disabled when `DATABASE_URL_SAAS` is unset |
| `app_platform` | platform only | DML only, **`BYPASSRLS`** |

### CI/CD (`.github/workflows/ci.yml`)

```
PR or push -> check-fast (typecheck, lint, build, test:fast; Turborepo cache kept in .turbo)
             + check-heavy-shard x3 (domain 1/2, domain 2/2, db+platform+web; each its own Postgres 18),
               rolled up by check-heavy "heavy integration tests (real postgres)" (stable required-check name)
             + secret-scan (Gitleaks CLI over full history, config .gitleaks.toml)
push to main -> images (web, platform, worker, admin, superadmin, migrate -> ghcr.io/brandsewa/bsec-*, sha tag only,
                runs alongside the checks, registry layer cache bsec-cache:<app>)
             -> staging-smoke-test (needs images + all checks; ephemeral compose, /health checks, Playwright e2e)
             -> promote-images (copies :sha to the :main tag Coolify pulls)
             -> deploy production (Coolify: run bsec-migrate, then deploy the app UUIDs; .github/scripts/coolify-deploy.sh)
             -> deploy production retry (only when the first runner could not reach Coolify at all)
```

Runs on GitHub-hosted `ubuntu-24.04` runners (the repository is public, so minutes are free). Tests in CI are serial by design: `turbo run test:fast -- --no-file-parallelism` and `turbo run test:heavy --concurrency=1 -- --no-file-parallelism`, because the platform and db suites share one Postgres. The `ci-<ref>` concurrency group cancels an in-progress run when a newer one starts, so never merge a second PR while a `main` run is deploying. The e2e suite (`e2e/`) runs only in the smoke-test job on pushes to `main`; update its selectors whenever sidebar, menu or label text changes. A new `admin.*` procedure must also be mapped in `packages/domain/test/isolation.int.test.ts` or the heavy job fails. Repository settings: secret scanning and push protection on, private vulnerability reporting on, Dependabot security updates on, workflow runs from outside contributors need approval. Server firewall (Hostinger): only 22, 80, 443 open (`infra/coolify/RUNBOOK.md` section 9).

Gotcha that already bit once: a new Coolify app must also be added to `APP_UUIDS` in `ci.yml`, or its image is built but never redeployed (Super Admin, 2026-10-01). Coolify UUIDs and the resource table live in `infra/coolify/RUNBOOK.md`.

### Local development

`docker compose up --build` runs everything; or `docker compose up -d postgres migrate` and run apps with `pnpm --filter @bs/web dev` (3000), `@bs/admin dev` (5173), `@bs/superadmin dev` (5174), `@bs/platform dev` (4000), `@bs/worker dev`. See `README.md`.
