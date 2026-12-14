# Prune the in-flight list in progress.md

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `claude/project-thread-6d1hsy` (not merged yet; stacked on `docs/upgrade-session`, #428)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
The "In flight" list in `progress.md` named eleven branches. Every one of them was merged and its branch deleted on GitHub, so the list is now empty. The eight change records for those branches that still said "not merged yet" now name their PR and merge commit, as the clean-up rule in `AGENTS.md` section 5 asks. The other two branches (`chore/next-16-5`, `chore/node-26`) are handled by #428, which this branch builds on.

## Release note
Internal only. Status docs.

## What changed
- `progress.md`: the eleven merged lines removed. The `claude/project-thread-voiqck` line (#433, another session) was added on `main` after this check and is left for that session to clear.
- Branch lines marked merged in: `2026-12-05-claude-wishlist.md` (#381), `2026-12-05-claude-refund-approval.md` (#373), `2026-12-06-claude-billing-audit-invoices-tiers.md` (#387), `2026-12-06-claude-digital-products.md` (#389), `2026-12-07-claude-digital-products-followup.md` (#391), `2026-12-10-claude-merchant-revisions.md` (#399), `2026-12-11-claude-page-builder-fixes.md` (#400), `2026-12-12-claude-simple-trial-billing.md` (#405). `feat/agent-readiness` (#406) was already marked.

## Verification
- Each branch checked with the GitHub API on 2026-12-14: its PR is merged (number and merge commit as above) and the branch no longer exists. `chore/next-16-5` never had its own PR; it shipped inside #426.
- `pnpm docs:check` (both scripts): pass.
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `progress.md` (in flight)
- [ ] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`: not needed

## Follow-ups and open questions
- About 120 older change records (October to December) still say "not merged yet" on their Branch line although most of that work is live. They were left alone here; a later docs pass could check each against GitHub.
- Merge #428 before this PR; after it merges this branch is brought up to `main` so the diff shows only this change.

## Definition of done
Docs only: no code, no secrets, no generated files. Notion not updated from this session.
