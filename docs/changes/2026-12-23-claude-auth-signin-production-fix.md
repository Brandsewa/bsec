# Sign-in failed in the production build after the client-address change

- **Date:** 2026-12-23
- **Agent:** claude
- **Branch:** `fix/auth-client-ip-request` (merged in #481, 8ff8e878)
- **Area:** auth, web, platform
- **Type:** fix
- **Supersedes:** none

## Summary
`withClientIp` (#480) built the new request from the framework's request object. In the Next.js production build that object is not a `Request` the runtime recognises, so every store-staff `/api/auth/*` call returned 500. The `staging-smoke-test` on `main` caught it and the deploy was skipped, so production never ran it.

## Release note
Internal only. The fault never reached production.

## What changed
- `packages/auth/src/client-ip.ts`: builds from `req.url`, method, headers and the body read into memory; now async.
- A unit test with a stand-in for a framework request object.

## Decisions and trade-offs
Auth bodies are small, so reading them into memory is simpler than passing the stream on.

## Verification
- Reproduced with `next build` + `next start`: `POST /api/auth/sign-in/email` returned 500 "Failed to parse URL from [object Request]"; after the fix sign-in, get-session and sign-out return 200.
- Built platform service: sign-in returns 200.
- `@bs/auth` tests 19 pass; typecheck passes.
- NOT verified: the end-to-end suite itself (it runs only on `main`).
- Modern Web Guidance: not applicable.

## Docs updated
- [x] This record. Architecture and ADR unchanged.

## Follow-ups and open questions
- Pull request checks did not catch this: nothing before `main` signs in against a production build.

## Definition of done
Test added; no secrets or generated files.
