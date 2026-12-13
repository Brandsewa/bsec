# Orders with return or claim photos load again in admin

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `fix/claim-photo-view`  (merged in #415, c4e9931a)
- **Area:** domain
- **Type:** fix
- **Supersedes:** none

## Summary
The lookup of photo records (`getReturnPhotoUrls`) built `ANY(($1, $2)::uuid[])`, which Postgres rejects, so any admin view of a return or B2B claim with photos failed. It was hidden while photo uploads were blocked; found on the demo store once uploads worked.

## Release note
Return and claim requests with photos now open correctly in the admin.

## What changed
- `packages/domain/src/orders/return-photos.ts` uses `inArray`.

## Verification
- Ran: the B2B test failed with `cannot cast type record to uuid[]` before the fix; `b2b` and return tests pass after (42). Domain typecheck and lint clean.
- NOT verified: the admin screen after deploy.
- Modern Web Guidance: not applicable (backend only).

## Docs updated
Not needed: no structure change.

## Follow-ups and open questions
- None.
