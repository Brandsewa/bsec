# Starter About, Privacy and Terms pages open again

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `fix/starter-pages` (not merged yet)
- **Area:** blocks, domain
- **Type:** fix
- **Supersedes:** none

## Summary
New stores' starter pages were written with a `Content` block that is not a block type, so `/pages/about`,
`/pages/privacy` and `/pages/terms` answered "not found" and the builder could not edit them.

## Release note
The About, Privacy and Terms pages created with your store now open. Check their starter wording under Online Store >
Pages and replace it with your own.

## What changed
- A saved `Content` block is read as a Section with a heading and a text block, so existing stores need no migration.
- New stores are written in those blocks directly.

## Decisions and trade-offs
Pages that answered "not found" on existing stores become visible with their placeholder wording (owner asked for the fix).

## Verification
- Ran: `pnpm turbo run typecheck lint build`; `@bs/blocks` (336); domain provisioning, theme-update, signup-pipeline,
  themes, isolation and platform-deletion.
- NOT verified: the pages in a browser after the fix.
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `CHANGELOG.md`; architecture, ADR and `DEPLOYMENT.md` not needed

## Follow-ups and open questions
- None.

## Definition of done
Gate as above; test added; no secrets or generated files.
