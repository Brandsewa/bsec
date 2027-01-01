# Testing and the gate

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

| Layer | Command |
|---|---|
| Types, lint, build | `pnpm typecheck`, `pnpm lint`, `pnpm build` |
| Docs | `pnpm docs:check` |
| Unit | `pnpm test:fast` |
| What you changed | `pnpm test:affected` |
| Real database | `pnpm test:heavy:local`, or `pnpm --filter @bs/domain test:heavy` |
| Before a push | `pnpm gate:quick` (typecheck, lint, docs check, affected tests; run by the pre-push hook) |
| Browser | [`e2e/`](../../e2e/README.md), run in CI on pushes to `main` |

- Run database suites one package at a time.
- Behaviour you change needs a test; security behaviour needs a real-database test.
- A new `admin.*` procedure must be added to `packages/domain/test/isolation.int.test.ts`.
- Changed menu or label text? Update the browser tests in the same change.
- Report failed and skipped tests as they are.

Shared local test database and the Windows crash note: [`FAST-LOCAL-TESTS.md`](../FAST-LOCAL-TESTS.md). The gate itself: `AGENTS.md` section 4.
