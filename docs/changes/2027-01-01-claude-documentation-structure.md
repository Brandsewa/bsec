# Documentation structure, file map and reading tracker

- **Date:** 2027-01-01
- **Agent:** claude
- **Branch:** `docs/project-structure` (merged in #518)
- **Area:** docs, config
- **Type:** docs
- **Supersedes:** none

## Summary
The owner approved a plan to reorganise the project documentation: the repository is the master for technical documents, Agent Hub for work, with a copy of the documents in the hub. This adds the folder skeleton and index, a map of every document, a register of what has been read and a log of what was wrong. No existing document was moved; only `README.md` and the runbooks were corrected.

## Release note
Internal only. Documentation and a developer script.

## What changed
- `docs/PROJECT-DOCS-PLAN.md` (approved plan) and `docs/BCOM-HUB-SETUP-PLAN.md` (earlier hub plan, until now uncommitted).
- `docs/README.md`, folder pages `00-start-here` to `06-process` and `archive`.
- Phase 2: the Start here and Product pages (including `01-product/feature-register.md`) and a rewritten `README.md`.
- Phase 3: operations and security pages; `docs/ISSUE-LOG.md` (replaces `DOC-FINDINGS.md`); warnings and corrections in `infra/runbooks/INCIDENT.md`, `ROLLBACK.md`, `TENANT-RESTORE.md` and `infra/coolify/RUNBOOK.md`; three duplicate documents in `docs/runbooks/` reduced to pointers.
- Phase 4: `docs/ARCHITECTURE.md` split into `docs/02-architecture/` (the old file is now a short map with the same section numbers); the data model table list regenerated from the schema; `scripts/check-docs.mjs` reads the new pages too; two lines in `AGENTS.md` point to them.
- Phase 5: engineering and process pages; `CONTRIBUTING.md`; `AGENTS.md` shortened (CI, web platform and local install detail moved to linked pages that are part of the rule book; sections 2, 5, 7, 9 and 10 unchanged); 104 finished plans and prompts moved to `docs/archive/` with pointers where something still refers to them.
- Phase 6: `scripts/hub-publish.mjs` (`pnpm docs:publish`) copies the technical documents to Agent Hub with internal identifiers removed. Tested against a throwaway local hub: 152 created, then 152 unchanged.
- Restore rehearsal (2027-01-01, throwaway local hub, ahub 0.5.0): 152 documents, a task and its comment came back from `ahub backup` (152 unchanged against the repository). The attached file did not; it opened, identical, only after the `uploads/` folder was copied too (F61). The live hub has not been restore-tested (F62).
- Live restore (2027-01-02): backup taken over MCP with a temporary backup permission, restored into an empty folder (every file hash matched, database integrity ok, attachment opened), scratch hub removed afterwards. This meets the Phase 7 condition of one proven restore.
- Secret scan (2027-01-02, owner approved): a made-up key in a test of this branch failed CI. `.gitleaksignore` holds that one finding's fingerprint; the test now builds the string.
- Notion cut-over (2027-01-02): `AGENTS.md` sections 6, 7, 9 and 10, the quality workflow and prompts, and the process pages now use Agent Hub; `pnpm notion:check` and its script and test removed. Release drafts, the 4 December checklist and the backup guide moved to the hub. Notion itself was not changed.
- `pnpm docs:map find|build|status` (`scripts/docs-map.mjs`), `docs/MAP.md`, `docs/doc-register.tsv`, `docs/ISSUE-LOG.md`.

## Decisions and trade-offs
The map is our own small script: Graphify was tried and removed on 2026-12-23. `MAP.md` is not enforced by `docs:check`, so other branches that add documents are not blocked; `find` reads the files live.

## Verification
- Ran: `node --test scripts/docs-map.test.mjs`, `pnpm docs:check`, `pnpm docs:map status`.
- Runbook SQL checked with `EXPLAIN` on the local test database (172 migrations).
- NOT verified: any command on production; the full gate (no product code changed); the findings are from reading the documents, not from checking production.
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (split into `docs/02-architecture/`)
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- `docs/ISSUE-LOG.md` holds the open items. Notion was not updated.

## Definition of done
Partial: phases 1 to 6 of the plan (the live publish is only partly done, issue F51); not yet audited by a second agent.
