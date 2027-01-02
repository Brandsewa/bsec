# One-store restore drill on production

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `docs/restore-drill` (merged in #525)
- **Area:** operations
- **Type:** test
- **Supersedes:** none

## Summary

First run of `infra/runbooks/TENANT-RESTORE.md` on the production server, on the demo store `artha` (18 products, no orders, no customers), with the owner approving each step. The agent typed the commands in the Coolify terminal; the owner entered the keys, the passphrase and the database URL, renamed the product, and suspended and unsuspended the store.

| UTC (IST = UTC+5:30) | Step |
|---|---|
| 06:51:21 | Restore point noted |
| 06:54:34 | One product renamed on purpose |
| 06:56 | Store suspended; differential backup `20261226-220004F_20270102-065615D` |
| about 07:09 | Scratch copy restore started (read-only token, archiving off) |
| by 07:25 | Copy ready and holding the original name |
| after | Dry run, then apply |
| 07:56:42 | Scratch container and volume deleted, variables cleared, store active |

## Verification

- Dry run: 145 store tables compared, no broken references, six tables differed: `products` (1 changed, the rename), `product_categories` (1 removed, 1 returned), `onboarding_progress` (1 changed), `carts` (3 removed), `analytics_events` (2 removed), `analytics_traffic_daily` (13 removed, 12 returned). The others are activity on the store after the restore point.
- Apply committed. A second comparison reported that the store matches the copy, and the product had its old name.
- Afterwards `artha.bcom.si` answered 200 and showed the product.

## Found

- Recovery took about 15 minutes, not "a few": the latest backup was nine hours old, and the server replays with its default two parallel processes.
- The web terminal stopped updating during the long step while the command kept running.
- A first paste of the read-only token failed with HTTP 400; the prompt now worth using shows the key lengths (32 and 64).

## Not tested

- A store with orders, customers or files. A restore after a release that added a migration. The incident and rollback commands.

## Release note

Internal only.
