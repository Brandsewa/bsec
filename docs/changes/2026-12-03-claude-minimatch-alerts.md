# minimatch security alerts

- **Date:** 2026-12-03
- **Agent:** Claude
- **Branch:** `fix/minimatch-alerts` (merged in #354, dd45bb07)
- **Area:** dependencies, docs
- **Type:** fix
- **Supersedes:** none

## Summary

Dependabot alerts 67 (high) and 68 (medium) on `minimatch`. The update job failed because our own override in
`pnpm-workspace.yaml` held `@ts-morph/common` on 11.0.1. The override now forces anything from 9 up to 11.0.7 onto
11.0.9, which the lockfile already used elsewhere. `minimatch` 5.1.9 is outside the affected ranges and unchanged.

Also records the merge of #353 and removes its "In flight" line.

## Verification

`pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check` and the pre-push gate (see the pull request).
