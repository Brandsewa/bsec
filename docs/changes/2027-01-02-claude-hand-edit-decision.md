# Owner decision: hand edits of the production database

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `docs/hand-edit-decision`
- **Area:** rules, runbooks
- **Type:** docs
- **Supersedes:** none

## Summary

The owner decided that changing the production database by hand is a last resort, needing their yes for each statement and a backup first (ISSUE-LOG F3). Recorded as `AGENTS.md` section 9, rule 13, and in `infra/coolify/RUNBOOK.md`, `infra/runbooks/ROLLBACK.md`, `infra/runbooks/INCIDENT.md` and `progress.md`. Also notes that the one-store restore merged (#520) and removes its "In flight" line.

## Verification

- `pnpm docs:check`.

## Release note

Internal only.
