# Security overrides for ws, glob and tar (BUILD-17)

- **Date:** 2027-01-01
- **Agent:** antigravity
- **Branch:** `fix/security-alerts-ws-glob-tar` (merged in #512, 4d046960)
- **Area:** dependencies (lockfile)
- **Type:** fix
- **Supersedes:** none

## Summary
Five Dependabot alerts remained open after PR #508 merged: `ws` 8.23.0 (alerts 90 and 92, high, development scope), `glob` 14.0.9 and 15.0.3 (alerts 91 and 94, medium and low, runtime scope), and `tar` 8.1.9 (alert 88, low, runtime scope). The overrides in `pnpm-workspace.yaml` are updated to the patched versions (`ws` 8.23.4, `glob` 15.0.14, `tar` 8.2.1) and `pnpm-lock.yaml` is regenerated.

## Release note
Internal only. Dependency security update.

## What changed
- `pnpm-workspace.yaml`:
  - `"glob@>=9 <14.0.9": "14.0.9"` → `"glob@>=9 <15.0.14": "15.0.14"`
  - `"tar@>=8.0.0 <8.1.9": "8.1.9"` → `"tar@>=8.0.0 <8.2.1": "8.2.1"`
  - Added `"ws@>=8.0.0 <8.23.4": "8.23.4"`
- `pnpm-lock.yaml`: every resolved occurrence is now `glob@15.0.14` (3 entries), `tar@8.2.1` (1 entry), and `ws@8.23.4` (3 entries).
- Packages previously pulling `glob@14.0.9`: `@sentry/bundler-plugins@11.21.0` and `archiver-utils@5.0.2`. Previously pulling `glob@15.0.3`: `rimraf@6.1.5`. Previously pulling `tar@8.1.9`: `@capacitor/cli@9.2.0`. Previously pulling `ws@8.23.0`: `@orpc/server@1.17.3` and `happy-dom@21.0.4`.

## Decisions and trade-offs
Overrides match the existing pattern in PR #508 rather than bumping parent packages. Each override can be removed once the upstream parent ships the patched version.

## Verification
- Ran with `TURBO_CONCURRENCY=1`:
  - `pnpm typecheck`: pass (21 packages)
  - `pnpm lint`: pass
  - `pnpm build`: pass
  - `pnpm docs:check`: pass
  - `pnpm turbo run test:fast`: 18/18 tasks passed
- Verified `pnpm-lock.yaml` contains only `glob@15.0.14`, `tar@8.2.1`, and `ws@8.23.4` for these packages.
- Built worker and platform bundles checked (see PR summary for load output).
- NOT verified: heavy Postgres integration tests locally (left to CI), running worker/platform against a live database, Docker images/deploy (run on `main` only).
- Modern Web Guidance: not applicable (no UI, CSS, or browser JS changes).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` (not needed — no architecture change)
- [ ] ADR (not needed)
- [ ] `DEPLOYMENT.md` / RUNBOOK (not needed)
- [x] `progress.md` (in-flight line)

## Follow-ups and open questions
- Confirm GitHub Dependabot alerts 88, 90, 91, 92, and 94 close after merge.
- Remove the override lines once parent packages ship patched releases.

## Definition of done
- Full gate passed with `TURBO_CONCURRENCY=1`.
- Change record written and `progress.md` in-flight line added.
- No secrets or generated files in diff.
- PR opened for `rr-claude` to verify; not merged.
