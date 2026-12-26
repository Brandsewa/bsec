# Security updates, an audit test that reached the network, records of #498

- **Date:** 2026-12-26
- **Agent:** claude
- **Branch:** `chore/security-updates-dec-26` (not merged yet)
- **Area:** dependencies, platform tests, docs
- **Type:** fix
- **Supersedes:** none

## Summary
The first release run of #498 failed in `audit-coverage.int.test.ts`; nothing was deployed. The case added for certificates set made-up R2 keys and left them set. When another suite had left a store with files in the shared CI database, the store reset case then tried to delete those files over the network. The failed job was rerun with the same commit and the release went live.

GitHub reported 11 warnings for three libraries. All are closed by patch or minor versions.

## Release note
Internal only.

## What changed
- `apps/platform/test/audit-coverage.int.test.ts` restores the R2 variables after each case.
- The change records and `progress.md` show #498 as merged and live.

- `hono` 4.13.23 to 4.13.26 in `apps/web` and `apps/platform` (AWS Lambda adapters only, which we do not use).
- `axios` 1.20.0 to 1.22.0, through `razorpay`, and `domutils` 4.0.2 to 4.1.2, through `sanitize-html`: overrides in `pnpm-workspace.yaml`, because nothing here depends on them directly. Dependabot cannot update those.

## Verification
- Reproduced with one shared database: `media-upload.int.test.ts`, then the audit suite. 1 of 116 failed before, 116 pass after.
- Live after the release: platform and web report `a3d83600`; website, changelog, admin and Super Admin answer.

- With the updated libraries: type check, lint, quick tests, production build, page size; Super Admin (252) and payment (53) database tests; the built platform, worker, shop and admin start and answer locally.

## Open questions
None.
