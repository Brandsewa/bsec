# code-map: who calls a function and what a change can reach

- **Date:** 2026-12-23
- **Agent:** claude
- **Branch:** `feat/code-map`  (not merged yet)
- **Area:** scripts, docs
- **Type:** feature
- **Supersedes:** none

## Summary
`pnpm code:map callers|impact <name>` answers from the current source which code depends on a function. It came out of a comparison of CodeGraph and Graphify with our current method (`ARCHITECTURE.md` plus search): neither was worth adopting, but an exact caller list was useful.

## Release note
Internal only. A developer tool; nothing changes for merchants or shoppers.

## What changed
- New `scripts/code-map.mjs` and `scripts/code-map.test.mjs`; `code:map` script in `package.json`.
- `impact` also links oRPC procedure to screens, pg-boss handler to senders, and `invalidateCache` type to tag kinds.
- `AGENTS.md` section 1 tells agents when to run it.
- No new dependency (uses the repo's TypeScript), no index, no background process.

## Decisions and trade-offs
- Computes on demand instead of storing a graph, so it cannot be stale; each run takes about 15 s to load.
- Over-approximates: a queue sent only under a condition still links every caller of the sending function, so chains through `transitionOrder` are long.
- Uses the JavaScript language service. An upgrade to TypeScript 7 needs a rewrite or a pinned TypeScript 6 for this script.

## Verification
- Ran: `node --test scripts/code-map.test.mjs` (4 pass).
- Exercised by hand on this repo: `callers getTenantShippingRates` matched the callers checked earlier by search; `impact` on `grantDigitalForOrder`, `saveAdminShippingZones`, `refundAdminOrder`, `updateAdminShippingSettings`.
- NOT verified: completeness for every function; the test is not run by CI (same as the other script tests).
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (scripts row, header)
- [ ] ADR not needed: developer tool, no architectural change
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Possible later: a check that flags where `ARCHITECTURE.md` no longer matches the code.
- Notion rows not yet written; to do with the pull request.

## Definition of done
Gate to run before push; tests added; docs updated; no secrets or generated files.
