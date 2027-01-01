# Who does what

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

Summary only. The binding text is [`AGENTS.md`](../../AGENTS.md).

| Who | Does | Does not |
|---|---|---|
| Owner | Decides pricing, legal, providers, deleting data, priorities | |
| Claude Code | Primary coding agent: plans, builds, verifies other agents' work, merges when CI is green | Mark its own audit passed |
| Google Antigravity, ZCode | Build and test assigned work, audit | Merge their own pull request |

## Needs the owner's yes, every time

- Anything on production, the database, its backups or the server (`AGENTS.md` section 9)
- Using the live store for testing
- Deleting data, or branches other than your own merged ones
- Changing Coolify or Cloudflare, rotating secrets
- Live payment or courier keys (`AGENTS.md` rule 14)
- Resolving or changing anything in Sentry (section 10)

A push to `main` that passes CI **deploys to production**.
