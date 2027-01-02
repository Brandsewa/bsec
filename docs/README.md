# bsec documentation

Start here. The pages are being written area by area ([plan](PROJECT-DOCS-PLAN.md)).

## Find anything

- `pnpm docs:map find <words>`, or read [`MAP.md`](MAP.md).
- Code: `pnpm code:map callers|impact <name>`.

## I want to...

| Question | Go to |
|---|---|
| I am new here | [Onboarding](00-start-here/onboarding.md) |
| What is the product and who uses it? | [Overview](01-product/overview.md), [users](01-product/users-and-journeys.md) |
| What exists, and was it checked? | [Feature register](01-product/feature-register.md) |
| How do I run it? | [Local development](00-start-here/local-development.md) |
| Where is the code for something? | [Repository map](00-start-here/repository-map.md) |
| What do the words mean? | [Glossary](00-start-here/glossary.md) |
| What may I do without asking? | [Who does what](00-start-here/who-does-what.md), [`AGENTS.md`](../AGENTS.md) |
| What are the limits and recovery targets? | [Limits and targets](01-product/limits-and-targets.md) |
| What changed lately? | [Releases](01-product/releases.md), [`changes/`](changes/README.md) |
| How is the system built? | [Architecture](02-architecture/README.md), [one-page map](ARCHITECTURE.md), [system diagram](SYSTEM-DIAGRAM.md) |
| Why was something decided? | [`adr/`](adr/README.md) |
| How do I write and test a change? | [Engineering](03-engineering/README.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md) |
| What should I work on, and when is it done? | [How work moves](06-process/workflow.md), [definition of done](06-process/definition-of-done.md) |
| Old plans and prompts | [Archive](archive/README.md) |
| Deploy, roll back, recover | [Operations](04-operations/README.md) |
| Security, secrets, privacy, legal | [Security and legal](05-security-legal/README.md) |
| What is wrong or unfinished? | [Issue log](ISSUE-LOG.md) |

## Rules for these pages

- Every fact has one home. Link to it; do not copy it.
- Living documents start with three lines: owner, status (draft, active, retired), last checked (date).
- Agent Hub holds published copies. Edit here, never there.
