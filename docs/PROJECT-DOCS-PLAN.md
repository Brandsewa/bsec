# Project documentation and management: plan

Status: **approved by the owner on 2027-01-01**. Author: Claude. Progress: [`doc-register.tsv`](doc-register.tsv) (per file), [`ISSUE-LOG.md`](ISSUE-LOG.md) (what was wrong).

Builds on [`BCOM-HUB-SETUP-PLAN.md`](BCOM-HUB-SETUP-PLAN.md) (Agent Hub spaces and tasks). It changes one thing there: section 4, "where the truth lives" (see section 4 below). Reference used: the owner's "BCOM Platform: Project Documentation and Management Plan".

## 1. Goal

A new person or agent can find out what bsec is, how it is built, how to run it, what exists, what is verified, what is open and how to contribute, without asking anyone.

**Test of success:** an agent with no history gets these ten questions and answers all of them from the documents, naming the file each time.

1. What does the product do, and for whom?
2. How do I run it locally?
3. Which app and package own checkout?
4. How is one store's data kept from another's?
5. Is feature X live, and was it checked?
6. Why was pg-boss chosen?
7. How do I roll back a bad deploy?
8. What should I work on next?
9. When is my work done?
10. What needs the owner's yes?

## 2. What we have today (checked 2027-01-01)

Much of the material exists. The problem is finding it and trusting it.

| Finding | Evidence |
|---|---|
| About 100 files sit flat in `docs/`, with finished plans beside living guides | `docs/` listing |
| The architecture map is about 210 KB, and agents are told to read it second | `docs/ARCHITECTURE.md`, `AGENTS.md` section 1 |
| `README.md` is out of date: no Super Admin or mobile app, several packages missing, and it names the September product plan as the source of truth | `README.md`, `docs/PLAN.html` |
| Two sets of incident and rollback runbooks | `docs/runbooks/`, `infra/runbooks/` |
| Two capacity policies, and one names a different server provider | `docs/runbooks/capacity-policy.md`, `infra/loadtest/CAPACITY-POLICY.md` |
| Notion's home page says email delivery is not live; it is | Notion "BCOM Platform OS", `AGENTS.md` section 8 |
| Agent Hub has its 6 spaces, open tasks and short summary documents, and agents already close tasks there | Agent Hub |
| The hub plans and some other documents are not committed to git | `git status` |
| No single list of features with their verified state | Closest: hub "What is live today", `CHANGELOG.md`, `progress.md` |
| No contributor guide, glossary, threat model or written limits (traffic, recovery time) | repo listing |

## 3. The reference document: what we take

| Reference item | Verdict | For bsec |
|---|---|---|
| Start-here area and documentation index | Take | `docs/README.md` and `docs/00-start-here/` |
| Owner, status and review date on every document | Take, lighter | Three header lines on living documents only |
| ADRs | Have | Keep `docs/adr/` as it is |
| C4 diagrams | Take, levels 1 to 3 only | Mermaid; draws on GitHub and in Agent Hub |
| Multi-tenancy area | Take | One document, drawn from ADR-002 and the audit |
| Ticket fields (17 of them) | Cut down | Why, scope, acceptance, priority, area; tenant and rollback notes only when they apply |
| 10-step workflow | Have, shorter | Hub stages: backlog, ready, in progress, review, changes, done |
| Runbook template | Take | Purpose, steps, check, rollback, last tested |
| OpenAPI as the API contract | Skip for now | Zod and oRPC contracts are the source of truth; generate OpenAPI only when outsiders need an API |
| `services/`, `tenant-console`, top-level `tests/`, Terraform, Kubernetes | Skip | Modular monolith on Coolify; tests sit beside the code (ADR-001) |
| Code of conduct, on-call rota, access-review records, penetration reports | Later | When the team grows; penetration test is already in the go-live plan |
| Threat model, limits and recovery targets, glossary, `CONTRIBUTING.md` | **Missing; write them** | Phases 2 to 4 |

