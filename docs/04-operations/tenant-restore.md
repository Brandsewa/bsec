# Restore one store

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** draft. **Last checked:** 2027-01-02 (tool tested locally, not against production).

**Never restore the whole database to fix one store:** it rewinds every other store's orders and payments.

Use [`infra/runbooks/TENANT-RESTORE.md`](../../infra/runbooks/TENANT-RESTORE.md). In short: restore a scratch copy of the database to just before the damage, run `tenant-restore` as a dry run, read what it would remove and bring back, then apply with the owner's yes.

**Not yet drilled on production.** Drill it on a test store before depending on it (issue log F14).
