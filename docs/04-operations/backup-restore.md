# Backup and restore

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** active. **Last checked:** 2027-01-01 (against the repository, not against production).

**Purpose:** know what is backed up and how to get it back. Restores need the owner's yes. Binding rules: `AGENTS.md` section 9.

| Backup | What | How often |
|---|---|---|
| Point-in-time (pgBackRest to R2) | The whole database, to about the minute | Continuous; full weekly, differential daily at 03:30 IST (22:00 UTC the day before), kept 30 days |
| Database dump (Coolify to R2) | A logical copy | Daily 02:30 UTC (08:00 IST), kept 35 days |
| Server snapshot (Hostinger) | The whole server, including other projects on it | Weekly, two kept |

Media lives in R2 and has **no second copy**. A backup counts as verified only after a restore.

| Situation | Use |
|---|---|
| Wrong data written, server fine | [`PGBACKREST.md`](../../infra/backups/PGBACKREST.md), point-in-time restore |
| One store damaged | [Tenant restore](tenant-restore.md) |
| Server lost | [`REBUILD.md`](../../infra/runbooks/REBUILD.md) (never rehearsed) |

The last point-in-time drill passed on 2026-11-26. It is meant to be monthly: `infra/backups/pitr-drill.ps1`, then record it in Super Admin > Backups.
