# Documentation findings

What reading the old documents turned up, and what to do about each. Newest at the bottom. "Open" means not yet fixed.

| # | Found | Files | Action | State |
|---|---|---|---|---|
| F1 | The front page omits Super Admin, the mobile app and several packages, and calls the September plan the source of truth | `README.md` | Rewrite in phase 2 | Open |
| F2 | Two incident runbooks disagree: four severity levels against three, different response times, and they query different pg-boss column names | `docs/runbooks/incident.md`, `infra/runbooks/INCIDENT.md` | Merge into one; check the SQL against the local database | Open |
| F3 | Two rollback runbooks. Both show hand-editing the production schema, which the Coolify runbook forbids. The newer one says none of its commands were tested | `docs/runbooks/rollback.md`, `infra/runbooks/ROLLBACK.md` | Merge; owner decides whether hand edits are ever allowed | Open |
| F4 | Stale statements: uptime "not set up" (it is live); platform sign-in "does not exist yet"; repository treated as private in the approval note; Super Admin missing from the deploy and container lists; two sections numbered 9 | `infra/coolify/RUNBOOK.md`, `infra/runbooks/INCIDENT.md` | Fix while writing 04-operations | Open |
| F5 | Three sets of capacity numbers; one assumes a 16 to 32 GB server, another a 2 vCPU, 4 GB one | `docs/runbooks/capacity-policy.md`, `infra/loadtest/CAPACITY-POLICY.md` | Confirm the real server size, keep one | Open |
| F6 | Backups are described in three places, with an old draft still present | `infra/backups/README.md`, `infra/coolify/RUNBOOK.md` section 8, `infra/backups/PGBACKREST.md` | One page with both the daily dump and point-in-time restore; `PGBACKREST.md` still to be read | Open |
| F7 | Operations files in this public repository carry internal identifiers (application IDs, a storage account address). They are not passwords, but the hub rule is no IDs or server addresses | `infra/coolify/RUNBOOK.md`, `DEPLOYMENT.md` | The hub publishing step must strip them; owner decides about the repository copy | Open |
| F8 | Says email delivery is pending and signup is at `/signup`; both have changed. The deployment guide also still names `/signup` | `apps/web/PRODUCT.md`, `DEPLOYMENT.md` | Check against the code, then correct | Open |
