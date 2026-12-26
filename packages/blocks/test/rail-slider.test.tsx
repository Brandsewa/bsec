/** @jsxImportSource react */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getBlockDefinition, renderBlockDocument, type RailSliderModel, type RenderContext } from "../src/index.ts";

const product = { id: "p1", title: "Pine Heavyweight Hoodie", slug: "pine-hoodie", brandName: "STUDIO", priceMin: 399000 };
const ctx: RenderContext = {
  blockId: "rs1",
  mediaUrl: (id) => `https://img.example/${id}.png`,
  data: {
    rs1: {
      kind: "rail",
      items: [{ id: "i1", product, frontMediaId: "f1", backMediaId: "b1" }],
    },
  },
};

const renderRail = (props: Record<string, unknown>, context: RenderContext) => {
  const def = getBlockDefinition("RailSlider");
  return renderToStaticMarkup(<>{def.render({ props: def.schema.parse(props) as never, ctx: context } as never)}</>);
};

describe("RailSlider block", () => {
  it("renders a scriptless fallback with curved wire SVG and product link", () => {
    const html = renderRail({ lookbookHandle: "fw-rail", heading: "Layers that", headingAccent: "hang right." }, ctx);
    expect(html).toContain("Layers that");
    expect(html).toContain("hang right.");
    expect(html).toContain("<svg");
    expect(html).toContain('href="/products/pine-hoodie"');
    expect(html).toContain("https://img.example/f1.png");
  });

  it("draws nothing on the storefront when empty and guides the merchant in the editor", () => {
    expect(renderRail({ lookbookHandle: "empty" }, { blockId: "rs1" })).toBe("");
    const ed = renderRail({ lookbookHandle: "empty" }, { blockId: "rs1", editing: true });
    expect(ed).toContain("Rail slider");
    expect(ed).toContain("Apps &gt; Lookbook");
  });

  it("hands the storefront client a RailSliderModel with front, back, and brand", () => {
    let seen: RailSliderModel | undefined;
    renderRail(
      { lookbookHandle: "fw-rail", curveDepth: "deep", background: "studio", imageBlend: "natural" },
      { ...ctx, renderRailSlider: ({ model }) => ((seen = model), null) },
    );
    expect(seen).toMatchObject({
      curveDepth: "deep",
      background: "studio",
      imageBlend: "natural",
      items: [{ slug: "pine-hoodie", brand: "STUDIO", price: 399000, front: "https://img.example/f1.png", back: "https://img.example/b1.png" }],
    });
  });

  it("enforces enumerated options", () => {
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rs1", type: "RailSlider", version: 1, props: { railStyle: "spiral" } }] }).success).toBe(false);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rs1", type: "RailSlider", version: 1, props: { railStyle: "straight" } }] }).success).toBe(true);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rs1", type: "RailSlider", version: 1, props: { curveDepth: "zigzag" } }] }).success).toBe(false);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rs1", type: "RailSlider", version: 1, props: { background: "neon" } }] }).success).toBe(false);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rs1", type: "RailSlider", version: 1, props: { curveDepth: "flat" } }] }).success).toBe(true);
  });
});
