/** @jsxImportSource react */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getBlockDefinition, renderBlockDocument, type RenderContext } from "../src/index.ts";

const product = { id: "p", title: "Green hoodie", slug: "green-hoodie", priceMin: 150000 };
const ctx: RenderContext = {
  blockId: "b",
  mediaUrl: (id) => `https://img.example/${id}.png`,
  data: {
    b: { kind: "lookbook", looks: [{ id: "l1", title: "Weekend", imageMediaId: "m1", products: [{ product }] }] },
  },
};
const html = (type: "RunwayLookbook" | "RailSlider", context: RenderContext) => {
  const def = getBlockDefinition(type);
  return renderToStaticMarkup(<>{def.render({ props: def.schema.parse({ lookbookHandle: "summer" }) as never, ctx: context } as never)}</>);
};

describe("Lookbook blocks", () => {
  it("work without script: pictures and links to the products", () => {
    const out = html("RunwayLookbook", ctx);
    expect(out).toContain('href="/products/green-hoodie"');
    expect(out).toContain("https://img.example/m1.png");
  });

  it("draw nothing on the storefront when there is nothing to show, and say why in the editor", () => {
    expect(html("RunwayLookbook", { blockId: "b" })).toBe("");
    expect(html("RailSlider", { blockId: "b" })).toBe("");
    expect(html("RunwayLookbook", { blockId: "b", editing: true })).toContain("Apps &gt; Lookbook");
  });

  it("hand the storefront a plain model and keep the static version as the fallback", () => {
    let seen: unknown;
    html("RunwayLookbook", { ...ctx, renderRunwayLookbook: ({ model }) => ((seen = model), null) });
    expect(seen).toMatchObject({ displayStyle: "ring", looks: [{ title: "Weekend", products: [{ slug: "green-hoodie", price: 150000 }] }] });
  });

  it("accept only the fixed options", () => {
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "b", type: "RunwayLookbook", version: 1, props: { displayStyle: "custom" } }] }).success).toBe(false);
  });
});
