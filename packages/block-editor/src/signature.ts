import { isMediaKey, walkBlocks, type BlockInstance } from "@bs/blocks";

const DATA_TYPES = new Set(["CollectionGrid", "ProductShowcase", "ReviewsMarquee", "CollectionShowcase", "RunwayLookbook", "RailSlider"]);
const DATA_PROPS = ["source", "collectionSlug", "productSlugs", "collectionSlugs", "limit", "tabs", "minRating", "showAll"] as const;

/** Every file reference in a block's settings, however deep and whatever the field is called (imageMediaId, background.mediaId, ...). */
function mediaRefs(value: unknown, out: unknown[] = []): unknown[] {
  if (!value || typeof value !== "object") return out;
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === "string" && v && isMediaKey(key)) out.push(v);
    else if (v && typeof v === "object") mediaRefs(v, out);
  }
  return out;
}

/**
 * Changes only when something that affects server-resolved render data changes (which products a
 * widget shows, which images are used), so typing in a heading does not refetch anything.
 */
export function dataSignature(blocks: BlockInstance[]): string {
  const parts: unknown[] = [];
  walkBlocks(blocks, (b) => {
    if (DATA_TYPES.has(b.type)) parts.push([b.id, b.type, ...DATA_PROPS.map((k) => b.props[k])]);
    if (b.type === "SiteHeader") parts.push([b.id, b.type, b.props.menuHandle]);
    if (b.type === "SiteFooter") {
      const handles = Array.isArray(b.props.columns)
        ? (b.props.columns as Array<Record<string, unknown>>).map((c) => c?.menuHandle)
        : [];
      parts.push([b.id, b.type, handles]);
    }
    // Child blocks (`content`) are visited on their own.
    const { content: _children, ...own } = b.props as Record<string, unknown>;
    const media = mediaRefs(own);
    if (media.length) parts.push([b.id, media]);
  });
  return JSON.stringify(parts);
}
