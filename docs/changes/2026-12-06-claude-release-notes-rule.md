# Merchant release notes: template section, rule and docs:check

- **Date:** 2026-12-06
- **Agent:** claude
- **Branch:** `docs/release-notes-rule` (merged in #388, 1d30dc0)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
Change records were written for engineers, and nothing told merchants what was new. The owner asked for merchant-facing release notes. A Notion **Release Notes** database now holds 51 Draft entries for October to December 2026. This change makes the habit permanent: every new record carries a merchant-facing note.

## Release note
Internal only. (It adds the process that produces merchant release notes.)

## What changed
- `docs/changes/TEMPLATE.md`: new `## Release note` section.
- `docs/changes/README.md` and `AGENTS.md` (section 6 rule 8, definition of done): the rule and the Notion Release Notes row.
- `scripts/check-docs.mjs`: records dated 2026-12-07 or later must have a non-empty `## Release note` section. Older records are exempt.

## Decisions and trade-offs
- Audience is merchants only (owner, 2026-12-06). Notion entries start as Draft and the owner publishes.
- The check enforces the section, not its quality, and cannot check the Notion row.

## Verification
- Ran: `node scripts/check-docs.mjs` passes; a throwaway record dated 2026-12-08 without the section fails with the new message (file removed).
- NOT verified: a full gate; nothing outside docs and one script changed.
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `AGENTS.md`, `docs/changes/README.md`, `TEMPLATE.md`
- [x] ADR not needed; `DEPLOYMENT.md` not needed
- [ ] `progress.md` not touched (docs-only)

## Follow-ups and open questions
- Backfill the ~66 November Change Log rows in Notion; add a repo `CHANGELOG.md`.

## Definition of done
Docs-only; no secrets or generated files.
