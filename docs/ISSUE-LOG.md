# Issue log

Everything found wrong, unverified or unfinished while documenting the project. **One list, worked through one by one at the end** (owner, 2027-01-01). Add to the bottom; do not renumber.

State: Open, Partly, Fixed.

Security weaknesses are not described here because this repository is public. They are kept in a private file on the owner's machine, `bsec-local-notes/security-open-items.md`, and move to Agent Hub.

| # | Issue | Where | What to do | State |
|---|---|---|---|---|
| F1 | The front page omits Super Admin, the mobile app and several packages, and calls the September plan the source of truth | `README.md` | Rewritten in phase 2 | Fixed |
| F2 | Two incident runbooks disagree: four severity levels against three, different response times, and they query different pg-boss column names | `docs/runbooks/incident.md`, `infra/runbooks/INCIDENT.md` | Merged into `infra/runbooks/INCIDENT.md`; the old file is a pointer | Fixed |
| F3 | Two rollback runbooks. Both show hand-editing the production schema, which the Coolify runbook forbids. The newer one says none of its commands were tested (both also missed that a pinned image blocks later releases, and Super Admin) | `docs/runbooks/rollback.md`, `infra/runbooks/ROLLBACK.md` | Merged and warned. Owner still decides whether hand edits are ever allowed | Partly |
| F4 | Stale statements: uptime "not set up" (it is live); platform sign-in "does not exist yet"; repository treated as private in the approval note; Super Admin missing from the deploy and container lists; two sections numbered 9 | `infra/coolify/RUNBOOK.md`, `infra/runbooks/INCIDENT.md` | Uptime, platform sign-in and Super Admin lines corrected. Approval note and duplicate section number left | Partly |
| F5 | Three sets of capacity numbers; one assumes a 16 to 32 GB server, another a 2 vCPU, 4 GB one | `docs/runbooks/capacity-policy.md`, `infra/loadtest/CAPACITY-POLICY.md` | Old file is now a pointer. Real server size and one set of numbers still to confirm | Partly |
| F6 | Backups are described in three places, with an old draft still present | `infra/backups/README.md`, `infra/coolify/RUNBOOK.md` section 8, `infra/backups/PGBACKREST.md` | One page with both the daily dump and point-in-time restore; `PGBACKREST.md` still to be read | Open |
| F7 | Operations files in this public repository carry internal identifiers (application IDs, a storage account address). They are not passwords, but the hub rule is no IDs or server addresses | `infra/coolify/RUNBOOK.md`, `DEPLOYMENT.md` | The hub publishing step must strip them; owner decides about the repository copy | Open |
| F8 | Says email delivery is pending and signup is at `/signup`; both have changed. The deployment guide also still names `/signup` | `apps/web/PRODUCT.md`, `DEPLOYMENT.md` | Check against the code, then correct | Open |
| F9 | The compose stack sets no sign-in values and has no Super Admin, so the documented quick start cannot sign in | `docker-compose.yml` | Documented; decide whether to add local defaults (a code change) | Open |
| F10 | Says online checkout offers Cashfree; the checkout code handles Razorpay, Stripe and PayPal only | `CHANGELOG.md` 2026-10 | Correct the line after confirming | Open |
| F11 | The status board still says "current milestone M0", and its October table says online payment is not built; the architecture file's stage line says email is not live | `progress.md`, `docs/ARCHITECTURE.md` section 1 | Trim when these files are reworked | Open |
| F12 | 16 of 71 features have no recorded check at all | `docs/01-product/feature-register.md` | Owner or auditor works through them as hub test tasks | Open |
| F13 | Incident and rollback commands name containers `bsec-postgres` and so on; Coolify names them by ID, so they fail as written | `infra/runbooks/` | Warning added. Replace with a lookup and drill it | Partly |
| F14 | **High.** The one-store restore procedure covers 26 of 169 store tables, deletes 16, and imports over existing rows. There is no working way to restore one store | `infra/runbooks/TENANT-RESTORE.md` | Warning added. Write and rehearse a real procedure | Open |
| F15 | The older incident SQL failed against the schema (wrong column name, text where an ID is required, missing schema name) | `docs/runbooks/incident.md`, `rollback.md` | Replaced; the corrected statements were checked locally | Fixed |
| F16 | A full server rebuild has never been rehearsed, and the runbook says no read-only drill token and no Sentry exist, which is out of date | `infra/runbooks/REBUILD.md` | Rehearse; correct the gap list | Open |
| F17 | The monthly restore drill has one recorded pass (2026-11-26) | Super Admin > Backups | Run it and record it; check the log there | Open |
| F18 | The published list of outside services names Hetzner and Resend and omits Hostinger, ZeptoMail, Stripe, PayPal, Google and others | `docs/legal/subprocessors.md` | Owner and lawyer correct it before merchants rely on it | Open |
| F19 | The privacy notes say consent notices are multilingual; the site is English only. Terms, DPA and GST list are unreviewed drafts, and the GST list still names Hetzner and Resend | `docs/legal/` | Professional review | Open |
| F20 | How long personal data is kept is not set, and no grievance officer is named | audit decision D4, `dpdp-handling.md` | Owner decides with accountant and lawyer | Open |
| F21 | Audit records still say "PR pending" and list open items nobody has re-checked since November | `docs/audit/` | Re-check each and update; details tracked privately | Open |
| F22 | The migration guide says to rehearse on staging; there is no staging server | `docs/migrations.md` | Change the instruction or create a way to rehearse | Open |
| F23 | Media in storage has no second copy; backups have no copy in a second account | `REBUILD.md` section 8 | Already a hub task (BOPS-2); extend to media | Open |
| F24 | No alert when a background job gives up; no storefront browser errors; logs are not kept | `docs/04-operations/monitoring.md` | Hub task BOPS-5 | Open |
| F25 | Recovery documents were edited without updating the Notion Backup Restore Guide, which the rules require | `AGENTS.md` section 9, rule 11 | Update at the Notion cut-over or sooner | Open |
| F26 | 45 features are tested in code but not checked live | `docs/01-product/feature-register.md` | Owner or auditor checks them | Open |
| F27 | The local setup commands were never run from start to finish | `docs/00-start-here/local-development.md` | A newcomer or agent follows the page and corrects it | Open |
| F28 | The new pages have not been audited by a second agent | `docs/0*/` | Audit task before merging | Open |
| F29 | Notion has not been updated for this work | Notion | At merge, or drop at cut-over | Open |
| F30 | Owner answers missing: target merchants, first problem to solve, success numbers, availability target, expected traffic | `users-and-journeys.md`, `limits-and-targets.md` | Owner | Open |
| F31 | Pricing strategy and audit findings are in the public repository | `docs/PLANS-AND-PRICING-STRATEGY.md`, `docs/audit/` | Owner decides whether to remove or make the repository private | Open |
| F32 | Most old documents are still unread | `docs/doc-register.tsv` | Read in the remaining phases | Open |
| F33 | Agent Hub has no proven off-server backup, which blocks leaving Notion | hub task BOPS-1 | Before phase 7 | Open |
| F34 | The owner's main folder holds uncommitted copies of two plans, one an older draft, and several other uncommitted documents | main checkout | Owner decides; avoid a clash at merge | Open |
