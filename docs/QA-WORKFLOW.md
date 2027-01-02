# Quality workflow: build, audit, fix, retest

Owner decision, 2026-12-25. Every new feature and every major update is tested by an agent that did not build it,
before it is called finished. The one place to manage it is Agent Hub, space `BQA`, board **Agent audits**.

## Roles

| Role | Who | Does | Never |
|---|---|---|---|
| Builder | Claude Code (or the agent that was assigned the work) | builds, raises the audit task, fixes findings, asks for a retest | audits or accepts its own build |
| Auditor | any agent the owner assigns, other than the builder (today: Google Antigravity) | tests design and behaviour, writes findings on the task | edits code, commits, merges, or "improves" anything |
| Orchestrator | Claude Code | reads the findings, writes the fix plan with causes and tests, reviews and retests the fixer's code, decides when a retest is `ready` | accepts a fix it has not checked |
| Fixer | an agent the owner assigns (today a second Google Antigravity session, never the one that tests) | fixes only what the fix plan lists, in its own worktree, and answers each finding | audits its own work, raises a retest, accepts work, pushes or merges |
| Owner | decides | priorities, which findings to skip, anything on the live site | |

## When a task is required

New feature, major update, or a design change a merchant or shopper will notice. A small fix or a docs, CI or
dependency change does not need one.

## Flow

1. **Builder** finishes, runs the gate, and adds a `BQA` task: status `ready`, type `review`, with the change record, pull
   request, where to test, what changed, what to check and what was not checked.
2. **Auditor** claims it, runs the checklists below, and adds one comment (kind `finding`) per finding. It then submits the
   task with a handoff: Design check (pass, fail, not applicable), Function check (same), devices tested, worst finding,
   and what was not tested.
3. **Builder or orchestrator** accepts the audit if it is complete, or sends it back with what is missing. Accepting
   means the audit was done properly, not that the feature passed.
4. Findings to fix go into a `BUILD` task (or `BUGS`) that links the audit. With a fixer, the orchestrator writes a fix
   plan in `docs/`, the fixer claims the task, fixes only what the plan lists and answers each finding (Fixed in <PR> /
   Not a bug, why / Deferred by owner). Someone other than the fixer accepts it.
5. **Retest:** the builder adds a new `BQA` task, "Retest: ...", covering only the findings and what the fix could break.

A feature is done when its latest audit or retest has no open finding, or the owner parks the rest (comment the reason).
Every S1 and S2 is fixed, and the S3 and S4 the owner wants.
Whether testing happens before or after deploy is the owner's call per release; live-site testing needs the owner's
explicit yes (AGENTS.md section 6, rule 2), so the default is the local install.

## Design checklist

Judge against [`MERCHANT-DESIGN-SYSTEM.md`](MERCHANT-DESIGN-SYSTEM.md) (merchant admin and sign-in) or the store's theme
(storefront), and [`admin-ui-standards.md`](admin-ui-standards.md).

- Widths: 1440 and 1280 desktop, 768 tablet, 375 phone. No sideways page scroll, no clipped or overlapping content.
- Light and dark mode. Text is readable, status colours are clear.
- Consistency: buttons, fields, tables, headings, spacing, icons, radius; no card inside a card; header buttons level with
  the title.
- States: loading, empty, error, long text, many rows, no permission.
- Keyboard only: everything reachable, focus visible, dialogs close with Escape. Forms have real labels.
- Reduced motion on: nothing essential depends on animation.
- Performance: pages open without layout jumps; note anything that feels slow, with the page and the action.

## Function checklist

- Walk every path end to end as the user would, including create, edit, delete, cancel and undo.
- Bad input: empty, too long, wrong format, double click, back button, reload mid-way.
- Roles: owner and a limited staff role see and can do only what they should.
- Two stores: nothing from one store appears in the other.
- Money, stock, tax and emails come out right where the feature touches them.
- Run the relevant tests and paste the counts.

## Finding format (one comment per finding)

```
F1 · S2 · Design
Where: page or route, device, mode
Steps: 1. ... 2. ...
Expected: ...
Actual: ...
Evidence: screenshot or log line (no secrets or customer data)
Builder: (left empty for the builder's answer)
```

Severity: **S1** blocker (data loss, security, money wrong, cannot use); **S2** major (feature broken or badly laid out);
**S3** minor (works, but wrong or inconsistent); **S4** polish.

## Rules for the auditor

- Read `AGENTS.md` first. Use your own worktree or a read-only checkout; never another agent's branch.
- Test on the local install (AGENTS.md section 8) with sample data. No live store, no production, no live payment or
  courier keys.
- Do not change code, data schema, configuration or settings to make something pass.
- Say what you did not test. Never write Passed for something not run.
