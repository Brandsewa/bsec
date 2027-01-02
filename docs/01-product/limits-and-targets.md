# Limits and targets

- **Owner:** whoever changes the area.
- **Status:** draft. **Last checked:** 2027-01-01.

What is set in code or decided, and what is not set yet.

## Limits per quota tier

Defaults in `packages/domain/src/system/quotas.ts` and `rate-limit.ts`. A store can have its own override.

| Limit | XS | S | M | L |
|---|---|---|---|---|
| Products | 50 | 500 | 5,000 | 25,000 |
| Variants | 200 | 2,000 | 20,000 | 100,000 |
| Staff seats | 2 | 5 | 15 | 50 |
| Media storage (GB) | 1 | 5 | 25 | 100 |
| Custom domains | 0 | 1 | 3 | 10 |
| Installed apps | 3 | 10 | 25 | 100 |
| Orders a month (soft) | 300 | 3,000 | 20,000 | 1,000,000 |
| Emails a month (soft) | 2,000 | 15,000 | 80,000 | 300,000 |
| Storefront requests a minute (uncached) | 3,000 | 4,500 | 9,000 | 18,000 |
| Admin requests a minute | 600 | 1,200 | 2,400 | 4,800 |

Plan names and prices live in the `plans` table; read them there.

## Recovery

| | Target | Today |
|---|---|---|
| Data that can be lost | about 1 minute | Continuous archiving live since 2026-11-25 |
| Time to restore the database | 2 hours | Drill on 2026-11-26: usable after 3 minutes |
| Rebuild after losing the whole server | not measured | Rehearsal not done |

Independent copies: a daily database dump and a weekly server snapshot. Source: [`PGBACKREST.md`](../../infra/backups/PGBACKREST.md), [`BACKUP-DR-PLAN.md`](../BACKUP-DR-PLAN.md).

## Web

Storefront product page JavaScript: 50 KB compressed at most. Browser support: Baseline widely available (`AGENTS.md` section 3). Accessibility target: WCAG 2.2 AA.

## Not set yet

Availability target; expected number of stores and peak traffic; how long customer and log data is kept; measured production capacity (only smoke runs on a developer machine exist, and the capacity documents disagree, finding F5). These need the owner's decisions.
