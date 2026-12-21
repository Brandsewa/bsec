import { z } from "zod";
import { AgentUploadError, listMedia, updateMedia, uploadMediaForAgent, writeAgentAudit } from "@bs/domain";
import { CapabilityError } from "../errors.ts";
import { defineCapability } from "../types.ts";
import { Id } from "./products.ts";

/** What the AI gets back about an image: enough to use it (id, address) and to describe it. Never storage keys or internals. */
function shapeImage(m: { id: string; filename?: string | null | undefined; title?: string | null | undefined; alt?: string | null | undefined; mime: string; bytes: number; width?: number | null | undefined; height?: number | null | undefined; url?: string | undefined; usageCount?: number | undefined }) {
  return { id: m.id, name: m.filename ?? m.title ?? null, alt: m.alt ?? null, mime: m.mime, bytes: m.bytes, width: m.width ?? null, height: m.height ?? null, url: m.url, usedIn: m.usageCount ?? 0 };
}

export const listMediaCap = defineCapability({
  name: "list_media",
  title: "List library images",
  description:
    "Images in the store's media library, with ids. Use an id as a blog post's featuredImageMediaId, a product image (add_product_image), a category or collection image, and so on. To add a new image first, use upload_media.",
  resource: "media",
  action: "read",
  kind: "read",
  userText: true,
  annotations: { readOnly: true, destructive: false, idempotent: true },
  input: z.object({ search: z.string().max(100).optional().describe("Text to look for in the file name or title."), limit: z.number().int().min(1).max(50).optional() }),
  async handler({ rt, session }, input) {
    const r = await listMedia(rt, session.ctx, { q: input.search, kinds: ["image"], limit: input.limit ?? 20 });
    return r.items.map(shapeImage);
  },
});

/** ChatGPT hands over a file the person attached as this object (developers.openai.com/apps-sdk/reference, openai/fileParams). */
const ChatGptFile = z.object({
  download_url: z.string().max(4000).describe("Temporary download address of the attached file."),
  file_id: z.string().max(300),
  mime_type: z.string().max(100).optional(),
  file_name: z.string().max(300).optional(),
});

export const uploadMediaCap = defineCapability({
  name: "upload_media",
  title: "Upload an image to the media library",
  description:
    "Adds one image (JPEG, PNG, WebP, AVIF or GIF, up to 10 MB) to the store's media library and returns its id and address. The image is NOT shown to shoppers until you use it: for example pass the id as featuredImageMediaId to create_blog_post or update_blog_post, or to add_product_image. " +
    "Works the same for every AI app. Give exactly one source: `url` (a public https address of the image; the usual choice for Claude, Google Antigravity and others), `base64` (the image data; only for small images), or `file` (ChatGPT only: an image the person attached to the chat). " +
    "Always write a short, honest alt text that describes the picture. Do not upload pictures you are not sure the store may use.",
  resource: "media",
  action: "write",
  kind: "write",
  annotations: { readOnly: false, destructive: false, idempotent: false, openWorld: true },
  meta: { "openai/fileParams": ["file"] },
  input: z.object({
    file: ChatGptFile.optional().describe("ChatGPT only: the image the person attached to the chat."),
    url: z.string().url().max(2000).optional().describe("A public https address of the image (standard port, no login)."),
    base64: z.string().max(14_000_000).optional().describe("The image bytes as base64 (a data: prefix is allowed). Use url or file for anything large."),
    filename: z.string().max(120).optional().describe("A descriptive file name, for example summer-sale-banner.jpg. The extension is set from the real image type."),
    alt: z.string().min(1).max(300).describe("Alt text: what the image shows, for people who cannot see it and for search engines."),
    title: z.string().max(200).optional().describe("A title for the library entry."),
  }),
  async handler(env, input) {
    try {
      const { item, source } = await uploadMediaForAgent(env.rt, env.session.ctx, {
        url: input.url,
        base64: input.base64,
        file: input.file,
        filename: input.filename,
        alt: input.alt,
        title: input.title,
      });
      // The address of a remote image can carry a signed token, so the log keeps only where it came from.
      await writeAgentAudit(env.rt, env.session, { action: "media.uploaded", targetType: "media", targetId: item.id, after: { filename: item.filename, mime: item.mime, bytes: item.bytes, source } });
      return shapeImage(item);
    } catch (err) {
      if (err instanceof AgentUploadError) throw new CapabilityError("invalid_input", err.message);
      throw err;
    }
  },
});

export const updateMediaDetailsCap = defineCapability({
  name: "update_media_details",
  title: "Edit a library image's alt text or title",
  description: "Changes only the fields you pass for one library image (alt text, title, caption). It does not change the picture itself.",
  resource: "media",
  action: "write",
  kind: "write",
  annotations: { readOnly: false, destructive: false, idempotent: true },
  input: z.object({ id: Id, alt: z.string().max(300).optional(), title: z.string().max(200).optional(), caption: z.string().max(500).optional() }),
  async handler(env, input) {
    if (input.alt === undefined && input.title === undefined && input.caption === undefined) throw new CapabilityError("invalid_input", "Pass at least one of alt, title or caption.");
    const item = await updateMedia(env.rt, env.session.ctx, { id: input.id, alt: input.alt, title: input.title, caption: input.caption });
    await writeAgentAudit(env.rt, env.session, { action: "media.updated", targetType: "media", targetId: input.id, after: { alt: input.alt, title: input.title, caption: input.caption } });
    return shapeImage(item);
  },
});

export const mediaLibraryCapabilities = [listMediaCap, uploadMediaCap, updateMediaDetailsCap];
