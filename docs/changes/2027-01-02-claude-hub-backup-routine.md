# Weekly Agent Hub backup

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `docs/hub-backup-routine`
- **Area:** operations docs
- **Type:** docs
- **Supersedes:** none

## Summary

The owner asked for a weekly Agent Hub backup. A scheduled task on the owner's PC (Saturdays 11:00 IST) downloads the archive to `bsec-local-notes/agenthub-backups/` and checks that it restores. The routine is in `docs/04-operations/backup-restore.md`; ISSUE-LOG F33 and F62 closed.

## Verification

- One backup taken on 2027-01-02 and restored into a scratch folder: every hash matched, database integrity ok.
- The scheduled task was created; its first scheduled run had not happened when this was written.

## Release note

Internal only.
