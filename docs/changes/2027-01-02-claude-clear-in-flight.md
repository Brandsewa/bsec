# Clear finished lines from "In flight"

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `docs/clear-in-flight` (not merged yet)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
Three lines in `progress.md` "In flight" were for work already merged, so they are removed. The shipping line stays: new scope is still expected from the owner.

## Release note
Internal only. Documentation.

## What changed
- `progress.md`: removed `feat/account-polish` (merged in #506), `fix/stock-reserve-b2b` (#505) and `feat/admin-nav-tweaks` (#504).

## Verification
- Ran: `gh pr list --state all --head <branch>` showed each merged; `node scripts/docs-check.mjs` (or `pnpm docs:check`) as reported in the pull request.
- NOT verified: live checks still listed for these features stay on the handover page.
