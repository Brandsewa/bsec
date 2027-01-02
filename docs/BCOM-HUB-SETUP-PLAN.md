# BCOM on Agent Hub: setup plan

Status: **approved; phases 1 to 3 done on 2026-12-31** (6 spaces, their task lists, 23 documents, 59 open tasks). Phase 4 (trial) and Phase 5 (cut-over) are not started. Notion was not changed and is still the official board.

Differences from the plan: each space keeps its default list, renamed "Inbox (unsorted)", because the hub will not archive it; `BIZ` has one index document instead of four; historical work was summarised, not moved.
Date: 2026-12-31. Author: Claude.

## 1. Goal

The `BCOM` workspace in Agent Hub becomes the one place where people and agents plan, assign, check and record work on bsec. It replaces the Notion "BCOM Platform OS" for day-to-day work.

## 2. What Agent Hub can do (checked 2026-12-31)

| Area | Available |
|---|---|
| Structure | Workspace > spaces > task lists > tasks > subtasks |
| Spaces | Key of 2 to 10 capitals or digits, unique across the whole hub; optional releases; members with a role per space |
| Task lists | Own lane labels, types, statuses, priorities; custom fields (text, number, select, date, checkbox) |
| Tasks | Priority 1 to 4, type, one or more assignees, dates, dependencies (`blocked_by`), linked documents, branch, PR, commit, comments, subtasks |
| Workflow | backlog, ready, in progress, blocked, in review, changes, done, cancelled. These eight stages are fixed; lane names can change |
| Safety | A claim lasts two hours; nobody accepts their own work; stale edits are refused; secrets are rejected; deleted items stay 30 days |
| Documents | Workspace documents and space documents, markdown, free-text category, revisions |
| Other | Search, notifications and daily email, activity log, attachments (15 MB each) |

### Limits that shape the plan (retried in practice spaces after hub commit 80c029b)

1. **A release takes tasks from its own space only.** Dependencies do work across spaces.
2. **The hub cannot start an agent**, has no GitHub sync (branch and PR are typed by hand) and has no Notion import.
3. **Agents upload images through a one-time link** (works once, 10 minutes); this needs an agent that can run commands.
4. **No action for document folders or task templates.**

Fixed and confirmed: moving a task between lists and spaces; filtering by list and priority; refusal of unknown assignees, unknown field values and password lines; delete (to the recycle bin) and archive; file upload, including the one-time link; removal of field values the new list lacks on a move (noted in a comment); deleting workspace documents; short task lists; the releases flag in the space list.

Not tried: acceptance by a second agent, block and answer, the web app, notifications.

## 3. Before the hub becomes the source of truth

| # | Condition | Who |
|---|---|---|
| P1 | A nightly off-server backup of the hub, with one restore proven. The hub's own status notes say backups sit on the same server as the data | Owner yes, then Claude |
| P2 | Two-factor sign-in on the server dashboard | Owner |
| P3 | Agents for Antigravity, Codex or ZCode connected with their roles | Owner |
| P4 | Human team members invited to the BCOM spaces (when needed) | Owner |

Phases 1 and 2 below are safe to do before P1. The Notion cut-over (Phase 5) is not.

## 4. Where the truth lives

| Information | Home | Hub holds |
|---|---|---|
| Tasks, bugs, test audits, owner to-dos, risks | **Hub** | The record itself |
| Roadmap, feature status, release notes, business documents | **Hub** | The record itself |
| Code, PRs, CI, migrations | GitHub | Links on the task |
| `AGENTS.md`, `ARCHITECTURE.md`, ADRs, change records, runbooks, design system | **GitHub** | A short summary and a link |

Why: coding agents read these files inside their worktrees, CI checks them (`pnpm docs:check`), and they change in the same PR as the code. A second full copy goes out of date.

## 5. Spaces and task lists

Six spaces, all in the `BCOM` workspace. The `Agents Hub` workspace is a demo and is ignored. Space keys are unique across the hub and the demo holds `BUG`, `FEAT`, `OPS` and `QA`, so these keys avoid them.

| Key | Space | Task lists | Releases |
|---|---|---|---|
| `PLAN` | Product and roadmap | Ideas and requests; Roadmap (one task per big feature); Risks | off |
| `BUILD` | Development | Merchant admin; Storefront and customer account; Super Admin; Platform, API and jobs; Payments, shipping and billing; Mobile app; Tech debt and upgrades | on |
| `BUGS` | Bug tracking | Merchant admin; Storefront; Customer account; Super Admin; Platform and jobs; Mobile app | off |
| `BQA` | Testing and review | Agent audits; Human review; Live checks (owner) | off |
| `BOPS` | Operations | Production and deploys; Backups and recovery; Security; Monitoring and incidents | off |
| `BIZ` | Business | Owner to-dos; Legal and tax; Providers and accounts; Marketing site and launch | off |

Rules for placing work:

- Broken behaviour goes in `BUGS`, in the list for the screen where a person sees it.
- New or changed behaviour goes in `BUILD`.
- An idea stays in `PLAN` until it has an acceptance line; then a `BUILD` task is made and linked.

### Fields

| Where | Field | Values |
|---|---|---|
| All lists | Priority (built in) | P1 now, P2 next, P3 planned, P4 someday |
| `BUGS` | Severity | S1 blocker (data loss, security, money wrong), S2 major, S3 minor, S4 polish |
| `BUGS` | Found on | Live, Local |
| `BUILD`, `BUGS` | Evidence | Verified live, Built and tested in code, Read in code only, Needs confirmation |
| `BUILD` | Release state | Not merged, Merged, Live |
| `BQA` | Design check, Function check | Not started, Pass, Fail |

