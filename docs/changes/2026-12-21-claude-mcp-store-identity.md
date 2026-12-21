# AI access: each store reports its own name to AI apps

- **Date:** 2026-12-21
- **Agent:** claude
- **Branch:** `feat/mcp-store-identity` (not merged yet)
- **Area:** domain (AI session, settings view), mcp adapter, agent-capabilities (overview), contracts, admin (Settings > AI access), docs
- **Type:** feature
- **Supersedes:** none

## Summary
Every store connects to the same address (`/api/mcp`) and the server reported the same name (`brand-sewa-store`) for all of them, so an AI app with two stores connected showed two identical entries. The owner asked for a way to tell stores apart. Chosen: options 1 and 2 below. Option 3 is parked on purpose (see Follow-ups).

## What changed
- `packages/domain/src/ai/identity.ts` (new): `mcpServerName(slug)` (`<slug>-store`, safe characters) and `mcpServerTitle(storeName, domain)`.
- `packages/domain/src/ai/session.ts`: `AgentSession` gains `storeSlug` and `storeDomain` (primary active domain).
- `packages/mcp/src/index.ts`: server `name` and `title` are per store; the instructions name the store and its domain and say every tool acts on that one store only.
- `get_store_overview` also returns `domain`.
- Settings view and contract: `identity { name, storeName, domain }`; Settings > AI access shows "Name for this store in your AI app" with Copy, and the Claude Code, Codex and Antigravity snippets use it. A line tells ChatGPT users to press Refresh after changing permissions.

## Decisions and trade-offs
- The sign-in, never the name, decides which store a call reaches. The name is a label only.
- Apps mostly show the name the merchant typed, so the setup screen suggests the same name; whether an app also shows the server's own name or title varies and is not verified.
- Option 3 (a separate address per store) was NOT built.

## Verification
- Ran: `packages/mcp` tests (8 pass, includes a new initialize test for name, title and instructions), `ai-identity.test.ts` (2 pass), typecheck of domain, mcp, agent-capabilities, admin, web.
- NOT run: real-Postgres suites (no Docker here; CI heavy job) and the settings screen in a browser. The session now reads `domains` inside the tenant transaction; admin code already does the same.
- NOT verified: how Claude, ChatGPT and Antigravity display the new server name.

## Docs updated
- [x] `CHANGELOG.md`, this record. `docs/ARCHITECTURE.md` section 24 line.

## Follow-ups and open questions (kept for later, owner decision 2026-12-21)
- **Option 3, per-store address** (for example `/api/mcp/<store-slug>`): only if a real problem appears, such as one app reusing the first store's sign-in for a second store (apps may save sign-ins per address), or an app that names the entry from the address showing identical names. It needs: the protected-resource metadata path per slug, a refusal when the address slug does not match the token's store, the setup screen and snippets, and tests. Symptoms to watch for: a second store connects but shows the first store's data; two entries with the same label that cannot be renamed.

## Release note
Each store now introduces itself to AI apps by its own name and domain, and Settings > AI access suggests a name to use when you add the store to Claude, ChatGPT or Google Antigravity, so several stores stay easy to tell apart.

## Definition of done
Full gate to be run before push.
