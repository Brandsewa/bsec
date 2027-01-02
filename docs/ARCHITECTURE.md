# bsec architecture map

> **Living document.** The index to how bsec is built. Read this, then only the page for your area. Rules for changing code are in [`AGENTS.md`](../AGENTS.md); what changed is in [`changes/`](changes/README.md).

**In one paragraph:** a multi-tenant commerce platform. A store is a row of data. Next.js serves storefronts and the Store API, separate apps serve merchants and platform staff, a worker runs jobs, and one PostgreSQL database keeps stores apart with row-level security.

## 0. How to use and maintain this document
**Reading it.** Each section below links to its page. Every section names the real file paths so you can open the source next.

**Keeping it current.** A change is not done until the docs match (Definition of Done, `AGENTS.md` section 7). Update this file in the **same commit** when you:

| You changed | Update |
|---|---|
| An app or package | `02-architecture/components.md` (and `containers.md` if it runs) |
| A migration or table | `02-architecture/data-model.md` |
| An oRPC procedure, REST route or page | `02-architecture/api.md`, `user-interfaces.md` |
| A block type or theme page | `02-architecture/blocks-and-themes.md` |
| A queue, job or schedule | `02-architecture/jobs-and-caching.md` |
| A permission, role or sign-in flow | `02-architecture/auth-and-permissions.md` |
| An env var or deploy step | section 14 below and `DEPLOYMENT.md` |
| A test layer or gate | section 15 below |
| An architectural decision | write an ADR |
| A module | `02-architecture/modules/` |
| A service, data store, backup, monitor or CI stage | [`SYSTEM-DIAGRAM.md`](SYSTEM-DIAGRAM.md) |

`pnpm docs:check` (also run in CI) fails if an app/package, ADR or migration exists on disk but is missing from the docs.

**What this file is not.** It is not a changelog (use `docs/changes/`), not the roadmap (`progress.md`), not the product plan (`docs/PLAN.html`), and not a place for secrets.

## 1. What bsec is

See [system-context](02-architecture/system-context.md).

## 2. System at a glance

See [containers](02-architecture/containers.md).

## 3. Repository map

See [components](02-architecture/components.md).

## 4. Runtime topology, roles and deploy

See [containers](02-architecture/containers.md).

## 5. Request and data flows

See [request-flows](02-architecture/request-flows.md).

## 6. Tenancy and security model

See [tenancy-and-security](02-architecture/tenancy-and-security.md).

## 7. Data model

See [data-model](02-architecture/data-model.md).

## 8. API surface

See [api](02-architecture/api.md).

## 9. UI route maps

See [user-interfaces](02-architecture/user-interfaces.md).

## 10. Blocks and themes

See [blocks-and-themes](02-architecture/blocks-and-themes.md). Also the [storefront update notes](02-architecture/blocks-and-themes.md).

## 11. Jobs and queues

See [jobs-and-caching](02-architecture/jobs-and-caching.md).

## 12. Auth and permissions

See [auth-and-permissions](02-architecture/auth-and-permissions.md).

## 13. Caching

See [jobs-and-caching](02-architecture/jobs-and-caching.md).

## 14. Configuration

Full per-service env var list, with what breaks when each is missing: **`DEPLOYMENT.md`**. Example local values: `.env.example`. No new env vars for markets. Operational notes in `DEPLOYMENT.md` (PayPal webhooks, Cloudflare visitor-country header). Key groups: DB URLs per role, `PREVIEW_BASE_URL` (theme preview links), `BETTER_AUTH_URL`/`BETTER_AUTH_SECRET` (web and platform use *different* secrets), `TENANT_SECRETS_KEY`, R2 (`R2_*`, `R2_PUBLIC_URL`, optional `CDN_BASE_URL` for Media grid thumbnails), Turnstile, Cloudflare custom-domain keys, Razorpay platform billing keys, `PLATFORM_DOMAIN`/`ADMIN_HOST`/`MARKETING_HOST`, `INDEXNOW_ENABLED` (optional; `true` turns on IndexNow notifications, leave unset on staging and local), `INDEXNOW_ENDPOINT` (optional override), `SUPERADMIN_ORIGINS`, Sentry DSN. Never commit `.env*` (only `.env.example`).

## 15. Testing and quality gates