Severity says how bad; priority says when. A checkout or money fault ranks above a worse-looking fault on an internal screen.

### Task body templates

- **Feature:** why; scope; not in scope; acceptance list; plan link.
- **Bug:** where; steps; expected; actual; severity; evidence (no customer data).
- **Audit:** what changed; where to test; what to check; what was not checked.

## 6. How work moves

1. **Intake.** Anyone adds a task to `backlog`.
2. **Triage** (orchestrator): set list, priority, severity, acceptance. Move to `ready` only if someone could start without asking.
3. **Build.** The assigned agent claims it, works in its own worktree, comments progress, and submits with handoff, verification, branch and PR.
4. **Verify.** A different agent or a person accepts, or sends it back.
5. **Audit** (new features and visible changes): a `BQA` task, blocked by the build task, assigned to an agent that did not build it.
6. **Human review** when wanted: a `BQA` "Human review" task assigned to a team member, blocked by the build task.
7. **Release.** Merge and deploy stay with the owner's yes. Set Release state, add the task to the release, write the merchant note.

**Ready** means: clear title, why, acceptance, list, priority.
**Done** means: the gate passed, documents updated, someone else accepted it. "Verified live" only if someone checked production.

Keep at most one claimed task per agent, and clear the review queue before new work: review is where agent teams usually jam.

To hand work over: set the assignee, then start that agent with "Call start and take your task."

## 7. Documents

Categories: Start here, Rules, Product, Architecture, Design, Runbook, Business, History.

### Workspace documents

| Title | Category | Source |
|---|---|---|
| 1. Start here | Start here | New |
| 2. How we work (flow, ready, done, evidence) | Rules | Notion "Session protocol", `AGENTS.md`, this plan |
| 3. Roles and who approves what | Rules | `AGENTS.md` section 6 |
| 4. Safety rules (production, secrets, live store) | Rules | Summary of `AGENTS.md` sections 9 and 10, with link |
| 5. The product, users and journeys | Product | Notion "User Personas, Journeys and Workflows" |
| 6. Where every document lives | Start here | New: index with GitHub links (replaces Docs Library) |

No server addresses, keys, IDs or customer data in any document.

### Space documents

| Space | Documents |
|---|---|
| `PLAN` | Roadmap; What is live today (by module); Build history by month; Decisions register (owner decisions, plus a link to the ADRs); Release notes |
| `BUILD` | Architecture in one page; Data and tenancy in one page; Design system summary; Feature plans index |
| `BUGS` | How to report a bug; Severity and priority |
| `BQA` | Audit workflow and checklists (`docs/QA-WORKFLOW.md`); Local test install |
| `BOPS` | Deploy and release; Roll back; Incidents; Backup and restore (all summaries with links) |
| `BIZ` | Plans and pricing; Legal and compliance list; Tax questions for the accountant; Providers |

The split follows the Diátaxis idea that how-to, reference and explanation are kept apart.

## 8. What moves from Notion

Counted from Notion on 2026-12-31.

| Notion | Amount | Action |
|---|---|---|
| Work Items not done | 21 (one has no title) | Check each against the code and `progress.md`, then create the real ones as tasks |
| Work Items done | about 30 | Not moved; covered by the history document |
| Risks and Gaps, not accepted | 29 | Known gaps to `BUILD` or `BUGS`, owner to-dos to `BIZ`, risks to `PLAN` |
| Quality Board, not finished | 5 (4 ready for testing, 1 ready for retest) | `BQA` tasks |
| Quality Board, passed or parked | 16 | Not moved |
| Features | 32 | One table in "What is live today"; open gaps become tasks |
| Modules | 21 | Headings of the same document |
| Decisions | about 55 | Owner decisions into the register; ADRs linked |
| Docs Library | more than 100 rows | Replaced by "Where every document lives"; historical plans stay in GitHub |
| Change Log | hundreds of rows | Not moved; `docs/changes/` is the record |

Some Notion statuses look stale: the Next.js 16.5 upgrade shows Blocked and embedded checkout shows In progress, but both appear to have shipped. Nothing is copied without a check.

**History** comes from `CHANGELOG.md` (October to December 2026) plus the milestones in `progress.md`.

## 9. Phases

| Phase | Work | Done when |
|---|---|---|
| 1. Structure | 6 spaces, task lists, lane names, fields; test the release limit | Owner has looked through it in the browser |
| 2. Documents | Section 7 | Every document has a source or link and no secrets |
| 3. Backlog | Check and create open tasks | Task count matches the checked list, with skips explained |
| 4. Trial | One real bug and one small feature, two agents, one human review | Both reach done through the hub; problems noted as hub tasks |
| 5. Cut-over (needs P1) | PR to change `AGENTS.md` (section 6 rules 7 to 9, section 7), `docs/QA-WORKFLOW.md` and `pnpm docs:check` if it mentions Notion; mark Notion as read-only history | `main` carries the new rules; no agent is told to use Notion |

Until Phase 5, Notion stays the official board and is not edited differently.

## 10. Hub improvements worth asking for

Not needed to start: releases across spaces, Notion or markdown import, GitHub links, task templates, starting an agent when a task is assigned.

## 11. Decisions for the owner

1. **Truth split (section 4).** Recommended as written. The other choice is to copy every technical document into the hub, which means keeping two copies in step.
2. **Six spaces (section 5).**
3. **Release notes for merchants:** kept in the hub (recommended), as the Notion database is today.
