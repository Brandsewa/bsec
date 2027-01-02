# A working one-store restore

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `feat/tenant-restore` (merged in #520, 95a9a0f0)
- **Area:** db tooling, infra runbooks
- **Type:** feat
- **Supersedes:** none

## Summary

The old runbook copied 26 of the 169 store tables, deleted before it could check anything and could not be run (ISSUE-LOG F14).

- `packages/db/src/scripts/tenant-restore.ts` (and `-cli.ts`, shipped in the migration image as `dist/tenant-restore.js`): copies one store's rows from a scratch copy into the live database.
  - The table list comes from the database. Tables with row-level security are restored, except `audit_logs`, `plan_change_requests` and `tenant_feature_overrides`. Platform records are left as they are.
  - One transaction. Foreign-key triggers are off while rows are replaced, so every foreign key of the store's rows is then checked, and every restored row compared with the copy, before commit.
  - Dry run by default; `--apply` needs the store suspended.
- `infra/runbooks/TENANT-RESTORE.md` rewritten around it.

## Verification

- `packages/db/test/tenant-restore.int.test.ts` (real database): 4 passed. It covers the dry run, the suspended check, a broken reference (nothing changes), and a restore that leaves the other store and the audit log alone.
- Rehearsal on a scratch database filled by the domain tests: 40 stores wiped and restored, all 40 matching the copy exactly; 87 of 145 restored tables held data (4,115 rows).
- The runbook's tool command run inside the built migration image: dry run, apply, clean re-check.

## Not verified

- Nothing was run on the production server. The runbook's point-in-time recovery step follows `infra/backups/pitr-drill.ps1` and has not been run in that form.
- 58 restored tables had no rehearsal data. Their column types all occur elsewhere, except one integer list (`booking_classes`), checked on its own.

## Release note

Internal only.
