# Documentation structure, file map and reading tracker

- **Date:** 2027-01-01
- **Agent:** claude
- **Branch:** `docs/project-structure` (not merged yet)
- **Area:** docs, config
- **Type:** docs
- **Supersedes:** none

## Summary
The owner approved a plan to reorganise the project documentation: the repository is the master for technical documents, Agent Hub for work, with a copy of the documents in the hub. This adds the folder skeleton and index, a map of every document, a register of what has been read and a log of what was wrong. No existing document was moved; only `README.md` was corrected.

## Release note
Internal only. Documentation and a developer script.

## What changed
- `docs/PROJECT-DOCS-PLAN.md` (approved plan) and `docs/BCOM-HUB-SETUP-PLAN.md` (earlier hub plan, until now uncommitted).
- `docs/README.md`, folder pages `00-start-here` to `06-process` and `archive`.
- Phase 2: the Start here and Product pages (including `01-product/feature-register.md`) and a rewritten `README.md`.
- `pnpm docs:map find|build|status` (`scripts/docs-map.mjs`), `docs/MAP.md`, `docs/doc-register.tsv`, `docs/DOC-FINDINGS.md`.

## Decisions and trade-offs
The map is our own small script: Graphify was tried and removed on 2026-12-23. `MAP.md` is not enforced by `docs:check`, so other branches that add documents are not blocked; `find` reads the files live.

## Verification
- Ran: `node --test scripts/docs-map.test.mjs`, `pnpm docs:check`, `pnpm docs:map status`.
- NOT verified: the full gate (no product code changed); the findings are from reading the documents, not from checking production.
- Modern Web Guidance: not applicable.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` (not needed: no structure of the product changed)
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- `docs/DOC-FINDINGS.md` holds the open items. Notion was not updated.

## Definition of done
Partial: phases 1 and 2 of the plan; not yet audited by a second agent.
