# Retry Coolify deploy calls that cannot connect; fix the admin shortcut TypeError (BSEC-ADMIN-5)

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `claude/project-thread-voiqck` (merged in #433, 851bccd)
- **Area:** ci, ui
- **Type:** fix
- **Supersedes:** none

## Summary
Two items from `docs/B2B-BACKLOG.md` "Outside B2B". X2: the production deploy job failed now and then with
"Failed to connect to server.brandsewa.com" (PRs 411, 414, 419) and only a manual rerun got it through. X3: Sentry
`BSEC-ADMIN-5`, "TypeError: Cannot read properties of undefined (reading 'toLowerCase')" in `keyIntent`, 22 events from
11 users between 3 and 12 December. Chrome fires a `keydown` with no `key` when an autofill suggestion is picked, and the
admin's document-wide shortcut listener called `e.key.toLowerCase()` on it.

## Release note
Internal only. A deploy pipeline retry and a console error that merchants did not see.

## What changed
- `.github/workflows/ci.yml`, job `deploy-production`: both Coolify deploy calls (bsec-migrate, then the five apps) go
  through a small `coolify_post` shell function. It retries up to 6 times, 30 seconds apart, only when curl exits 6
  (host not resolved), 7 (could not connect) or 28 (connect timeout; no `--max-time` is set, so 28 can only be the
  connection phase). `--connect-timeout 20` is added. Any other failure, an HTTP error included, fails at once as before.
- `packages/ui/src/command/logic.ts`: `keyIntent` returns "none" when the event has no string `key`; `KeyInput.key` is
  optional to say so. This covers the store admin and Super Admin, which share the hook.
- `packages/ui/test/command.test.ts`: a test for a keydown without a key.

## Decisions and trade-offs
- The retry is limited to "no connection was made" on purpose: the request never reached Coolify, so a retry cannot
  start a second migration or deploy. curl's own `--retry` was not used because it also retries 5xx answers and
  timeouts after the request was sent, which could queue a deploy twice.
- 6 attempts at 30 seconds covers about 2.5 minutes, enough for the server restarts the owner suspects.
- The migration log check further down the step is unchanged; it already tolerates an unreadable log.

## Verification
- `coolify_post` extracted from the workflow and run with bash `-e` locally: against a closed port it retried 6 times
  and returned 7 with the error annotation; against a URL answering 403 it failed at once with 22. YAML parses.
- The new unit test fails on the old `logic.ts` with the exact Sentry message and passes with the fix
  (`pnpm --filter @bs/ui exec vitest run test/command.test.ts`: 11 pass).
- Gate: see the PR description for the commands run and their results.
- NOT verified: the workflow change runs only on `main` (deploy job), so this PR cannot prove it; watch the first
  `main` run after merge. The autofill case was not driven in a real browser; the fix is a type guard covered by the test.
- Modern Web Guidance: not applicable (a guard in keyboard-shortcut logic, no HTML, CSS or new browser feature).

## Docs updated
- [x] `docs/B2B-BACKLOG.md` (X2 and X3 marked fixed in this change)
- [ ] `docs/ARCHITECTURE.md`: not needed, no structure change
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md`: not needed, no env vars, services or pipeline steps added
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- After merge and a live deploy, the owner can resolve `BSEC-ADMIN-5` in Sentry (section 10: not resolved by an agent).

## Definition of done
- [x] Code follows sections 2 and 3; gate run (see PR).
- [x] Web-platform change: not applicable.
- [x] Test added.
- [x] No secrets, generated files or unrelated edits.
- [x] After merge: Branch line updated, in-flight line removed. The first `main` run after the merge (03:37 to 03:49 UTC, 09:07 to 09:19 IST) deployed on the first attempt, so the retry path has not fired in production yet.
