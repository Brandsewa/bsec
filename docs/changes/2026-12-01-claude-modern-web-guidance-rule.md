# Modern Web Guidance becomes a required workflow for web-platform work

- **Date:** 2026-12-01
- **Agent:** claude
- **Branch:** `docs/modern-web-guidance-rule` (not merged yet)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
The owner asked that whoever builds a future feature (any agent or a human) go through Modern Web Guidance and the rules and systems already built from it. `AGENTS.md` now has section 3a, a required seven-step workflow for any change to HTML, CSS, browser JavaScript or UI components, and the gate and Definition of done point to it.

## What changed
- `AGENTS.md`: new section 3a (scope; look up guides before coding with the CLI or the Claude Code plugin; Windows and offline notes; apply guides with fallbacks, this file wins on conflict; a table of the primitives already in the repo to reuse instead of hand-rolling; `legacy-scan` before the PR; browser walk with keyboard, 375 px, reduced motion and a production-build CSP check; record guides and deviations; Claude reviews it). Read order item 7, a gate bullet (scan, CSP check, `TURBO_CONCURRENCY=1` for lockfile changes), a Definition of done item. The browser support line now points to 3a.
- `docs/changes/TEMPLATE.md`: a Modern Web Guidance line under Verification.
- `docs/ARCHITECTURE.md` section 15: the workflow as part of the quality gates; last verified bumped.

## Decisions and trade-offs
- One rule book (`AGENTS.md`), so every agent's pointer file picks it up without copies.
- The primitives table names files, so a builder reuses `ModalDialog`, `useUserInvalidAria` and the others instead of writing second versions.
- The scanner covers about 20% of the guides, so looking guides up first stays mandatory.

## Verification
- `pnpm docs:check` ok. Docs only; no code changed.
- Modern Web Guidance: not applicable (docs only).

## Docs updated
- [x] `AGENTS.md`, `docs/changes/TEMPLATE.md`, `docs/ARCHITECTURE.md` (section 15)
- [ ] ADR: not needed (process rule, owner decision recorded in `progress.md` on 2026-12-01)
- [ ] `DEPLOYMENT.md`: not needed

## Follow-ups and open questions
- Notion: Session protocol and Docs Library row for `AGENTS.md` updated in the same session.

## Definition of done
Docs-only change; `pnpm docs:check` passes; no secrets or generated files.
