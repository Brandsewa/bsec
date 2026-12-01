# Allow the configured media origin in the storefront CSP

- **Date:** 2026-12-01
- **Agent:** claude
- **Branch:** `fix/csp-media-origin` (merged in #348, 8cf1b632; the `main` run passed the staging smoke test and deployed #347 and #348 to production)
- **Area:** web
- **Type:** fix
- **Supersedes:** none

## Summary
The `main` run for #347 (enforced strict CSP, ADR-052) failed at the staging smoke test: the storefront gallery image never loaded, so promotion and the production deploy were skipped and production stayed on the previous version. The policy's `img-src` allowed same-origin and `https:` images only, but the staging stack serves media from `MEDIA_PUBLIC_URL=http://127.0.0.1:3000/media`, plain http on another origin than the store host. The policy now names the configured media origins.

## What changed
- `apps/web/src/lib/csp.ts`: `mediaOrigins` option and `mediaOriginsFrom()`; the origins of `R2_PUBLIC_URL` and `MEDIA_PUBLIC_URL` are added to `img-src`, `media-src` and `connect-src`.
- `apps/web/src/middleware.ts` passes them; ADR-052 updated; test in `apps/web/test/csp.test.ts`.

## Decisions and trade-offs
- The same block showed up in the local production-build check for #347 and was wrongly put down to the local setup; it was the staging layout too. Naming the configured origins is exact and keeps `https:` as before.

## Verification
- `@bs/web` typecheck, lint, unit tests (fast suite) pass; `csp.test.ts` 9/9.
- Local production build (`next start`): the policy's `img-src` now lists the media origin and the browser logs no CSP violation for media images after a reload (they fail only to connect, as nothing serves port 3000 locally).
- NOT run locally: the e2e media spec (needs the compose stack); it runs in this PR's `main` run.

## Docs updated
- [x] ADR-052 (media origins)
- [ ] `docs/ARCHITECTURE.md`, `DEPLOYMENT.md`: not needed (no new variables)
- [ ] `progress.md`: not needed

## Follow-ups and open questions
- After the deploy: record #347 and this PR in the change records, clear "In flight", delete the merged branches.

## Definition of done
Gate as above; test added; no secrets or generated files.
