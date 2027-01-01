# Deploy

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** active. **Last checked:** 2027-01-01 (against the repository, not against production).

**Purpose:** get a change to production. A merge to `main` does it; there is no separate button and no human approval step after the merge.

## Before you merge

1. The gate passes (`AGENTS.md` section 4).
2. No other `main` run is in progress (a second merge can cancel a deploy half way).
3. Not between 03:15 and 04:00 IST (backup window).
4. A migration only adds (see [`migrations.md`](../migrations.md)). For a risky one, take a backup first and note the UTC time.

## What CI then does

Checks and secret scan, build images, smoke test and browser tests, mark the images `:main`, run `bsec-migrate`, deploy the five apps. A new Coolify app must be added to `APP_UUIDS` in `.github/workflows/ci.yml` or it is never redeployed.

## Check it worked

1. The run finished and the deploy job passed.
2. `https://bcom.si/api/health`, `https://platform.bcom.si/health`, `https://admin.bcom.si/health` answer `ok`, web and platform showing the new commit.
3. After a migration, the `bsec-migrate` log ends `migrations ok`.
4. Open the admin, the main site and one store. A single 503 just after a deploy clears within a minute.

If not: [rollback](rollback.md).
