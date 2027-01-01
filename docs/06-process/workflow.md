# How work moves

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

**Today:** Agent Hub holds tasks, and **Notion is still the official board** until the cut-over ([plan](../PROJECT-DOCS-PLAN.md) phase 7). Until then follow `AGENTS.md` section 6, including its Notion steps.

## What to work on

1. An agent calls `start` in Agent Hub and takes the task it is given; a person opens their assigned tasks.
2. Nothing assigned: ask the owner. Do not pick your own work from the backlog.

## Spaces

| Key | For |
|---|---|
| PLAN | ideas, roadmap, risks |
| BUILD | new and changed behaviour |
| BUGS | broken behaviour, filed under the screen where a person sees it |
| BQA | audits, human review, owner live checks |
| BOPS | production, backups, security, monitoring |
| BIZ | owner to-dos, legal, providers, marketing |

## Stages

Backlog, ready, in progress, blocked, in review, changes, done (or cancelled).

1. **Intake:** anyone adds to backlog.
2. **Triage:** set space, priority, severity and acceptance. Ready only if someone could start without asking.
3. **Build:** claim it, work in your own worktree, add your line to "In flight" in `progress.md`, comment progress.
4. **Submit:** handoff, what was verified, branch and pull request.
5. **Verify:** a different agent or a person accepts or sends it back. Nobody accepts their own work.
6. **Release:** merge and deploy need the owner's yes.

One claimed task per agent. Clear the review queue before starting new work.

**Priority** (when): P1 now, P2 next, P3 planned, P4 someday. **Severity** (how bad): S1 data loss, security or money wrong; S2 major; S3 minor; S4 polish.
