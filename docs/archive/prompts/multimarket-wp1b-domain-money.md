# Prompt for Antigravity: WP-1b: domain and email money

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Replace hardcoded rupee signs and en-IN in `packages/domain` messages, emails and finance text with the money helpers, passing the order's or market's currency.

Your package is **WP-1b** in section 3 and 3A of `docs/MULTIMARKET-HANDOFF.md`.

You are building one work package of the multi-market feature for bsec (a multi-tenant commerce SaaS for Indian D2C stores). Claude built the foundation and most of the server side and verifies your work against the package's acceptance criteria before the next package starts, so "done" means "ready to verify".

Read first, in this order:
1. `AGENTS.md` (hard rules in section 2 are not negotiable; stage files by explicit path, never `git add -A`).
2. `docs/MULTIMARKET-HANDOFF.md` (what is built, the design rules, the work packages, known gaps). Your package and its acceptance criteria are in its section 3.
3. `docs/MULTIMARKET-PLAN.md` and `docs/adr/040-markets.md` (decisions already made by the owner; do not re-open them).
4. `docs/ARCHITECTURE.md`, `docs/admin-ui-standards.md` (for admin UI), `docs/changes/` (newest files).
5. Next.js and Turborepo here are newer than your training data: read `node_modules/next/dist/docs/` before writing Next code.

Ground rules for this feature:
- **Everything stays local.** Work in your own git worktree, branched from the local branch `docs/multimarket-phase0` (or from the previous package's branch if the owner says so). Commit locally. Do NOT push, open or merge a PR, or touch production, Coolify or Cloudflare. No live payment keys: sandbox and test mode only. Do not touch Shiprocket or any shipping integration (only shipping rate configuration).
- Contracts first (`packages/contracts`), then handler (`apps/web/src/server/api.ts`), then the domain service, then the UI. New `admin.*` procedures go into `packages/domain/test/isolation.int.test.ts`.
- Apps never import `@bs/db`, `drizzle-orm`, `pg`. Business logic lives in `packages/domain`.
- Money: integer minor units plus an ISO currency code. Never write a currency sign by hand (`formatMoney` from `@bs/contracts/money`, `useMoney()` in storefront client components, `Money` from `@bs/ui`).
- Migrations are expand-only. Next free migration number is 0090 (check `packages/db/migrations`). Next ADR number is 041.
- Test with a real database for anything touching tenancy, money, auth or permissions. Fast local Postgres: `docker compose -f docker-compose.test-db.yml up -d` then set `TEST_PG_ADMIN_URL=postgres://postgres:postgres@localhost:55432/postgres`; run one package at a time with `--no-file-parallelism`.
- UI changes must be run and looked at (375 px and desktop). Say plainly what you could not run. Never claim "verified" for something you did not run.

Before you say done:
- Run the gate for the packages you touched (`pnpm typecheck`, `pnpm lint`, `pnpm docs:check`, the relevant tests) and paste real counts.
- Write `docs/changes/YYYY-MM-DD-antigravity-multimarket-<slug>.md` (template: `docs/changes/TEMPLATE.md`) with the package's acceptance criteria copied in as a checklist (tick only what you verified), what you did not verify, and open questions for the owner.
- Update `docs/ARCHITECTURE.md`, the handoff doc's section 1 table, and `progress.md` "In flight" as the package requires.

Branch name: `feat/multimarket-wp1b`. Claim it with one line in `progress.md` "In flight" (local only).


## Parallel-lane rules (read before starting)

Wave 2. You own the money text in `packages/domain/src/**` outside WP-3 and WP-4 files (`orders/{discounts,manual-lifecycle,return-state-machine}.ts`, `storefront/coupons.ts`, `finance/*`, `segments`, `customers/import.ts`, `system/email-templates.ts` currency arguments). Add or update unit tests for each changed message.

Shared files take only small append-only additions. Do not edit `docs/ARCHITECTURE.md`, `progress.md`, the handoff doc or other chats' change records.
