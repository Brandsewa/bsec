# Issue log

Everything found wrong, unverified or unfinished while documenting the project. **One list, worked through one by one at the end** (owner, 2027-01-01). Add to the bottom; do not renumber.

State: Open, Partly, Fixed.

Severity: **High** could lose data, take stores down or block recovery; **Medium** could mislead someone into a wrong action or leaves a real gap; **Low** is tidying.

## Fix these first

- F14: the one-store restore tool is not yet drilled on the server.
- F13: incident and rollback commands are corrected but not drilled on the server.

Security weaknesses are not described here because this repository is public. They are kept in a private file on the owner's machine, `bsec-local-notes/security-open-items.md`, and move to Agent Hub.

| # | Severity | Issue | Where | What to do | State |
|---|---|---|---|---|---|
| F1 | Low | The front page omits Super Admin, the mobile app and several packages, and calls the September plan the source of truth | `README.md` | Rewritten in phase 2 | Fixed |
| F2 | Medium | Two incident runbooks disagree: four severity levels against three, different response times, and they query different pg-boss column names | `docs/runbooks/incident.md`, `infra/runbooks/INCIDENT.md` | Merged into `infra/runbooks/INCIDENT.md`; the old file is a pointer | Fixed |
| F3 | High | Two rollback runbooks. Both show hand-editing the production schema, which the Coolify runbook forbids. The newer one says none of its commands were tested (both also missed that a pinned image blocks later releases, and Super Admin) | `docs/runbooks/rollback.md`, `infra/runbooks/ROLLBACK.md` | Owner decided 2027-01-02: last resort only, per-statement yes and backup first. Recorded in the rules and runbooks | Fixed 2027-01-02 |
| F4 | Low | Stale statements: uptime "not set up" (it is live); platform sign-in "does not exist yet"; repository treated as private in the approval note; Super Admin missing from the deploy and container lists; two sections numbered 9 | `infra/coolify/RUNBOOK.md`, `infra/runbooks/INCIDENT.md` | Uptime, platform sign-in and Super Admin lines corrected. Approval note and duplicate section number left | Partly |
| F5 | Low | Three sets of capacity numbers; one assumes a 16 to 32 GB server, another a 2 vCPU, 4 GB one | `docs/runbooks/capacity-policy.md`, `infra/loadtest/CAPACITY-POLICY.md` | Old file is now a pointer. Real server size and one set of numbers still to confirm | Partly |
| F6 | Low | Backups are described in three places, with an old draft still present | `infra/backups/README.md`, `infra/coolify/RUNBOOK.md` section 8, `infra/backups/PGBACKREST.md` | One page (`docs/04-operations/backup-restore.md`); old draft marked; runbook line corrected | Fixed 2027-01-02 |
| F7 | Medium | Operations files in this public repository carry internal identifiers (application IDs, a storage account address). They are not passwords, but the hub rule is no IDs or server addresses | `infra/coolify/RUNBOOK.md`, `DEPLOYMENT.md` | The hub publishing step must strip them; owner decides about the repository copy | Partly |
| F8 | Low | Says email delivery is pending and signup is at `/signup`; both have changed. The deployment guide also still names `/signup` | `apps/web/PRODUCT.md`, `DEPLOYMENT.md` | Sign-up address and email delivery corrected | Fixed 2027-01-02 |
| F9 | Medium | The compose stack sets no sign-in values and has no Super Admin, so the documented quick start cannot sign in | `docker-compose.yml` | Documented; decide whether to add local defaults (a code change) | Open |
| F10 | Low | Says online checkout offers Cashfree; the checkout code handles Razorpay, Stripe and PayPal only | `CHANGELOG.md` 2026-10 | Checked: Cashfree is not offered to shoppers; changelog corrected | Fixed 2027-01-02 |
| F11 | Low | The status board still says "current milestone M0", and its October table says online payment is not built; the architecture file's stage line says email is not live | `progress.md`, `docs/ARCHITECTURE.md` section 1 | Old milestone table marked as historical | Fixed 2027-01-02 |
| F12 | Medium | 16 of 71 features have no recorded check at all | `docs/01-product/feature-register.md` | Owner or auditor works through them as hub test tasks | Open |
| F13 | High | Incident and rollback commands name containers `bsec-postgres` and so on; Coolify names them by ID, so they fail as written | `infra/runbooks/` | Commands now look names up by image; lookup and SQL tested locally 2027-01-02. Drill on the server (owner's yes) | Partly |
| F14 | High | The one-store restore procedure covers 26 of 169 store tables, deletes 16, and imports over existing rows. There is no working way to restore one store | `infra/runbooks/TENANT-RESTORE.md` | `tenant-restore` tool and new runbook, tested locally 2027-01-02. Drill on the server with a test store (owner's yes) | Partly |
| F15 | Low | The older incident SQL failed against the schema (wrong column name, text where an ID is required, missing schema name) | `docs/runbooks/incident.md`, `rollback.md` | Replaced; the corrected statements were checked locally | Fixed |
| F16 | Medium | A full server rebuild has never been rehearsed, and the runbook says no read-only drill token and no Sentry exist, which is out of date | `infra/runbooks/REBUILD.md` | Gap list corrected 2027-01-02. Rehearse a full rebuild | Partly |
| F17 | Medium | The monthly restore drill has one recorded pass (2026-11-26) | Super Admin > Backups | Run it and record it; check the log there | Open |
| F18 | Medium | The published list of outside services names Hetzner and Resend and omits Hostinger, ZeptoMail, Stripe, PayPal, Google and others | `docs/legal/subprocessors.md` | Owner and lawyer correct it before merchants rely on it | Open |
| F19 | Medium | The privacy notes say consent notices are multilingual; the site is English only. Terms, DPA and GST list are unreviewed drafts, and the GST list still names Hetzner and Resend | `docs/legal/` | Professional review | Open |
| F20 | Medium | How long personal data is kept is not set, and no grievance officer is named | audit decision D4, `dpdp-handling.md` | Owner decides with accountant and lawyer | Open |
| F21 | Medium | Audit records still say "PR pending" and list open items nobody has re-checked since November | `docs/audit/` | Merged fixes marked in the summary 2027-01-02. Open and unconfirmed findings still to be rechecked | Partly |
| F22 | Low | The migration guide says to rehearse on staging; there is no staging server | `docs/migrations.md` | Now says to rehearse on a scratch copy restored from a backup | Fixed 2027-01-02 |
| F23 | Medium | Media in storage has no second copy; backups have no copy in a second account | `REBUILD.md` section 8 | Already a hub task (BOPS-2); extend to media | Open |
| F24 | Medium | No alert when a background job gives up; no storefront browser errors; logs are not kept | `docs/04-operations/monitoring.md` | Hub task BOPS-5 | Open |
| F25 | Low | Recovery documents were edited without updating the Notion Backup Restore Guide, which the rules require | `AGENTS.md` section 9, rule 11 | Update at the Notion cut-over or sooner | Closed: the rule now names the repository page and the hub guide |
| F26 | Medium | 45 features are tested in code but not checked live | `docs/01-product/feature-register.md` | Owner or auditor checks them | Open |
| F27 | Low | The local setup commands were never run from start to finish | `docs/00-start-here/local-development.md` | A newcomer or agent follows the page and corrects it | Open |
| F28 | Low | The new pages have not been audited by a second agent | `docs/0*/` | Audit task before merging | Open |
| F29 | Low | Notion has not been updated for this work | Notion | At merge, or drop at cut-over | Closed: Notion retired |
| F30 | Low | Owner answers missing: target merchants, first problem to solve, success numbers, availability target, expected traffic | `users-and-journeys.md`, `limits-and-targets.md` | Owner | Open |
| F31 | Medium | Pricing strategy and audit findings are in the public repository | `docs/PLANS-AND-PRICING-STRATEGY.md`, `docs/audit/` | Owner decides whether to remove or make the repository private | Open |
| F32 | Low | Most old documents are still unread | `docs/doc-register.tsv` | Every document still in use is read or moved; archived plans are history and were not read in detail | Fixed 2027-01-02 |
| F33 | High | Agent Hub has no proven off-server backup, which blocks leaving Notion | hub task BOPS-1 | Weekly scheduled backup to the owner's PC, restore-checked (backup page) | Fixed 2027-01-02 |
| F34 | Low | The owner's main folder holds uncommitted copies of two plans, one an older draft, and several other uncommitted documents | main checkout | Owner decides; avoid a clash at merge | Open |
| F35 | High | Draft pull request 507 (marketplace) edits the old architecture file, which is now split; it will conflict, and other open branches may too | PR 507 | Whoever merges second moves their additions into `docs/02-architecture/` | Open |
| F36 | Medium | The architecture file had gone stale: latest migration 0074 (actual 0177), 32 block types (37), next ADR number 022 (080), shopper sign-in shown as phone code only, cash on delivery called the only payment method | old `docs/ARCHITECTURE.md` | Countable errors corrected while splitting | Fixed |
| F37 | Medium | The data model listed about 150 of 225 tables; 16 schema files were missing | old data model section | `pnpm docs:check` now fails when a table is missing from the data model page | Fixed 2027-01-02 |
| F38 | Medium | Only the countable facts were checked; the prose of the architecture pages was moved as written, including dated "not built yet" lists | `docs/02-architecture/` | A second agent checks each page against the code | Open |
| F39 | Low | Multi-market text calls the third plan "Pro" with 5 extra markets; the changelog and status board say "Enterprise" | `modules/markets.md`, `progress.md` | The seeded third plan is "Pro" (staff can rename plans); status board corrected | Fixed 2027-01-02 |
| F40 | Low | Two decision records are both numbered 014; the promised record for the self-service launch decisions was never written; there is no generated API reference | `docs/adr/` | Decide whether to tidy | Open |
| F41 | Low | The plan for a Super Admin appearance manager is on hold and not built | design system guide part 4 | Owner, when wanted | Open |
| F42 | Low | The two new architecture diagrams have not been viewed rendered | `system-context.md`, `containers.md` | Open them on GitHub or in the hub | Open |
| F43 | Low | The plan gave the engineering pages to no phase; they were written in phase 5 | `PROJECT-DOCS-PLAN.md` section 10 | Done | Fixed |
| F44 | Medium | Many plan headers still say "plan, not started" or "not merged" for work that is live | archived plans | Archived with a warning banner; headers not rewritten | Partly |
| F45 | Medium | Archived plans still hold unticked boxes and "later" items that nobody has checked against the feature register or hub tasks | `docs/archive/plans/` | Collected in `docs/01-product/set-aside-in-plans.md`. Owner picks what is still wanted; not checked against the code | Partly |
| F46 | Low | 79 one-line pointers remain at old paths, so the `docs/` folder still looks crowded | `docs/` | Owner: keep, or delete them and accept dead links in old change records | Open |
| F47 | Medium | `AGENTS.md` was shortened; open branches that edit the moved parts will conflict, and agents on old branches still follow the old file | `AGENTS.md` | Merge soon; tell agents with work in flight | Open |
| F48 | Low | The quality workflow still runs on the Notion board while Agent Hub has a space for it | `docs/QA-WORKFLOW.md` | Switch at the cut-over | Fixed 2027-01-02 |
| F49 | Low | Plans kept in `docs/` because work is still open or they are referenced as rules: admin improvements, Delhivery, multi-market, analytics, forms, marketing CMS, tax, storefront audit, design-system guide and others | `docs/` | Archive each when its open items are closed | Open |
| F50 | Low | Three markdown files already had broken links before this work | repository | Links in the security review corrected | Fixed 2027-01-02 |
| F51 | Medium | The weekly sync had no sign-in for the live hub. Fixed: the owner created a publishing agent and `pnpm docs:publish` ran against the live hub (0 created, 4 updated, 148 unchanged, 0 failed). The sign-in is typed per terminal session | `scripts/hub-publish.mjs` | None | Fixed 2027-01-01 |
| F52 | Medium | Links in the hub copies point at GitHub `main`, so pages added on this branch give "not found" until it is merged | hub copies | Merge the branch, then publish | Open |
| F53 | Medium | The weekly sync is not scheduled and nothing warns when the copies fall behind | `documentation-rules.md` | Schedule it once the sign-in exists | Open |
| F54 | Medium | Older hub pages written by hand on 31 December are out of date: the workspace "Where every document lives" and "How we work" pages, architecture and tenancy summaries, decisions and feature-plan indexes | Agent Hub | Stale hand-written pages updated 2027-01-02 | Fixed 2027-01-02 |
| F55 | Low | The tool cannot set a document category, and about 80 decision records land flat in the BUILD space | `ahub doc put` | Ask for a category option in Agent Hub | Open |
| F56 | Low | A hub agent profile for Claude is half set up: the tool looks for a token its main configuration does not have | `ahub` on the owner's machine | Reconnect it, or remove the profile | Open |
| F57 | Low | Hub pages sent over MCP were typed by hand. Fixed: the publish run found 148 of 152 already identical and rewrote the other 4 | Agent Hub | None | Fixed 2027-01-01 |
| F58 | Low | The hub copy of the architecture map had one line reworded during typing | `BUILD/architecture` in Agent Hub | Rewritten by the publish run | Fixed 2027-01-01 |
| F59 | Low | The table at the top of the verification history is broken: rows run together on one line and two are repeated | `docs/02-architecture/verification-history.md` | Table repaired | Fixed 2027-01-02 |
| F60 | Low | The hub copy of the rule book is titled "This is NOT the Turborepo you know", because the publish script takes the first heading | `scripts/hub-publish.mjs`, `BUILD/agents` | The publish script skips the tool-managed block when choosing a title; the hub copy changes at the next publish | Fixed 2027-01-02 |
| F61 | High | `ahub backup` saved the database only, so attachments were lost on restore. Fixed in the new Agent Hub build: one archive with the database and files; a live backup restored with every file hash matching | Agent Hub backup | None | Fixed 2027-01-02 |
| F62 | Medium | One live backup was restored on 2027-01-02 (159 documents, 66 tasks; the 152 repository copies identical). Who takes backups, how often and where copies are kept is still not written down | Agent Hub | Routine written in the backup page; owner chose weekly | Fixed 2027-01-02 |
| F63 | Low | Decision records 046 and 048 still say unpaid online orders are not expired. The code now releases their stock and deletes the hold after a day (read in code; the test was not run). The matching Notion risk is still marked open | `docs/adr/046`, `docs/adr/048`, Notion Risks and Gaps | Dated note added to both records; Notion is retired | Fixed 2027-01-02 |
| F64 | High | A per-store limit with an end date never ended for storefront, admin and AI limits: both lookups ignored `expires_at`, so a temporary throttle (Super Admin or the incident runbook) stayed | `packages/domain/src/system/rate-limit.ts`, `ai/limits.ts` | Fixed with a database test. After deploy, any override already past its end date stops applying | Fixed 2027-01-02 |
