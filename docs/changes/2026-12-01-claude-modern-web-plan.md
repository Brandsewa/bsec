# Modern web platform audit and plan

- **Date:** 2026-12-01
- **Agent:** claude
- **Branch:** `feat/modern-web-platform` (merged in #347, 0401bb30)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
Audited the storefront, admin, Super Admin, `@bs/ui`, `@bs/blocks` and the block editor against Google Chrome's Modern Web Guidance (skill version `2026_11_26-0b45137d`), including a block-by-block pass over the page builder. Findings, fixes and phases are in `docs/MODERN-WEB-PLAN.md`.

## What changed
- New plan `docs/MODERN-WEB-PLAN.md` (sections A: whole system, B: page builder blocks; nine phases with acceptance criteria).

## Decisions and trade-offs
- The scanner (`legacy-scan`) only covers about 20% of the guides, so the rest was a manual read of each guide against the code. Each scanner finding was checked against its keep/drop rubric; one was dropped (`structuredClone` in `section-clipboard.ts`).
- Browser support policy proposed in the plan, not yet added to `AGENTS.md` (owner to confirm).

## Verification
- Ran: `legacy-scan --json` over seven front-end folders (786 files); `search`/`retrieve` for 27 areas; `pnpm docs:check` ok.
- NOT verified: nothing was exercised in a browser; contrast and CLS numbers need a Lighthouse/axe pass.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`: not needed (no structure change)
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Owner to confirm the browser support line for `AGENTS.md`.
- Notion: not updated in this session yet.

## Definition of done
Docs-only change; `pnpm docs:check` passes; no secrets or generated files.
