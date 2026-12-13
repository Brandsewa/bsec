# Mobile app setup and upgrade reference

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `docs/mobile-app-reference`
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
One place to start from for later mobile work: `docs/MOBILE-APP.md`. Records that the native iPhone app is parked, and
closes off the change records of the merged Android work.

## Release note
Internal only.

## What changed
- New `docs/MOBILE-APP.md`; `ARCHITECTURE.md` points to it; `MOBILE-APP-PLAN.md` status.
- `progress.md`: removed the merged settings in-flight line, recorded the iPhone decision.
- Change records of #414 and #417 marked merged.

## Verification
- `pnpm docs:check`. No code changed.
- Facts were read from the code on `main` 211d0747. Phone results are the owner's reports; see the doc's section 9 for what
  is not verified.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] `progress.md`

## Follow-ups and open questions
- Owner: install the build with the new icon; try Google sign-in; publish the Google consent screen before merchants use it.
