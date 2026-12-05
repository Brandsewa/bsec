# Patch two dependency alerts: cross-spawn and minimatch

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `fix/dependency-alerts` (merged in #375, c154f0b4; deployed 2026-12-05)
- **Area:** dependencies
- **Type:** fix
- **Supersedes:** none

## Summary
GitHub reported `cross-spawn` below 7.1.1 (high, command injection on Windows) and `minimatch` 11.0.6 to 11.0.9 (low).
Both were held at the affected version by overrides in `pnpm-workspace.yaml`.

## What changed
- Overrides raised: `cross-spawn` to 7.1.1, `minimatch` to 11.0.10. Lockfile updated; nothing else moved.

## Decisions and trade-offs
The first patched versions were chosen, not the newest. `cross-spawn` also reaches `@bs/mcp` through the MCP SDK.

## Verification
- `pnpm audit` finds no known vulnerabilities; typecheck, lint, build, fast tests (run serially) and docs check pass. Database tests left to CI.
- Modern Web Guidance: not applicable.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`, ADR, DEPLOYMENT: not needed.
- [x] This record.

## Follow-ups and open questions
- None.

## Definition of done
Gate as above; no secrets or generated files in the diff.