| Layer | Command | Notes |
|---|---|---|
| Typecheck | `pnpm typecheck` | per package `tsc` |
| Lint | `pnpm lint` | includes `bs/*` rules (e.g. `bs/no-service-call-in-tx`) and DB import ban |
| Build | `pnpm build` | turbo; web, admin, superadmin, platform, worker, db |
| Unit | `pnpm test:fast` | excludes `*.int.test.ts` |
| Affected | `pnpm test:affected` | runs fast tests affected against `origin/main` (or `--heavy` for int tests) |
| Quick Gate | `pnpm gate:quick` | typecheck + lint + docs:check + test:affected |
| Fast Local Heavy | `pnpm test:heavy:local` | in-memory shared Postgres container (`docker-compose.test-db.yml`) |
| Integration | `pnpm test:heavy` | real Postgres 18 via Testcontainers or `TEST_DATABASE_URL_SUPERUSER`; needs Docker |
| Browser e2e | `e2e/` (Playwright) | runs in CI against the ephemeral stack |
| Docs | `pnpm docs:check` | structure vs docs (this file, ADR index, change fragments) |

Run integration and package suites **one package at a time** (`pnpm --filter @bs/domain test:heavy`); running them in parallel against one database causes collision and timeout flakes. Platform suites need `--no-file-parallelism`. See `docs/FAST-LOCAL-TESTS.md`. Test counts drift; read them from CI, not from docs.

Guard tests worth knowing: isolation suites (tenant leakage), `audit-coverage` (every platform mutation audited), `perf-budget` (web), launch-theme JSON must match `launch-template.ts`.

Web-platform changes (HTML, CSS, browser JavaScript, UI components) also follow the Modern Web Guidance workflow in `AGENTS.md` section 3a: guides looked up before building, existing primitives reused, `npx -y modern-web-guidance@latest legacy-scan <folder> --json` clear before the PR, and storefront pages that add a third-party resource checked for CSP violations in a production build.

## 16. Decisions (ADRs)

Index and statuses: [`adr/README.md`](adr/README.md). A new architectural decision needs an ADR **before** the code.

## 17. Known gaps in this documentation and the repo

Gaps and errors are kept in one place: the [issue log](ISSUE-LOG.md).

## 18. Glossary

See the [glossary](00-start-here/glossary.md).

## 19. Multi-market stores (ADR-040, plan `docs/MULTIMARKET-PLAN.md`, hand-off `docs/MULTIMARKET-HANDOFF.md`)

See [markets](02-architecture/modules/markets.md).

## 20. Apps framework and State Pricing (ADR-043, ADR-044, plan `docs/STATE-PRICING-PLAN.md`)

See [apps-and-state-pricing](02-architecture/modules/apps-and-state-pricing.md).

## 20a. Delhivery courier app (ADR-067, plan `docs/DELHIVERY-PLAN.md`)

See [delhivery](02-architecture/modules/delhivery.md).

## 20b. Supplier apps (ADR-078, plan `docs/SUPPLIER-APPS-PLAN.md`)

See [supplier-apps](02-architecture/modules/supplier-apps.md).

## 20c. Lookbook app (ADR-079)

See [lookbook](02-architecture/modules/lookbook.md).

## 21. Bulk editor for products, categories and collections (plan `docs/BULK-EDITOR-PLAN.md`)

See [bulk-editor](02-architecture/modules/bulk-editor.md).

## 22. Discounts and offers (ADR-045, plan `docs/DISCOUNTS-PLAN.md`)

See [discounts](02-architecture/modules/discounts.md).

## 23. Merchant analytics (ADR-047, plan `docs/ANALYTICS-PLAN.md`)

See [analytics](02-architecture/modules/analytics.md).

## 24. AI access over MCP (ADR-050, plan `docs/MCP-PLAN.md`)

See [ai-access](02-architecture/modules/ai-access.md).

## 25. Dashboard search and keyboard shortcuts (ADR-053)

See [search](02-architecture/modules/search.md).

## 26. Wishlist (ADR-059, plan `docs/WISHLIST-PLAN.md`)

See [wishlist](02-architecture/modules/wishlist.md).

## 27. Digital products (ADR-060, plan `docs/DIGITAL-PRODUCTS-PLAN.md`)

See [digital-products](02-architecture/modules/digital-products.md).

## 28. Order IDs, back-dating, costs and delete (ADR-061)

See [orders-and-billing](02-architecture/modules/orders-and-billing.md).

## 29. B2B ordering (ADR-062)

See [b2b](02-architecture/modules/b2b.md).

## 30. Bookings app (ADR-073, plan `docs/BOOKINGS-PLAN.md`)

See [bookings](02-architecture/modules/bookings.md).

## 31. Marketplace between stores (ADR-080, ADR-081, plan `docs/MARKETPLACE-PLAN.md`)

See [marketplace](02-architecture/modules/marketplace.md).

## Product bulk export and import

See [product-bulk-io](02-architecture/modules/product-bulk-io.md).
