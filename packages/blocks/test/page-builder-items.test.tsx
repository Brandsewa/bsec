import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getBlockDefinition, parseInlineMarkdownToHtml, renderBlockTree, validateBlockDocument, type BlockInstance, type RenderContext } from "../src/index.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const block = (type: "ImageCarousel" | "MultiCard" | "Heading", props: Record<string, unknown> = {}): BlockInstance => ({
  id: "b",
  type,
  version: 1,
  props: { ...getBlockDefinition(type).defaultProps, ...props },
});
const render = (b: BlockInstance, ctx: RenderContext = {}) => renderToStaticMarkup(<>{renderBlockTree([b], ctx)}</>);
const media: RenderContext = { mediaUrl: (id) => `/media/${id}.jpg` };

describe("heading formatting", () => {
  it("keeps line breaks, bold, italic and links, and treats typed HTML as text", () => {
    const html = render(block("Heading", { text: "**Big** *news*\n[Shop](/shop) <script>x</script>" }));
    expect(html).toContain("<strong>Big</strong> <em>news</em><br />");
    expect(html).toContain('href="/shop"');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("leaves plain headings, underscores and lone asterisks as they were", () => {
    expect(parseInlineMarkdownToHtml("Size_guide_2 and 3 * 4 * 5")).toBe("Size_guide_2 and 3 * 4 * 5");
  });

  it("drops unsafe links, and every link inside a heading that is itself a link", () => {
    expect(parseInlineMarkdownToHtml("[x](javascript:alert(1))")).not.toContain("javascript:");
    expect(render(block("Heading", { text: "[Shop](/shop)", link: "/all" })).match(/<a /g)).toHaveLength(1);
  });
});

describe("multi card text", () => {
  it("defaults to the old levels with no custom sizes", () => {
    const html = render(block("MultiCard", { title: "Why us" }));
    expect(html).toContain('<h2 class="bsb-heading bsb-lvl-h2">Why us</h2>');
    expect(html).toContain('<h3 class="bsb-mc-title">');
    expect(html).not.toContain("--mc-fs-");
  });

  it("uses the chosen levels, and a smaller screen follows the larger one", () => {
    const html = render(block("MultiCard", { title: "Why us", titleTag: "h1", cardHeadingTag: "h4", fontSizes: { heading: { desktop: 30, mobile: 20 }, link: { mobile: 12 } } }));
    expect(html).toContain('<h1 class="bsb-heading bsb-lvl-h1">');
    expect(html).toContain('<h4 class="bsb-mc-title">');
    expect(html).toContain("--mc-fs-heading-d:30px;--mc-fs-heading-t:30px;--mc-fs-heading-m:20px");
    expect(html).toContain("bsb-mc-fs-link-m");
    expect(html).not.toContain("bsb-mc-fs-link-d");
  });

  it("refuses sizes outside the allowed range", () => {
    expect(validateBlockDocument({ version: 1, blocks: [block("MultiCard", { fontSizes: { text: { desktop: 500 } } })] }).success).toBe(false);
  });
});

describe("image carousel", () => {
  const images = [{ mediaId: ID, caption: "Front" }, { mediaId: ID, link: "/shop" }];

  it("is valid with its defaults: 4, 2 and 1 pictures per screen, automatic size", () => {
    const d = getBlockDefinition("ImageCarousel").defaultProps;
    expect(d).toMatchObject({ perViewDesktop: 4, perViewTablet: 2, perViewMobile: 1, shape: "auto", imageHeight: 0, imageWidth: 0, arrowsShow: "hover", autoplay: false });
    expect(validateBlockDocument({ version: 1, blocks: [block("ImageCarousel")] }).success).toBe(true);
  });

  it("draws slides with the shared slider hooks, viewer buttons for unlinked pictures and links for linked ones", () => {
    const html = render(block("ImageCarousel", { images, autoplay: true, imageHeight: 300, imageWidth: 240 }), media);
    expect(html).toContain("data-psc-track");
    expect(html).toContain('aria-label="1 of 2"');
    expect(html).toContain('data-gal-i="0"');
    expect(html).toContain('href="/shop"');
    expect(html).toContain("data-psc-pause");
    expect(html).toContain("--ic-h:300px");
    expect(html).toContain("bsb-ic-w");
    expect(html).toContain("bsb-ic-arrows-hover");
    expect(html).toContain("<figcaption");
  });

  it("draws nothing on the store without pictures, and a hint in the editor", () => {
    expect(render(block("ImageCarousel"), { renderProductShowcase: ({ children }) => children })).toBe("");
    expect(render(block("ImageCarousel"))).toContain("Add pictures to this carousel.");
  });
});
