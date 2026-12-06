# Platform-address redirect: also match the provisioned `subdomain` domain type

- **Date:** 2026-12-06
- **Agent:** claude
- **Branch:** `fix/platform-address-redirect-subdomain-type` (not merged yet)
- **Area:** domain
- **Type:** fix
- **Supersedes:** none

## Summary
The redirect added in `2026-12-06-claude-storefront-fixes-batch.md` did nothing on live stores: it matched only the domain type `platform_subdomain` (the column default), but provisioning writes `subdomain` (`saas/provisioning.ts`). Found when `sikkimsupreme.bcom.si` still answered 200 with `sikkimsupreme.co.in` Active and Primary.

## What changed
- `packages/domain/src/domains/canonical.ts`: both `subdomain` and `platform_subdomain` count as the platform address.
- `packages/domain/test/canonical-host.test.ts`: a case for the provisioned type.

## Verification
- Ran: `canonical-host.test.ts` 6 pass; `@bs/domain` typecheck pass.
- NOT verified live yet: re-test `https://sikkimsupreme.bcom.si/` after deploy (expect 308 to `https://sikkimsupreme.co.in/`).
- Modern Web Guidance: not applicable (backend only).

## Follow-ups and open questions
- The first change's unit tests used the wrong type name, so they passed while production failed; this one covers the real value.

## Definition of done
Live re-test, `docs/ARCHITECTURE.md` and `progress.md` updates still open.
