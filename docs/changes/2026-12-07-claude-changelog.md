# Repo CHANGELOG.md: the product history by month in one file

- **Date:** 2026-12-07
- **Agent:** claude
- **Branch:** `docs/changelog` (not merged yet)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
There was no single short history of what the platform gained. `CHANGELOG.md` now lists merchant-visible changes for October to December 2026 by month (Added, Changed, Fixed), written from the same change records as the Notion Release Notes database. It is for developers and AI chats who need the picture in one read.

## Release note
Internal only. (A repo file for developers and AI chats; merchants read the Notion Release Notes.)

## What changed
- New `CHANGELOG.md` at the repo root, grouped by month because there are no versions or tags yet.
- `AGENTS.md`: read-order line and the release-note rule now mention it; `docs/changes/README.md` table lists it.
- Marked `2026-12-06-claude-release-notes-rule.md` as merged (#388, 1d30dc0), the post-merge tidy-up from that change.

## Decisions and trade-offs
- Maintained by hand, one line per merchant-visible change, not generated: the source (release notes) is prose, and a script would add a dependency for little gain. `docs:check` does not enforce it.
- Internal-only work (CI, infra, audits, dependency bumps) is left out on purpose; `docs/changes/` has it.

## Verification
- Ran: `node scripts/check-docs.mjs`.
- NOT verified: each line against the running product; entries come from change records, which carry their own verification notes.
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `AGENTS.md`, `docs/changes/README.md`
- [x] ADR, `DEPLOYMENT.md`, `progress.md` not needed

## Follow-ups and open questions
- Start tagging releases if the owner wants version numbers.

## Definition of done
Docs-only; no secrets or generated files.
