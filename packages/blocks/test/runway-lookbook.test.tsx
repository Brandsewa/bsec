/** @jsxImportSource react */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getBlockDefinition, renderBlockDocument, type RenderContext, type RunwayLookbookModel } from "../src/index.ts";

const product = { id: "p1", title: "Heavyweight Boxy Tee", slug: "boxy-tee", brandName: "STUDIO", priceMin: 249900 };
const ctx: RenderContext = {
  blockId: "rw1",
  mediaUrl: (id) => `https://img.example/${id}.png`,
  data: {
    rw1: {
      kind: "lookbook",
      looks: [
        { id: "l1", title: "The City Edit", imageMediaId: "m1", products: [{ product, x: 52, y: 38 }] },
        { id: "l2", title: "Gallery Opening", imageMediaId: "m2", products: [{ product, x: 48, y: 42 }] },
      ],
    },
  },
};

const renderRunway = (props: Record<string, unknown>, context: RenderContext) => {
  const def = getBlockDefinition("RunwayLookbook");
  return renderToStaticMarkup(<>{def.render({ props: def.schema.parse(props) as never, ctx: context } as never)}</>);
};

describe("RunwayLookbook block", () => {
  it("renders a scriptless carousel fallback with product links and look titles", () => {
    const html = renderRunway({ lookbookHandle: "runway", heading: "Try the Look." }, ctx);
    expect(html).toContain("Try the Look.");
    expect(html).toContain("Shop the Collection");
    expect(html).toContain('href="/collections"');
    expect(html).toContain("The City Edit");
    expect(html).toContain('href="/products/boxy-tee"');
    expect(html).toContain("https://img.example/m1.png");
    expect(html).toContain("bsb-rw-bg-studio");
    expect(html).toContain("bsb-rw-blend");
    expect(html).toContain("bsb-rw-depth");
  });

  it("draws nothing on the storefront when empty and shows a guidance note in the editor", () => {
    expect(renderRunway({ lookbookHandle: "empty" }, { blockId: "rw1" })).toBe("");
    const ed = renderRunway({ lookbookHandle: "empty" }, { blockId: "rw1", editing: true });
    expect(ed).toContain("Lookbook");
    expect(ed).toContain("Apps &gt; Lookbook");
  });

  it("passes a structured RunwayLookbookModel with brand and pin coordinates to the client hook", () => {
    let captured: RunwayLookbookModel | undefined;
    renderRunway(
      { lookbookHandle: "runway", background: "dark", imageBlend: "natural", heightMode: "tall", autoplay: false },
      { ...ctx, renderRunwayLookbook: ({ model }) => ((captured = model), null) },
    );
    expect(captured).toMatchObject({
      heading: "Try the Look.",
      displayStyle: "ring",
      background: "dark",
      imageBlend: "natural",
      heightMode: "tall",
      autoplay: false,
      looks: [
        { title: "The City Edit", products: [{ slug: "boxy-tee", brand: "STUDIO", price: 249900, x: 52, y: 38 }] },
        { title: "Gallery Opening", products: [{ slug: "boxy-tee", x: 48, y: 42 }] },
      ],
    });
  });

  it("supports Classic queue display style in both SSR fallback and model handoff", () => {
    const html = renderRunway({ lookbookHandle: "runway", displayStyle: "queue" }, ctx);
    expect(html).toContain("bsb-rw-style-queue");
    let captured: RunwayLookbookModel | undefined;
    renderRunway({ lookbookHandle: "runway", displayStyle: "queue" }, { ...ctx, renderRunwayLookbook: ({ model }) => ((captured = model), null) });
    expect(captured?.displayStyle).toBe("queue");
  });

  it("enforces enumerated style options", () => {
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rw1", type: "RunwayLookbook", version: 1, props: { displayStyle: "spiral" } }] }).success).toBe(false);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rw1", type: "RunwayLookbook", version: 1, props: { background: "neon" } }] }).success).toBe(false);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rw1", type: "RunwayLookbook", version: 1, props: { imageBlend: "screen" } }] }).success).toBe(false);
    expect(renderBlockDocument({ version: 1, blocks: [{ id: "rw1", type: "RunwayLookbook", version: 1, props: { displayStyle: "queue", background: "warm", interval: 6 } }] }).success).toBe(true);
  });
});
