# Restore one store

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** draft. **Last checked:** 2027-01-01 (against the repository, not against production).

**Never restore the whole database to fix one store:** it rewinds every other store's orders and payments.

**There is no working procedure for this today.** [`infra/runbooks/TENANT-RESTORE.md`](../../infra/runbooks/TENANT-RESTORE.md) covers 26 of the 169 store tables and must not be run as written (issue log F14).

If it happens:
1. Tell the owner. Put the store into maintenance mode.
2. Note the UTC time of the damage and take a differential backup.
3. Restore a point before the damage into a **scratch** database, with archiving off ([`PGBACKREST.md`](../../infra/backups/PGBACKREST.md)).
4. Compare and copy back only what is needed, reviewed statement by statement, with the owner.
