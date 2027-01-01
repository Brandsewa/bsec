# Onboarding

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

For a new person or a new agent.

## Read in this order (about half an hour)

1. [Product overview](../01-product/overview.md): what bsec is.
2. [Who does what](who-does-what.md): roles, and what needs the owner's yes.
3. [`AGENTS.md`](../../AGENTS.md): the rules. Binding for people too.
4. [Repository map](repository-map.md), then [local development](local-development.md).
5. [Feature register](../01-product/feature-register.md): what already exists.
6. For your area only: the sections of [`ARCHITECTURE.md`](../ARCHITECTURE.md) and its [decisions](../adr/README.md). Do not read the whole architecture file.

Words you do not know are in the [glossary](glossary.md). To find a document: `pnpm docs:map find <words>`.

## Your first task

1. Take a task that is assigned to you, or ask for one. Work is tracked in Agent Hub; Notion is still the official board until the cut-over in the [plan](../PROJECT-DOCS-PLAN.md).
2. Check who else is in that area: "In flight" in [`progress.md`](../../progress.md) and the newest files in [`changes/`](../changes/README.md).
3. Work in your own git worktree and branch. Add your line to "In flight".
4. Before changing shared code: `pnpm code:map impact <name>`.
5. Before pushing: the gate in `AGENTS.md` section 4. Then a change record.

Done means `AGENTS.md` section 7, and for a new feature a second agent's audit ([`QA-WORKFLOW.md`](../QA-WORKFLOW.md)).
