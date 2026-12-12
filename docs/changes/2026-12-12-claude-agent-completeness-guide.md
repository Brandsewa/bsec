# AI agent completeness guide and readiness follow-up

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `docs/agent-completeness`
- **Area:** docs, infra (Cloudflare)
- **Type:** docs
- **Supersedes:** none

## Summary
Records the parked plan for the rest of agent readiness, including a US and Canada pilot with Stripe before India, and updates the readiness documents after PR 406 went live.

## What changed
- New `docs/AGENT-COMPLETENESS-GUIDE.md`.
- Cloudflare "Always Use HTTPS" turned on for the `bcom.si` zone with the owner's yes; noted in `DEPLOYMENT.md`.
- Readiness plan and checklist updated to the live state; the earlier change record's branch line and the "In flight" line closed.

## Decisions and trade-offs
- Owner, 2026-12-12: park the early-stage items; pilot agent checkout with US or Canada stores on Stripe first, then adapt for India.

## Release note
None.

## Verification
- Ran: `pnpm docs:check`.
- ricwell.com audit after deploy: 18 of 21 pass, 0 fail, 3 warnings (one was a cached `robots.txt`).
- After the switch: `http` answers 301 on the platform hosts and on ricwell.com (bare and www), no redirect loops; audit 19 of 21.
- External availability read from the official pages linked in the guide; not tried with any account.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`: no structural change
- [x] `progress.md` (in flight line removed)
- [x] `DEPLOYMENT.md`

## Follow-ups and open questions
- ricwell needs a Google Merchant Center account.

## Definition of done
Done when merged.
