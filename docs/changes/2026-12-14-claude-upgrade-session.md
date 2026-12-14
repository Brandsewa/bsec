# Upgrade session record: Next.js, Node.js and dependency check

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `docs/upgrade-session` (not merged yet)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
Closes the upgrade session of 13 December. Next.js 16.5.1 and Node.js 26.15.0 are live; some updates are still open and are listed below. Details of each upgrade are in `2026-12-13-claude-next-16-5.md` and `2026-12-13-claude-node-26.md`.

## Release note
Internal only. Session notes.

## What changed
- #426: Node.js 24.15.0 to 26.15.0 and Next.js 16.4.6 to 16.5.1, merged and deployed.
- #379: `actions/setup-node` 7.1.0 to 7.2.0, merged and deployed.
- The developer machine moved to Node 26.15.0; the B2B design worktree was brought up to `main`.
- This branch: the two change records marked merged, their "In flight" lines removed.

## Verification
- #426, #379 and #427 (B2B cart layout, another session's change) each had a passing `main` run through the production deploy. Web and platform health reported each new commit.
- Not checked: the worker on production, the migration log for #426, email and push sending, the Android build, e2e after the upgrade on a real domain. The new B2B cart was not looked at; the owner will check it.
- Modern Web Guidance: not applicable.

## Follow-ups and open questions
- **Next.js security patch, announced for 15 December** (16.5.x): apply, test, merge with the owner's yes.
- **Routine updates, not started:** 36 packages with minor or patch releases (as of 13 December), pnpm 10.34.5 to 10.34.10, the nginx image 1.29 to 1.30. Test that worker and platform builds start before merging.
- **Held on purpose:** Hono 5, TypeScript 7, web-push 4, pdfkit 0.21.
- **Dependabot npm job** failed on 13 December because Capacitor 9.2.0 was inside its release-age window; expected to pass on a later run.
- **Worker** logged one failed item in `media.backfill_hashes` in the local design preview; cause not looked at.
- **Web image build** ran out of memory during the type check on an 8 GB Docker Desktop, before and after the upgrade. CI passes.

## Docs updated
- [x] `progress.md` (in flight)
- [ ] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`: not needed
