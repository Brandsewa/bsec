# AI access: upload images to the media library from any AI app

- **Date:** 2026-12-21
- **Agent:** claude
- **Branch:** `feat/ai-media-upload` (not merged yet)
- **Area:** domain (AI matrix, media upload), agent-capabilities, mcp adapter, contracts, admin (Settings > AI access), docs
- **Type:** feature
- **Supersedes:** none

## Summary
The owner's ChatGPT test could write a blog post but could not attach a featured image (no upload tool) or publish it (the store's Allow publishing switch was off). Every connected app (Claude, ChatGPT, Antigravity, any other) now has `upload_media`, `update_media_details` and `list_media`, controlled by a new Media library row in the permission matrix. ADR-065.

## What changed
- `packages/domain/src/ai/matrix.ts`: resource `media` (read, write toggles; delete not applicable), permission `content.write`; stores whose stored matrix has no media row and allow product read keep finding images (inherited once).
- `packages/domain/src/ai/media-upload.ts` (new): `uploadMediaForAgent` (url, base64 or ChatGPT file), guarded address fetch (https/443, public IPs only, IP pinning, 3 redirects, 15 s, 10 MB), real image-type check, then the admin's `uploadMediaDirect` into folder `ai-uploads`.
- `packages/agent-capabilities/src/capabilities/media-library.ts` (new): `list_media` (moved from products to `media.read`), `upload_media` (alt text required, `openWorldHint`), `update_media_details`; capability type gains `meta` and `annotations.openWorld`.
- `packages/mcp/src/index.ts`: passes `_meta` (ChatGPT `openai/fileParams: ["file"]`) and `openWorldHint` through.
- Contracts and admin: Media library row in Permissions, a note that all apps get the same tools.
- Docs: ADR-065 (+ index), `docs/MCP-CHATGPT.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md`.

## Decisions and trade-offs
- URL fetching narrows ADR-050 rule 9 for this one tool, under a fixed guard (no host allow-list: OpenAI does not publish its download host).
- No delete or trash tool for images; removing images stays an admin task.
- Publishing stays a separate switch on purpose: this change does not turn it on. The "does not have access to publish" answer was that switch (Settings > AI access > Permissions > Allow publishing).

## Verification
- Ran: `ai-media-upload.test.ts` and `ai-matrix.test.ts` (14 pass); typecheck of domain, agent-capabilities, mcp; a manual run of the real fetch against a public image and a 404 (works, pinned lookup).
- Added `packages/agent-capabilities/test/media-upload.int.test.ts` (real Postgres and local storage): base64 upload, list, featured image on a draft post, publish refused without the switch, SVG/PDF/exe refused, private addresses refused, alt edit, audit row. **NOT run**: no Docker here; CI heavy job.
- NOT verified: a real upload from ChatGPT (the `file` field shape follows developers.openai.com/apps-sdk/reference), Claude or Antigravity; the admin Permissions screen in a browser.

## Docs updated
- [x] `docs/adr/065-ai-media-upload.md`, `docs/ARCHITECTURE.md`, `docs/MCP-CHATGPT.md`, `CHANGELOG.md`

## Follow-ups and open questions
- Owner: in Settings > AI access turn on Media library (write) and, if wanted, Allow publishing. Existing connections pick it up on the next call; clients may need to reconnect to refresh their tool list.
- ChatGPT may cache the tool list: remove and re-add the app (or press Refresh) after deploy.
- Possible later: trash image tool, video and PDF upload.

## Release note
AI apps connected to your store (Claude, ChatGPT, Google Antigravity and others) can now upload images to your Media library, with a new Media library switch in Settings > AI access. Uploaded images stay hidden until used, and publishing still needs the Allow publishing switch.

## Definition of done
Full gate not run locally; see Verification.
