# Document the default local test install and Docker engine

- **Date:** 2026-12-24
- **Agent:** claude
- **Branch:** `docs/local-test-install` (not merged yet)
- **Area:** docs
- **Type:** docs
- **Supersedes:** none

## Summary
Docker Desktop on the owner's machine kept failing to start on the Docker VMM engine. It now runs on WSL 2, and a fresh local install replaces the old one. `AGENTS.md` section 8 tells every agent to use it.

## Release note
Internal only. Developer setup.

## What changed
- `AGENTS.md` section 8: new "Default local test install" notes.
- Outside the repo: `local.ps1` (start, stop, status, update). The old VMM disk was deleted at the owner's request; older database dumps were kept.

## Decisions and trade-offs
- Stay on Docker Desktop with WSL 2. Kiri 0.3.2 passed the shared-database tests but hung Testcontainers (a `docker exec` stream from Node never closed); newer versions are untested.
- Production data is not copied into the local install.

## Verification
- Ran on WSL 2: `@bs/db` integration tests 28 pass (shared server and Testcontainers), selected `@bs/domain` integration tests 2589 pass, migrate image build and migrations pass.
- Exercised: `local.ps1 start`, `status` and `stop`; the five apps answered health or page requests; merchant and Super Admin sign-in accepted through the API.
- NOT verified: sign-in through the screens, `local.ps1 update`, long-term Docker start reliability.
- Modern Web Guidance: not applicable.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [ ] `progress.md` not needed

## Follow-ups and open questions
- Retry Kiri only if Docker Desktop fails again.

## Definition of done
Docs only: `pnpm docs:check`; no secrets or generated files in the diff.
