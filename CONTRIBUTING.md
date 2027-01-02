# Contributing to bsec

For people and coding agents. The repository is private in spirit: public for the development period, all rights reserved ([`LICENSE`](LICENSE)). Outside contributions are not being sought.

**[`AGENTS.md`](AGENTS.md) is the rule book.** This page is the path through it.

## 1. Get set up

Read [onboarding](docs/00-start-here/onboarding.md), then [local development](docs/00-start-here/local-development.md). Node 26.15, pnpm 10.34.5, Docker.

## 2. Take a task

See [how work moves](docs/06-process/workflow.md). Check "In flight" in [`progress.md`](progress.md) so two people do not edit the same files.

## 3. Make the change

- Your own git worktree and a branch (`feat/...`, `fix/...`, `docs/...`).
- [Conventions](docs/03-engineering/conventions.md). Screens also follow the [design system](docs/03-engineering/design-system.md) and [web platform rules](docs/03-engineering/web-platform.md).
- Small commits: `feat(themes): ...`, `fix(web): ...`. Stage files by name.

## 4. Check it

`pnpm gate:quick`, and the tests for what you touched: [testing](docs/03-engineering/testing.md).

## 5. Hand it over

- A [change record](docs/changes/README.md), and the pull request template filled in.
- The [definition of done](docs/06-process/definition-of-done.md).
- Someone else reviews. **A merge to `main` deploys to production**, and needs the owner's yes.

## Never

Commit secrets or customer data; test on the live store; touch production without the owner's yes (`AGENTS.md` sections 9 and 10).

Security reports: [`SECURITY.md`](SECURITY.md).
