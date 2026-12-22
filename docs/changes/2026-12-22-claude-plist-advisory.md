# Force plist 5.0.1 (security advisory)

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `fix/plist-advisory` (merged in #468, 3c9483cc)
- **Area:** dependencies
- **Type:** fix
- **Supersedes:** none

## Summary
`plist` below 5.0.1 has a high-severity recursion flaw. It arrives only through `@capacitor/cli` 9.2.0 (the mobile build tool),
whose dependency pins 3.1.1, so Dependabot could not update it. A `pnpm-workspace.yaml` override forces 5.0.1.

## Release note
Internal only. Build tooling for the mobile app.

## What changed
- Override `plist@<5.0.1` to `5.0.1`; lockfile updated.

## Decisions and trade-offs
A major version jump forced under packages that asked for 3.x. Remove the line once Capacitor ships a fixed version.

## Verification
- Ran: `plist` `parse` and `build` loaded by `require` from both users; `cap sync android` and `cap ls android` in `apps/mobile`.
- NOT verified: an Android build of the app, and the iOS code paths (iOS is parked).
- Modern Web Guidance: not applicable.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`: not needed
- [x] `progress.md` (removed the merged owner-batch line from In flight)

## Follow-ups and open questions
- None.

## Definition of done
Pre-push gate; no secrets or generated files.
