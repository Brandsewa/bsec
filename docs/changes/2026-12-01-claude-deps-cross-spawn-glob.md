# Patch the cross-spawn and glob security alerts

- **Date:** 2026-12-01
- **Agent:** claude
- **Branch:** `fix/deps-cross-spawn-glob` (merged in #349, 287f1987; deployed 2026-12-01, both alerts closed)
- **Area:** config
- **Type:** fix
- **Supersedes:** none

## Summary
Two open Dependabot alerts: #66 cross-spawn (critical, GHSA-ghv9-86vm-4v8m, command injection on Windows when spawning batch files; vulnerable >= 7.0.0 < 7.1.0, we had 7.0.6) and #65 glob (moderate, GHSA-qxr8-q827-836c, `ignore` patterns lack the brace-expansion limit; vulnerable 13.0.5 to 14.0.5, we had 14.0.2). Both are transitive. Our own override `glob@>=9 <14.0.2: 14.0.2` was pinning glob inside the vulnerable range.

## What changed
- `pnpm-workspace.yaml` overrides: `glob@>=9 <14.0.6: 14.0.6` (replaces the 14.0.2 pin) and `cross-spawn@>=7.0.0 <7.1.0: 7.1.0`; `pnpm-lock.yaml` regenerated (only glob 14.0.6 and cross-spawn 7.1.0 remain).
- Who uses them: glob via `archiver-utils` and the Sentry bundler plugin; cross-spawn via `execa`, eslint and the MCP SDK.

## Decisions and trade-offs
- Overrides rather than waiting for upstream bumps, matching the existing override list. Both are patch or minor moves of the same major line.
- Dependabot batch #345 (11 minor and patch updates) was merged first; this branch starts from it.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm build` pass on this branch; pre-push `gate:quick` (affected tests) at push.
- Worker and platform bundles copied to an empty folder start and stop at the expected missing-database-URL error (no missing data files), for this branch and for #345.
- NOT run: e2e and staging smoke test (CI on `main`).

## Docs updated
- [ ] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`: not needed
- [ ] `progress.md`: not needed

## Follow-ups and open questions
- None. Dependabot should close both alerts once this is on `main`.

## Definition of done
Gate as above; no secrets or generated files.
