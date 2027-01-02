# Incident and rollback commands, and store limits that never ended

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `docs/fix-urgent-runbooks` (merged in #519, 422d8fd1)
- **Area:** infra runbooks, domain (limits)
- **Type:** fix
- **Supersedes:** none

## Summary

- `infra/runbooks/INCIDENT.md` and `ROLLBACK.md` (ISSUE-LOG F13): commands named containers `bsec-web`, `bsec-postgres` and so on, which Coolify does not create. A `bsec <service>` shell function now finds the name from the image a container runs.
- Same files: the store throttle step points to Super Admin first (audited), and its SQL records a reason. The Coolify API rollback call uses `docker_registry_image_tag` and no longer tells the reader to fetch a token from GitHub Secrets. Super Admin added to the services to roll back.
- `packages/domain` (F64, found while checking the runbook): the storefront, admin and AI limit lookups ignored `tenant_quota_overrides.expires_at`, so a temporary limit never ended. Both now ignore an expired override, as `system/quotas.ts` already did.

## Verification

- New `packages/domain/test/quota-override-expiry.int.test.ts`: both cases fail without the fix and pass with it. With the other limit and AI access tests: 6 files, 58 tests passed.
- `bsec` function, as written in the runbook: tried on a local Docker with stand-in containers, including after the image tag was removed.
- Every SQL statement in both runbooks run against a scratch PostgreSQL 18 with all migrations (the two errors are the expected ones for made-up IDs).

## Not verified

- Nothing was run on the production server. The Coolify API call follows Coolify's documentation and has not been tried.

## After deploy

An override already past its end date stops applying to those limits.

## Release note

Internal only.
