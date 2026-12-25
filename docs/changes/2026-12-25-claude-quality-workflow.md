# Standing design rule and a build, audit, fix workflow

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `docs/merchant-design-rules` (not merged yet)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
The owner made the new merchant design the standing style and asked for a second agent to audit every new feature or
major update. This adds `docs/QA-WORKFLOW.md`, the auditor prompt, the rules in `AGENTS.md`, and the Notion Quality Board.

## Release note
Internal only. A working process for the team.

## What changed
- `AGENTS.md`: merchant design rule, Quality Board rule and Definition of done line.
- `docs/QA-WORKFLOW.md`, `docs/prompts/qa-auditor.md`.
- Notion: Quality Board database under BCOM Platform OS.
- Records for the merged redesign (#491).

## Decisions and trade-offs
The auditor changes no code, so one agent stays responsible for every fix. Testing is on the local install by default.

## Verification
- Ran: `pnpm docs:check`.
- NOT verified: Antigravity has not run the workflow yet.
- Modern Web Guidance: not applicable (docs only).

## Docs updated
- [x] `AGENTS.md`, `docs/QA-WORKFLOW.md`
- [ ] ADR: not needed (process, not architecture)
- [x] `progress.md`

## Follow-ups and open questions
- Owner connects the assigned auditor (today Antigravity) to the repo and the Notion board.

## Definition of done
Docs check passes; no secrets or generated files.
