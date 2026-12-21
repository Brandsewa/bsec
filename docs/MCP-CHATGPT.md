# AI access: ChatGPT and Codex

Built 2026-12-21. Same endpoint, permissions matrix and audit as Claude and Antigravity (ADR-050, `docs/MCP-PLAN.md`). Source: developers.openai.com/apps-sdk/build/auth.

- Discovery: protected resource metadata (RFC 9728) and authorization server metadata (RFC 8414) at `/.well-known/*`; PKCE S256; public client (`none`).
- Client: ChatGPT prefers a Client ID Metadata Document at `https://chatgpt.com/oauth/client.json` (or `.../oauth/{callback_id}/client.json`). It lists token auth methods only; we choose `none`.
- Redirect: `https://chatgpt.com/connector_platform_oauth_redirect` (stable, needs RFC 9207) or `https://chatgpt.com/connector/oauth/{callback_id}`.
- RFC 9207: metadata `authorization_response_iss_parameter_supported: true`; every authorization response (success and error) carries `iss` equal to the issuer exactly.
- `resource` is validated on authorize and token; tokens are audience-bound to `/api/mcp`.
- Merchant steps: ChatGPT Settings > Apps > Developer mode > Create app > MCP URL + OAuth. Codex: `codex mcp add store --url <address>` then `codex mcp login store`.
- Env: an explicit `AI_OAUTH_CIMD_HOSTS` / `AI_OAUTH_REDIRECT_URIS` replaces defaults; include `chatgpt.com` and the stable callback.

## Images and publishing (2026-12-21)
- `upload_media` is a normal tool for every app (ADR-065). ChatGPT passes an attached image in `file` (declared with `_meta["openai/fileParams"]`); Claude and Antigravity use `url` or `base64`.
- It needs Settings > AI access > Permissions > **Media library > Write**. A post that uses the image can be created as a draft; making it live also needs the store's **Allow publishing** switch (otherwise the AI says it has no access to publish).
