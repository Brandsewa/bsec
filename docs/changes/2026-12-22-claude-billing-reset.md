# Super Admin "Reset billing", and Extend Trial now works

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/billing-reset` (not merged yet)
- **Area:** domain, contracts, platform, superadmin, admin
- **Type:** feature | fix
- **Supersedes:** none

## Summary
Earlier billing changes left stores with inconsistent trial, promotion and payment states. The platform owner can now put chosen stores back to a fresh trial on their current plan before live payments start. The "Extend Trial" button only changed `tenants.trial_ends_at`, which billing never reads; it now moves the subscription.

## Release note
Internal only. Super Admin tools; store owners see a new trial end date when their store is reset.

## What changed
- Super Admin > Reset billing (`/billing-reset`, platform owner): store list, ticks (lifetime free unticked), trial days (30), typed phrase `RESET BILLING`. Per store: gateway subscription cancelled at once, active promotion cancelled, subscription `trialing` with flags cleared and plan tier restored, store paused for want of a plan reopened. Audit `billing.reset` (the run, written first) and `billing.store_reset`. One store's failure does not stop the others.
- Extend Trial: updates the subscription (also revives a lapsed trial); refused for paying stores and when a mandate is approved.
- A subscription the gateway reports as already cancelled or unknown is unlinked instead of blocking.
- Plan and billing says "free period" for a free promotion.
- Older free grants (before #465) are repaired by resetting, or by cancelling and re-granting the promotion; no automatic sweep.

## Decisions and trade-offs
- No migration, no production SQL: the reset goes through the domain so gateway cancellations and audit happen.
- A store cannot re-enter a code it has used; staff can grant it again.

## Verification
- Ran: typecheck and lint (domain, contracts, platform, superadmin, admin); real-DB promotions and subscribe suites; platform audit, rbac and read suites; superadmin unit tests.
- By hand (local): reset seven test stores: six reset, one with a payment subscription and no gateway keys left unchanged with the reason shown.
- NOT verified: against a real Razorpay account; on production.

## Docs updated
- [x] ARCHITECTURE

## Follow-ups and open questions
- Take a database backup and note the time before running it on production (AGENTS.md section 9).
- A reset store that is over 7 days old may be issued ₹0 trial statements by the existing statement job.
