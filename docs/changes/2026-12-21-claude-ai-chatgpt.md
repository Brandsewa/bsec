# AI access: connect ChatGPT and Codex

- **Date:** 2026-12-21
- **Agent:** claude
- **Branch:** `feat/ai-chatgpt` (not merged yet)
- **Area:** domain (OAuth), web (approve/deny), mcp (origins), admin (Settings > AI access), docs
- **Type:** feature
- **Supersedes:** none

## Summary
ChatGPT and Codex could not connect: the owner's first try failed with "client metadata URL is on chatgpt.com, which the server's approved-host list does not allow". `chatgpt.com` is now an approved client-metadata host, and the other parts of OpenAI's MCP sign-in contract (developers.openai.com/apps-sdk/build/auth, read 2026-12-21) are met.

## What changed
- `packages/domain/src/ai/oauth.ts`:
  - `chatgpt.com` joins the default CIMD hosts; `https://chatgpt.com/connector_platform_oauth_redirect` joins the default redirect list; per-connector callbacks `https://chatgpt.com/connector/oauth/{id}` (id `[A-Za-z0-9_-]{1,128}`) are accepted by exact pattern, always (also when `AI_OAUTH_REDIRECT_URIS` is set).
  - ChatGPT's metadata document lists no `redirect_uris` (and may omit `client_id`): for a `https://chatgpt.com/oauth/...` client we use the stable callback and match the per-connector form by pattern. A present `client_id` must still equal the URL. Client name is "ChatGPT".
  - RFC 9207: authorization server metadata now sets `authorization_response_iss_parameter_supported: true`; approve and deny redirects carry `iss` = issuer (new optional `issuer` argument; `apps/web/src/server/api.ts` passes `aiBase()`). ChatGPT rejects responses without a matching `iss`.
- `packages/mcp/src/index.ts`: `https://chatgpt.com` joins the allowed browser origins.
- Settings > AI access: new ChatGPT tab (steps, Codex commands).
- Docs: `docs/MCP-CHATGPT.md`, `docs/ARCHITECTURE.md` env line, `CHANGELOG.md`.

## Decisions and trade-offs
- Token auth stays `none` + PKCE S256. ChatGPT's document offers `none` and `private_key_jwt`; the intersection is `none`, so no key handling is added.
- Per-connector callbacks are matched by pattern on a fixed host, not stored, because the id is created per app and not known in advance.

## Verification
- Ran: `@bs/mcp` tests 7 pass; `tsc` for domain, web and admin shows no error in the changed files (pre-existing errors in other files were on a stale install; after `pnpm install --frozen-lockfile` the mcp suite passes).
- Added a real-database test in `ai-access.int.test.ts` (ChatGPT CIMD, both callbacks, `iss` on approve and deny, look-alike callbacks refused). **NOT run**: no Docker/Postgres on this machine (testcontainers failed at setup). Run `pnpm --filter @bs/domain test:heavy` or CI.
- NOT verified: a real ChatGPT or Codex sign-in. Needs the deploy.

## Docs updated
- [x] `docs/MCP-CHATGPT.md` (new), `docs/ARCHITECTURE.md`, `CHANGELOG.md`
- [x] ADR not needed (extends ADR-050)

## Follow-ups and open questions
- Owner: if Coolify sets `AI_OAUTH_CIMD_HOSTS` or `AI_OAUTH_REDIRECT_URIS`, add `chatgpt.com` and the stable callback there (explicit values replace defaults). The error in the report suggests the default list is in use or the env must be updated.
- Cloudflare must not challenge OpenAI egress on `/api/mcp`, `/api/oauth/*`, `/.well-known/*`.
- After deploy: connect ChatGPT (Developer mode) once and Codex once.
- Codex's CLI uses loopback callbacks (already allowed); its CIMD URL was not documented, so only the chatgpt.com host is trusted.

## Release note
Store owners can now connect ChatGPT (and Codex) to their store from Settings > AI access, the same way as Claude. You choose what it may see and change.

## Definition of done
Gate (full) not run locally; see Verification.
