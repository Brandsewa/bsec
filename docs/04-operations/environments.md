# Environments

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** active. **Last checked:** 2027-01-01 (against the repository, not against production).

| Environment | What it is | Data |
|---|---|---|
| Local | Your machine: [local development](../00-start-here/local-development.md) | Sample data only. Never copy production data in |
| CI | A temporary copy of the stack, built from the new images, smoke-tested and thrown away | Made up per run |
| Production | One shared Hostinger server running Coolify | Real stores |

**There is no staging server.** What CI's smoke test does not catch is first seen in production.

## Production services

`bsec-web`, `bsec-platform`, `bsec-worker`, `bsec-admin`, `bsec-superadmin`, the one-shot `bsec-migrate`, and `bsec-postgres` (not reachable from outside). Only ports 22, 80 and 443 are open. Media and backups are in Cloudflare R2.

- Variables per service: [`DEPLOYMENT.md`](../../DEPLOYMENT.md).
- How Coolify is set up: [`infra/coolify/RUNBOOK.md`](../../infra/coolify/RUNBOOK.md).
- Picture of the whole system: [`SYSTEM-DIAGRAM.md`](../SYSTEM-DIAGRAM.md).
