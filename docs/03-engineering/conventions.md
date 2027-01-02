# Code conventions

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

The binding rules are [`AGENTS.md`](../../AGENTS.md) sections 2 (security and correctness) and 3 (conventions). This page is where to look next.

| Doing this | Read |
|---|---|
| A new admin action | contract, handler, domain service, in that order; `pnpm scaffold:admin-procedure <area> <name>` |
| Changing shared code | `pnpm code:map impact <name>` first |
| A new table or migration | [`migrations.md`](../migrations.md), [data model](../02-architecture/data-model.md) |
| A new job | [jobs and caching](../02-architecture/jobs-and-caching.md) |
| A new block | [blocks and themes](../02-architecture/blocks-and-themes.md) |
| A screen | [design system](design-system.md), [web platform](web-platform.md) |
