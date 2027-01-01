# Templates

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

| For | Use |
|---|---|
| A change record | [`docs/changes/TEMPLATE.md`](../changes/TEMPLATE.md) |
| A decision | [`docs/adr/template.md`](../adr/template.md) |
| A pull request | [`.github/PULL_REQUEST_TEMPLATE.md`](../../.github/PULL_REQUEST_TEMPLATE.md), filled in automatically |
| An audit finding | [`QA-WORKFLOW.md`](../QA-WORKFLOW.md), "Finding format" |

## Feature task

```text
Why:
Scope:
Not in scope:
Done when:
Plan:
Affects stores or data (only if it does):
Rollback (only if not just a revert):
```

## Bug task

```text
Where:
Steps:
Expected:
Actual:
Severity: S1 to S4     Found on: Live or Local
Evidence: (no customer data, no secrets)
```

## Audit task

```text
What changed:
Where to test:
What to check:
What was not checked:
```

## Runbook

```text
Purpose:
Needs (access, owner approval):
Steps:
How to check it worked:
How to undo:
Last tested:
```
