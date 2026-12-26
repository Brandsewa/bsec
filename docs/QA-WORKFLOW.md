# Quality workflow: build, audit, fix, retest

Owner decision, 2026-12-25. Every new feature and every major update is tested by an agent that did not build it,
before it is called finished. The one place to manage it is the Notion **Quality Board** (BCOM Platform OS > Quality Board).

## Roles

| Role | Who | Does | Never |
|---|---|---|---|
| Builder | Claude Code (or the agent that was assigned the work) | builds, raises the board task, fixes findings, asks for a retest | marks its own task Passed |
| Auditor | any agent the owner assigns, other than the builder (today: Google Antigravity) | tests design and behaviour, writes findings on the task | edits code, commits, merges, or "improves" anything |
| Orchestrator | Claude Code | reads the findings, writes the fix plan with causes and tests, reviews and retests the fixer's code, decides when a task is `Ready for retest` | accepts a fix it has not checked |
| Fixer | an agent the owner assigns (today a second Google Antigravity session, never the one that tests) | fixes only what the fix plan lists, in its own worktree, and answers each finding | tests its own work for the board, sets `Ready for retest` or `Passed`, pushes or merges |
| Owner | decides | priorities, which findings to skip, anything on the live site | |

## When a task is required

New feature, major update, or a design change a merchant or shopper will notice. A small fix or a docs, CI or
dependency change does not need one.

## Flow

1. **Builder** finishes, runs the gate, and adds a task: status `Ready for testing`, with release type, area, change record,
   pull request, where to test, and on the task page: what changed, what to check, what was not checked.
2. **Auditor** sets `Testing`, runs the checklist below, writes findings on the task page, fills Design check, Function
   check, Devices tested and Worst finding, then sets `Findings to fix` (any finding) or `Passed` (none).
   With a fixer: the orchestrator writes a fix plan in `docs/`, the fixer sets `Fixing` and does the fixes in step 3, the orchestrator
   reviews and brings them into the tested branch, and then sets `Ready for retest`.
3. **Builder** sets `Fixing`, fixes every S1 and S2 and the S3/S4 the owner wants, answers each finding
   (Fixed in <PR> / Not a bug, why / Deferred by owner), then sets `Ready for retest`.
4. **Auditor** retests only the findings and what the fix could break, then sets `Passed` or back to `Findings to fix`.

A feature is done when its task is `Passed`, or the owner parks the rest (`Parked`, with the reason on the task).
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

## Finding format (one block per finding, on the task page)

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
