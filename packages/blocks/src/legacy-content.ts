/**
 * `Content` (a heading and a body) was the block the starter About, Privacy and Terms pages were written with. It is no
 * longer a block type, which made those pages answer "not found". A saved one is read as a heading and a text block.
 */
export function upgradeContentBlocks(blocks: unknown[]): unknown[] {
  return blocks.flatMap((block) => {
    const b = block as { id?: unknown; type?: unknown; props?: Record<string, unknown> } | null;
    if (!b || b.type !== "Content" || typeof b.id !== "string") return [block];
    const heading = typeof b.props?.["heading"] === "string" ? b.props["heading"].trim() : "";
    const body = typeof b.props?.["body"] === "string" ? b.props["body"].trim() : "";
    const inner = [
      ...(heading ? [{ id: `${b.id}-h`, type: "Heading", version: 1, props: { text: heading.slice(0, 1000), level: "h1" } }] : []),
      ...(body ? [{ id: `${b.id}-t`, type: "Text", version: 1, props: { text: body.slice(0, 5000) } }] : []),
    ];
    return [{ id: b.id, type: "Section", version: 1, props: { content: [{ id: `${b.id}-box`, type: "Container", version: 1, props: { content: inner } }] } }];
  });
}
