# Rollback

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** active. **Last checked:** 2027-01-01 (against the repository, not against production).

**Purpose:** undo a bad release. Full steps: [`infra/runbooks/ROLLBACK.md`](../../infra/runbooks/ROLLBACK.md). **Its commands have not been drilled on production.**

**Needs:** the owner's yes, access to Coolify, the last good commit.

1. In Coolify, set each affected service's image to `sha-<good commit>` and deploy. The services are web, platform, worker, admin and Super Admin.
2. Leave the database alone. Migrations only add, so the older code still works.
3. Check the health addresses report the old commit, and walk the storefront and admin.
4. Open a revert pull request so `main` matches what is running.
5. **After the fix is merged, set the images back to `:main`.** A pinned service ignores later releases.

Wrong data written, not just wrong code: [backup and restore](backup-restore.md).
