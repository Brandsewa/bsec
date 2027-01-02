# Security override for tar 8.2.2 (alert 95) and PR #512 close-out (BUILD-19)

- **Date:** 2027-01-01
- **Agent:** antigravity
- **Branch:** `fix/tar-8-2-2-and-close-512` (merged in #514, 83c3995e)
- **Area:** dependencies (lockfile), docs
- **Type:** fix
- **Supersedes:** none

## Summary
Dependabot alert 95 (low, runtime scope) flagged `tar >= 8.2.0, <= 8.2.1` (fixed in `8.2.2`, Windows `extract()` advisory) after PR #512 merged. This raises the `tar` override in `pnpm-workspace.yaml` to `8.2.2`, regenerates `pnpm-lock.yaml`, and closes out merged PR #512 (`4d046960`).

## Release note
Internal only. Dependency security update and PR close-out docs.

## What changed
- `pnpm-workspace.yaml`: `"tar@>=8.0.0 <8.2.1": "8.2.1"` → `"tar@>=8.0.0 <8.2.2": "8.2.2"`.
- `pnpm-lock.yaml`: only `tar@8.2.2` resolves (pulled by `@capacitor/cli@9.2.0`).
- Close-out for PR #512 (`4d046960`):
  - Updated `docs/changes/2027-01-01-antigravity-security-alerts-ws-glob-tar.md` Branch line to `(merged in #512, 4d046960)`.
  - Removed the `fix/security-alerts-ws-glob-tar` line from `progress.md` and added this task's in-flight line.
  - Deleted merged local branch `fix/security-alerts-ws-glob-tar` and worktree `build-17-security-alerts` (remote already deleted by GitHub on merge).

## Decisions and trade-offs
Override matches PR #508 and PR #512 rather than bumping `@capacitor/cli`.

## Verification
- Verified `pnpm-lock.yaml` contains only `tar@8.2.2`.
- Full gate run **without `SKIP_GATE`** (`TURBO_CONCURRENCY=1`): `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check`, `pnpm turbo run test:fast`.
- Built `apps/worker/dist/main.js` and `apps/platform/dist/main.js` load and stop only at missing DB env vars.
- NOT verified: heavy Postgres integration tests locally (left to CI), Docker images/deploy (run on `main` only).
- Modern Web Guidance: not applicable (no UI, CSS, or browser JS changes).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` (not needed)
- [ ] ADR (not needed)
- [ ] `DEPLOYMENT.md` / RUNBOOK (not needed)
- [x] `progress.md` (PR #512 removed, BUILD-19 added)

## Follow-ups and open questions
- Confirm Dependabot alert 95 closes after merge.

## Definition of done
- Full gate passes without `SKIP_GATE`.
- Worker and platform bundles load.
- PR opened for `rr-claude` to verify; not merged.
