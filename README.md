# Bs Commerce platform (bsec)

Multi-tenant commerce platform for Indian direct-to-consumer stores, live at bcom.si. Many stores share one codebase and one Postgres database, walled off by row-level security.

**Start here:** [`docs/README.md`](docs/README.md). New to the project: [onboarding](docs/00-start-here/onboarding.md). Coding agents and people changing code: [`AGENTS.md`](AGENTS.md) is binding.

## Layout

| Path | What it is |
|---|---|
| `apps/web` | Storefront, marketing, signup, customer account, Store API |
| `apps/admin` | Merchant admin |
| `apps/platform`, `apps/superadmin` | Platform API and platform staff app |
| `apps/worker` | Background jobs |
| `apps/mobile` | Android shell for the admin |
| `packages/` | Business logic (`domain`), database, contracts, auth, design system, blocks, payments, shipping, AI access, config |
| `infra/` | Docker, Coolify, backups, runbooks |

Full map: [repository map](docs/00-start-here/repository-map.md).

## Quick start

Node 26.15, pnpm 10.34.5, Docker.

```bash
pnpm install
docker compose up --build
```

That starts the stack without sign-in. For a working sign-in and hot reload see [local development](docs/00-start-here/local-development.md).

```bash
pnpm gate:quick    # run before every push
```

## Ship

A merge to `main` that passes CI **deploys to production**. See [`DEPLOYMENT.md`](DEPLOYMENT.md).

## More

[What exists](docs/01-product/feature-register.md) · [Changelog](CHANGELOG.md) · [Status and known gaps](progress.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md) · [Licence](LICENSE)

The original product plan, [`docs/PLAN.html`](docs/PLAN.html), is history; where it differs from the code or a decision record, they win.
