# Monitoring and alerts

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** active. **Last checked:** 2027-01-01 (against the repository, not against production).

| What | Tool | Tells you |
|---|---|---|
| Web, admin, platform, Super Admin up | Better Stack ([spec](../../infra/uptime/README.md)), every 3 minutes | Down, database unreachable, certificate expiring |
| Server errors | Sentry, organisation `brand-sewa` ([setup](../../DEPLOYMENT.md)) | New high-priority errors by email |
| Backups | Super Admin > Backups and the `backup.check` job | Stale dump or archive, overdue drill |
| Deploys and disk | Coolify email | Failed deploy, failed dump, disk high |

## Gaps

- Storefront browser errors are not collected; admin stack traces are unreadable (no source maps).
- Logs are only in Coolify and do not last.
- No alert when a background job gives up.
- A failed point-in-time backup run is noticed only indirectly.
