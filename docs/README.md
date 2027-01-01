# bsec documentation

Start here. This index is being built ([plan](PROJECT-DOCS-PLAN.md)); where a new page is not written yet, the link goes to the document that holds the answer today.

## Find anything

- `pnpm docs:map find <words>`, or read [`MAP.md`](MAP.md).
- Code: `pnpm code:map callers|impact <name>`.

## I want to...

| Question | Read today | Will live in |
|---|---|---|
| Know the rules before changing anything | [`AGENTS.md`](../AGENTS.md) | [06 process](06-process/README.md) |
| Understand the product and its users | [`ARCHITECTURE.md`](ARCHITECTURE.md) section 1 | [01 product](01-product/README.md) |
| Run it locally | [`README.md`](../README.md), `AGENTS.md` section 8 | [00 start here](00-start-here/README.md) |
| See how the system is built | [`ARCHITECTURE.md`](ARCHITECTURE.md), [`SYSTEM-DIAGRAM.md`](SYSTEM-DIAGRAM.md) | [02 architecture](02-architecture/README.md) |
| Know why something was decided | [`adr/`](adr/README.md) | unchanged |
| Write, test and ship a change | `AGENTS.md` sections 3 to 5 | [03 engineering](03-engineering/README.md) |
| Deploy, roll back or recover | [`DEPLOYMENT.md`](../DEPLOYMENT.md), [`infra/runbooks/`](../infra/runbooks/) | [04 operations](04-operations/README.md) |
| Handle security or legal questions | [`SECURITY.md`](../SECURITY.md), [`legal/`](legal/) | [05 security and legal](05-security-legal/README.md) |
| See what is live, what is open | [`progress.md`](../progress.md), [`CHANGELOG.md`](../CHANGELOG.md), Agent Hub | [01 product](01-product/README.md) |
| See what changed recently | [`changes/`](changes/README.md) | unchanged |

## Rules for these pages

- Every fact has one home. Link to it; do not copy it.
- Living documents start with three lines: owner, status (draft, active, retired), last checked (date).
- Agent Hub holds published copies. Edit here, never there.
