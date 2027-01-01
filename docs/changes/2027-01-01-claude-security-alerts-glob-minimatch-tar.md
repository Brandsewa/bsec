# Security overrides for glob, minimatch and tar

- **Date:** 2027-01-01
- **Agent:** claude
- **Branch:** `fix/security-alerts-glob-minimatch-tar` (merged in #508, `e1201066`)
- **Area:** dependencies (lockfile)
- **Type:** fix
- **Supersedes:** none

## Summary
Dependabot alerts 83 to 86 (medium, runtime scope) named vulnerable versions of `glob`, `minimatch` and `tar`. The existing overrides in `pnpm-workspace.yaml` are raised to the patched versions and one is added for `tar`. Dependabot's grouped pull request (#501) would only have moved `minimatch` to 11.0.22, which is still in the affected range.

## Release note
Internal only. Dependency security update.

## What changed
- `glob` 14.0.6 to 14.0.9, `minimatch` 11.0.10 and 11.0.13 to 11.0.25, `tar` 8.1.8 to 8.1.9 (also moves `brace-expansion` 5.1.2 to 5.1.6).
- `glob` 15.0.3 and `minimatch` 5.1.9 are outside the affected ranges and unchanged.
- Files: `pnpm-workspace.yaml`, `pnpm-lock.yaml`.
- Test fix, unrelated to the dependencies but it failed this pull request: the customer cohort test in `packages/domain/test/analytics-phase2.int.test.ts` looked up "this month" in UTC while the report groups by the store month (India), so it failed from 18:30 to 24:00 UTC on the last day of any month. It now uses the same India date as the rest of the file.

## Decisions and trade-offs
Overrides rather than parent bumps, matching the earlier security fixes. Remove each line once the parent packages ship the fix.

## Verification
- Ran: `pnpm typecheck` (19 of 19 tasks), `pnpm lint` (19 of 19), `pnpm build` (6 of 6), `pnpm docs:check` ok, `pnpm turbo run test:fast` with `TURBO_CONCURRENCY=1` (18 of 18).
- Built worker and platform bundles load and stop only at the missing database setting.
- `analytics-phase2.int.test.ts` run at 18:55 UTC on 31 December: 1 failed of 12 without the fix, 12 passed with it.
- NOT verified: the other heavy database tests locally (left to CI), a running worker or platform with a database, images and deploy (only run on `main`).
- Modern Web Guidance: not applicable (no UI, CSS or browser code).

## Docs updated
- [ ] `docs/ARCHITECTURE.md`: not needed, no structure change
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Alerts 83 to 86 closed on merge; production reports `e1201066` and health checks are ok.
- Newer advisories for `glob`, `tar` and `ws` were raised at the merge and are still open (tracked separately).
- The deploy job could not read the migrate log (HTTP 400); this change has no migration.

## Definition of done
No tests added (no behaviour of ours changes). No secrets or generated files in the diff. Merge needs the owner's yes.
