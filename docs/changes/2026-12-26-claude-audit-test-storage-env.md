# Audit test no longer reaches the network; records of #498 closed

- **Date:** 2026-12-26
- **Agent:** claude
- **Branch:** `fix/audit-test-storage-env` (not merged yet)
- **Area:** platform tests, docs
- **Type:** fix
- **Supersedes:** none

## Summary
The first release run of #498 failed in `audit-coverage.int.test.ts`; nothing was deployed. The case added for certificates set made-up R2 keys and left them set. When another suite had left a store with files in the shared CI database, the store reset case then tried to delete those files over the network. The failed job was rerun with the same commit and the release went live.

## Release note
Internal only.

## What changed
- `apps/platform/test/audit-coverage.int.test.ts` restores the R2 variables after each case.
- The change records and `progress.md` show #498 as merged and live.

## Verification
- Reproduced with one shared database: `media-upload.int.test.ts`, then the audit suite. 1 of 116 failed before, 116 pass after.
- Live after the release: platform and web report `a3d83600`; website, changelog, admin and Super Admin answer.

## Open questions
None.
