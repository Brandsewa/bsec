# Weekly minor and patch dependency upgrades

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `build/deps-minor-patch` (not merged yet)
- **Area:** dependencies, infra
- **Type:** ci
- **Supersedes:** none

## Summary
Takes the 31 minor and patch updates from Dependabot's #360 on current `main`, with the fix it needed to pass.

## What changed
- Package versions and lockfile, as listed in #360 (including `@orpc` 1.17.3, `vite` 8.4.0, `pg-boss` 12.40.0, `better-auth` 1.7.29).
- `infra/docker/platform.Dockerfile` and `worker.Dockerfile` install `sharp@0.35.6`, matching the app.
- Dependabot now ignores major versions of `@types/node`: the project runs Node 24 (#361 proposed 26 and was closed).

## Decisions and trade-offs
Lockfile conflicts with #375 were resolved by regenerating; the `cross-spawn` and `minimatch` patches stay.

## Verification
- `pnpm audit` clean; typecheck, lint, fast tests (serial), build, web bundle tests and docs check pass.
- Platform and worker bundles loaded alone with only `sharp` installed and stopped at the expected missing database setting.
- Database tests left to CI. Apps not clicked through in a browser; Docker images not built locally.
- Modern Web Guidance: not applicable.

## Docs updated
- [x] This record. ARCHITECTURE, ADR, DEPLOYMENT: not needed.

## Follow-ups and open questions
- None.

## Definition of done
Gate as above; no secrets or generated files in the diff.