Outside guidance used: [Diátaxis](https://diataxis.fr/) (keep how-to, reference and explanation apart), docs kept in the repository and reviewed with the code, the C4 model with ADRs, [DORA on documentation quality](https://dora.dev/capabilities/documentation-quality/) (findable, reliable, current), and short agent entry files that link out instead of repeating.

## 4. Where everything lives

**Rule: every fact has one master. Copies are published from it and never edited.**

| Information | Master | Copy |
|---|---|---|
| Technical documents, runbooks, decisions | Repository (local) | Agent Hub, published one way, stamped with source file and commit; synced weekly and after a large round of changes |
| Change records | Repository (local) | Not copied one by one; the feature register and release notes carry them to the hub |
| Tasks, bugs, audits, roadmap, risks, owner to-dos | Agent Hub | Nightly export kept locally |
| Business documents (pricing, providers, legal working notes, security findings) | Agent Hub | Local folder **outside** the repository, because the repository is public |
| Code, pull requests, CI | GitHub | Links on hub tasks |

Two editable copies of one document drift apart within weeks, as the Notion pages did. A one-way copy gives you both places without that.

```mermaid
flowchart LR
  subgraph Local["Local repository (master for technical docs)"]
    A[AGENTS.md: rules] --> I[docs/README.md: index]
    I --> S[00 start here]
    I --> P[01 product]
    I --> R[02 architecture]
    I --> E[03 engineering]
    I --> O[04 operations]
    I --> X[05 security and legal]
    I --> W[06 process]
  end
  subgraph Hub["Agent Hub (master for work)"]
    T[Tasks, bugs, audits]
    M[Roadmap, risks, business]
    C[Published document copies]
  end
  Local -- publish, one way --> C
  T -- branch and PR --> G[GitHub: code and CI]
  G -- change record --> Local
  N[Notion] -. read once, then read-only .-> Hub
```

## 5. Target structure

Built beside what exists, inside the repository, so agents see it in their worktree and CI checks it.

```text
README.md                 front page, short, points to docs/README.md
AGENTS.md                 rules only, made shorter
CONTRIBUTING.md           new
docs/
├── README.md             index: "I want to..." table
├── 00-start-here/        onboarding, local-development, repository-map, glossary, who-does-what
├── 01-product/           overview, users-and-journeys, feature-register, releases, limits-and-targets
├── 02-architecture/      system-context, containers, tenancy-and-security, data-model,
│                         auth-and-permissions, api, jobs-and-caching, integrations
├── 03-engineering/       conventions, testing, ci, design-system, web-platform
├── 04-operations/        environments, deploy, rollback, incidents, backup-restore,
│                         tenant-restore, monitoring
├── 05-security-legal/    threat-model, secrets, privacy, legal
├── 06-process/           workflow, templates, definition-of-done, quality-audit, documentation-rules
├── ARCHITECTURE.md       stays at this path; becomes a short map into 02
├── adr/                  unchanged
├── changes/              unchanged (never rewritten)
└── archive/              finished plans, prompts and hand-offs
```

Moving files is the risky part: several hundred change records, code comments and `pnpm docs:check` refer to current paths. So new documents are written first, old files move last, and a moved file leaves a one-line pointer at its old path.

## 6. Feature register

`docs/01-product/feature-register.md`, oldest first, one row per feature, published to the `PLAN` space.

| Month | Feature | Area | PR | State | Evidence | Records |
|---|---|---|---|---|---|---|

- **State:** planned, built, merged, live, on hold.
- **Evidence:** checked live, tested in code, read in code only, unconfirmed.
- Sources: `CHANGELOG.md`, `progress.md`, the change records, the Notion Features and Quality Board databases.
- A script makes the first draft from the change records; a person or second agent checks the evidence column. Nothing is marked "checked live" without a named check.
- After that, a merged feature adds its row in the same pull request.
- History stays a document. Hub releases are used from now on, not back-filled.

## 7. File map and tracking

So that nobody has to open every file to find one:

- `pnpm docs:map find <words>` searches titles, headings and summaries of every document as it is now.
- [`MAP.md`](MAP.md) is the same list written out, one line per file, for reading and for the hub copy. `pnpm docs:map build` rewrites it; run it with each documentation change and each weekly sync.
- [`doc-register.tsv`](doc-register.tsv) records what has been read, where it goes and a one-line summary. A file with no row is unread.
- Code has its own map already: `pnpm code:map`.

A third-party graph tool (Graphify) was tried and removed on 2026-12-23 because it gave no clear gain over the architecture map and search. This map is a small script in the repository instead.

## 8. Weekly sync to Agent Hub

`pnpm docs:publish` (built in phase 6, see [documentation rules](06-process/documentation-rules.md)). The publishing step removes internal IDs and server addresses (finding F7). Compare each published document's stamped commit with the file's latest commit, publish the ones that changed, rebuild `MAP.md`. Run it weekly, and earlier after a large round of changes. Change records are not copied one by one.

## 9. Keeping this plan honest

The plan changes when reading shows it should. Each change is a row in [`ISSUE-LOG.md`](ISSUE-LOG.md) and an edit here in the same commit.

## 10. Phases

Each phase is one pull request (hub-only phases: a set of hub tasks), built by one agent and checked by another.

| Phase | Work | Done when |
|---|---|---|
| 0. Agree and protect | Owner answers section 8; commit the untracked plans; start the hub's off-server backup (task `BOPS-1`) | Plan approved |
| 1. Skeleton | Folders, index, document header and templates, `docs:check` learns the new structure | Every folder has a purpose line; CI passes |
| 2. Start here and product | Onboarding, local development, repository map, glossary, overview, feature register; fix `README.md` | Questions 1, 2, 3 and 5 answered |
| 3. Operations and security | One set of runbooks; environments; threat model; limits and recovery targets | Question 7 answered; no duplicate runbooks |
| 4. Architecture | Split `ARCHITECTURE.md`, checked against the code as it moves; C4 diagrams; tenancy, data, auth, API, jobs | Questions 4 and 6 answered |
| 5. Process and tidy | Engineering and process pages, `CONTRIBUTING.md`, shorter `AGENTS.md`; archive finished plans | Questions 8, 9 and 10 answered |
| 6. Publish to the hub | Documents into their spaces; publishing step; register and release notes | Hub copies match the repository |
| 7. Notion cut-over (rules changed 2027-01-02, on the branch) | Only after one hub restore is proven: move what is left, change the rules, mark Notion read-only | No rule tells an agent to use Notion |
| 8. Keep it true | Docs part of definition of done; monthly review of owners and stale dates | Ten-question test passes with a fresh agent |

Order changed on 2027-01-01: operations now comes before architecture, because reading showed runbooks that contradict each other (F2, F3), which matters during an incident.

To check before phase 6: whether publishing can be scripted (hub HTTP access and token) or must be done by an agent, and the hub's size limit per document. Hub documents have no folders, so spaces and categories carry the grouping.

## 11. Owner decisions (2027-01-01)

1. The repository is the master for technical documents; Agent Hub is the master for work.
2. Agent Hub also holds a copy of the technical documents, updated weekly or after many changes.
3. Old documents are read one by one and tracked; the plan is adjusted as findings come up.
4. A file map is built and kept up to date.

Assumed, not yet said: the structure lives inside this repository, and new business documents stay out of it because it is public.
