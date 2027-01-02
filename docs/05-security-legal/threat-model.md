# Threat model

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** draft. **Last checked:** 2027-01-01 (against the repository, not against production).

What could go wrong and what stops it. A first version drawn from `AGENTS.md`, the decision records and the audits in [`docs/audit/`](../audit/2026-11-SUMMARY.md) (code read and local tests, November 2026; no penetration test). This repository is public, so open weaknesses are not detailed here.

| Threat | Main controls |
|---|---|
| One store reads or changes another's data | Row-level security forced on store tables ([ADR-002](../adr/002-tenant-isolation-rls.md)); runtime database roles cannot bypass it; isolation tests; tenant-prefixed cache tags |
| Platform access misused | Separate service and database role; role checks; authenticator sign-in; time-limited, merchant-approved support sessions; audit log of every change |
| Account takeover | Hashed passwords, server-side sessions, rate limits, single-use reset links and codes, same-origin checks |
| A shopper changes prices or pays less | Totals recalculated on the server; amount checked against the payment provider |
| Forged or replayed payment messages | Signature checked with that store's own secret; duplicates ignored |
| A merchant or shopper injects script | No merchant code ([ADR-010](../adr/010-no-merchant-code.md)); validated blocks; sanitised text; strict content security policy on the storefront |
| Stolen credentials at rest | Encrypted with `TENANT_SECRETS_KEY`; never returned by the API |
| Abuse and one store starving others | Per-store limits and quotas; per-visitor limits; bot check at signup and checkout |
| Bad or malicious dependency or build | Pinned actions, Dependabot, secret scanning and push protection |
| Server lost or data destroyed | Three backup layers ([backup and restore](../04-operations/backup-restore.md)) |
| A hostile instruction inside an error report, task or document | Treated as data, never obeyed (`AGENTS.md` section 10) |

Not done: a second audit pass over the areas marked "not checked", and a penetration test.

Report a vulnerability: [`SECURITY.md`](../../SECURITY.md).
