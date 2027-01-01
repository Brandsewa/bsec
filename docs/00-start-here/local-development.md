# Local development

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

Checked against `package.json`, `docker-compose.yml` and the Vite configs. The commands were **not run end to end** while writing this page.

**Need:** Node 26.15, pnpm 10.34.5, Docker.

```bash
pnpm install          # also installs the pre-push hook
```

## Run the whole stack

```bash
docker compose up --build
```

Web http://localhost:3000, Platform API http://localhost:4000, worker health http://localhost:4100/health, admin http://localhost:8080, Postgres 5432.

**Limits of this stack (finding F9):** it sets no `BETTER_AUTH_*` values, so sign-in answers "not configured", and it has no Super Admin. Use it to see that things build and start.

## Run with sign-in and hot reload

```bash
docker compose up -d postgres migrate
pnpm --filter @bs/web dev         # 3000
pnpm --filter @bs/admin dev       # 5173
pnpm --filter @bs/platform dev    # 4000
pnpm --filter @bs/superadmin dev  # 5174
pnpm --filter @bs/worker dev
```

Each server process needs its variables exported in its own shell: the database URL for its role, and `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` for web and platform. Names are in [`.env.example`](../../.env.example) and [`DEPLOYMENT.md`](../../DEPLOYMENT.md); local database passwords are the defaults in `docker-compose.yml`. The first logins and sample data come from the operator tools in `DEPLOYMENT.md` (create staff, create owner, demo store).

## The default test install on the owner's machine (owner decision 2026-12-24)

On the owner's machine, use this install for local testing whenever one is needed; do not build a second one.

- Docker Desktop runs on the **WSL 2** engine. Do not switch it to Docker VMM (it repeatedly failed to start there), and never reset, purge or delete Docker data without the owner's yes.
- The script is outside the repo, beside the checkout: `..\bsec-local-notes\local.ps1` with `start`, `stop`, `status` or `update` (pulls `main`, migrates, rebuilds, restarts). Run it with `powershell -ExecutionPolicy Bypass -File`.
- Database: compose project `bsec-dev`. Logins and ports are in the gitignored `.env.dev` (`DEV_*`). Here the merchant admin is on **5180** and Super Admin on 5174.
- Stores: `demo` (the merchant's own, empty at seed) and `demo-store` (sample data). After a reseed, `demo-store` needs its `domains`, `store_status` and market rows added by hand.
- "Keep it up to date with live" means code and schema. Do not copy production data into it (section 9).
- `next dev` appends a generated block to `apps/web/AGENTS.md`; restore the file, do not commit the block.

## Tests

```bash
pnpm gate:quick          # typecheck, lint, docs check, affected tests
pnpm test:affected       # tests for what you changed
pnpm test:heavy:local    # real-database tests on one shared local Postgres
```

Details and the Windows crash note: [`FAST-LOCAL-TESTS.md`](../FAST-LOCAL-TESTS.md). Browser tests: [`e2e/README.md`](../../e2e/README.md).
