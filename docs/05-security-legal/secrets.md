# Secrets

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** active. **Last checked:** 2027-01-01 (against the repository, not against production).

**Never** in the repository, logs, chat, Notion, Agent Hub, screenshots or pull requests. Names only here.

| Secret | Lives in | If lost |
|---|---|---|
| `TENANT_SECRETS_KEY` | Coolify (web, platform, worker) and the owner's password manager | **Cannot be replaced**: every store re-enters its credentials |
| `PGBACKREST_REPO1_CIPHER_PASS` | Database resource and password manager | **Cannot be replaced**: point-in-time backups become unreadable |
| `BETTER_AUTH_SECRET` (different for web and platform) | Coolify | Replace; everyone signs in again |
| Database role passwords | Coolify | Reset in the database |
| Storage, Cloudflare, Turnstile tokens | Coolify | Create new ones |
| `COOLIFY_TOKEN` | GitHub `production` environment; expires yearly | Create a new one |
| Store payment, courier, email credentials | Database, encrypted | The store enters them again |

Rotating any of these is the owner's decision. Full list of what a rebuild needs: [`REBUILD.md`](../../infra/runbooks/REBUILD.md) section 2.
