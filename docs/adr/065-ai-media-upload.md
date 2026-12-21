# ADR-065: AI apps can upload images to the media library

- **Status:** Accepted
- **Date:** 2026-12-21
- **Plan reference:** extends ADR-050 (rule 9 "no outward effects" is narrowed by decision 3 below), `docs/MCP-PLAN.md`

## Context
A merchant asked ChatGPT to write a blog post with a featured image. The image had to exist in the media library first, and no tool could put it there, so the AI could not finish the job. The same gap exists for Claude and Google Antigravity. ADR-050 rule 9 forbade any tool that fetches a web address, which also rules out the way ChatGPT hands over a file the person attached (a temporary download address).

## Decision
1. **One tool for every app.** `upload_media` (and `update_media_details`) live in the protocol-neutral capability layer, so every connected app sees them. Sources: `url` (public https address; the usual choice for Claude and Antigravity), `base64` (small images), and `file` (ChatGPT's `openai/fileParams` object for a chat attachment). Exactly one source per call.
2. **A new matrix row "Media library"** (read, write; delete is not offered). Upload needs `media.write`, finding images `media.read`; both need the approving user's `content.write`. New rows are off unless switched on; stores that already had product read access keep finding library images (`list_media` moved from the products row to `media.read`, inherited once when the stored matrix has no media row). Uploading never publishes anything: an image is invisible to shoppers until a post, product or page uses it, and that use still follows the existing write and publish rules.
3. **Fetching an address is allowed only for this tool, under a fixed guard** (`packages/domain/src/ai/media-upload.ts`): https on port 443, no credentials, every resolved IP must be public (loopback, private, link-local, CGNAT, multicast and mapped addresses are refused), the connection is pinned to the checked IP, at most 3 redirects each re-checked, 15 s and 10 MB limits. The tool is marked `openWorldHint: true`.
4. **The bytes take the admin's path** (`uploadMediaDirect`): JPEG, PNG, WebP, AVIF, GIF only (never SVG, video or documents), type decided by magic bytes not by name or header, storage quota, derivatives. Alt text is required. Files go to the `ai-uploads` folder.
5. **Audit:** `media.uploaded` / `media.updated` as `actor_type = agent`. The log keeps the source host (or `base64` / `chatgpt-file`), never the full address, which may carry a signed token.

## Consequences
- ADR-050's "AI cannot fetch addresses" no longer holds for this one tool; prompt injection can make an app upload an image from an attacker's address into the merchant's library (not publish it). The matrix switch, size and quota limits, rate limits and audit bound that.
- `list_media` needs `media.read`; the matrix has an eleventh resource, shown in Settings > AI access > Permissions.
- Delete of library images stays an admin task. A later "trash image" tool would be a separate decision.

## Alternatives considered
- **Base64 only:** works for every app, but a model cannot practically emit a multi-megabyte image, and ChatGPT's attachments arrive as an address.
- **Presigned direct upload to R2 handed to the AI:** the AI client cannot be relied on to make a second HTTP call, and the capability layer would expose storage details.
- **Hosts allow-list for addresses:** OpenAI does not publish the download host; an allow-list would break silently. The IP guard protects the server regardless of host.
