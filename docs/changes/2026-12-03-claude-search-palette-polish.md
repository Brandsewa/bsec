# Search palette: field spacing, row cursor, shortcut hints

- **Date:** 2026-12-03
- **Agent:** claude
- **Branch:** `fix/search-palette-polish` (merged in #355, 4fb3b92e)
- **Area:** ui (both dashboards)
- **Type:** fix
- **Supersedes:** none

## Summary
The search field is a shorter box with space above and below it. Result rows show a pointer instead of the
"not allowed" cursor. The shortcut hints under the results are spaced and aligned as key caps.

## What changed
- `packages/ui/src/command/palette.tsx`: the box around the input carries the border and focus ring.
- `packages/ui/src/styles/base.css`: `[data-disabled="false"]` no longer counts as disabled. `cmdk` writes that
  value on every enabled row, so this also applies to other `cmdk` lists.

## Verification
- `@bs/ui` tests (61), `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`.
- Modern Web Guidance: `dialog`; legacy scan of `packages/ui/src/command`.
- Super Admin in a browser: desktop dark and 375 px light; the row cursor computes to `pointer`.
- Not checked: the store admin in a browser (local web server was broken), Safari, Firefox.
