# Issue log: document and small-script fixes

- **Date:** 2027-01-02
- **Agent:** claude
- **Branch:** `docs/issue-log-batch` (merged in #523)
- **Area:** docs, scripts
- **Type:** fix
- **Supersedes:** none

## Summary

Closes ISSUE-LOG F6, F8, F10, F11, F22, F37, F39, F50, F59, F60 and F63, and part of F16. Items needing an owner decision, the production server or a second agent are left open.

- `scripts/check-docs.mjs`: fails when a database table is not named in the data model page.
- `scripts/hub-publish.mjs`: the title no longer comes from the Turborepo block in `AGENTS.md`.
- One stale code comment in `packages/domain/src/admin/payment-providers.ts`; no behaviour change.

## Verification

- `pnpm docs:check`, `pnpm typecheck`, `pnpm lint`; the two script test files.
- The Cashfree, sign-up address and plan name corrections were checked by reading the code, not by running it.

## Release note

Internal only.
