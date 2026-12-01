import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VideoSchema, renderBlockTree, type BlockInstance } from "../src/index.ts";
import { NewsletterForm } from "../src/newsletter-form.tsx";

const video = (props: Record<string, unknown>): BlockInstance => ({ id: "v1", type: "Video", version: 1, props: VideoSchema.parse(props) });
const render = (blocks: BlockInstance[]) => renderToStaticMarkup(<>{renderBlockTree(blocks, {} as never)}</>);

describe("Video block (Modern Web Guidance lazy-load-video-and-audio, plan B1.2)", () => {
  it("shows a named play button and loads no player until it is clicked", () => {
    const yt = render([video({ videoType: "youtube", url: "https://www.youtube.com/watch?v=abc123" })]);
    expect(yt).toContain('aria-label="Play video: YouTube video player"');
    expect(yt).not.toContain("<iframe");
    expect(yt).toContain("https://i.ytimg.com/vi/abc123/hqdefault.jpg");
    const vimeo = render([video({ videoType: "vimeo", url: "https://vimeo.com/12345" })]);
    expect(vimeo).toContain('aria-label="Play video: Vimeo video player"');
    expect(vimeo).not.toContain("<iframe");
  });

  it("never autoplays from the server HTML, so reduced-motion and Data Saver visitors can be respected on the client", () => {
    const html = render([video({ videoType: "url", url: "https://cdn.example.com/clip.mp4", autoplayLoop: true })]);
    expect(html).toContain("<video");
    expect(html).not.toMatch(/autoplay/i);
    expect(html).toContain("muted");
    expect(html).toContain("loop");
  });
});

describe("Newsletter form (plan B2.1)", () => {
  it("has a real label and the email autofill token", () => {
    const html = renderToStaticMarkup(<NewsletterForm />);
    expect(html).toMatch(/<label class="bsb-sr-only" for="([^"]+)">Email address<\/label><input id="\1"/);
    // HTML attribute names are case-insensitive; React's server render keeps the camelCase spelling.
    expect(html.toLowerCase()).toContain('autocomplete="email"');
  });
});

describe("card grids follow their own width, not the screen (plan B1.1)", () => {
  const css = readFileSync(new URL("../src/blocks.css", import.meta.url), "utf8");

  it("makes each grid's parent a size container with an intrinsic-size fallback", () => {
    expect(css).toContain(":where(:has(> .bsb-grid, > .bsb-mc-grid, > .bsb-psc-track, > .bsb-section-head))");
    expect(css).toContain("container-type: inline-size;");
    expect(css).toContain("contain-intrinsic-inline-size: auto 40rem;");
  });

  it("switches column counts with container queries only", () => {
    for (const sel of [".bsb-grid.bsb-ccards", ".bsb-grid.bsb-blog-grid", ".bsb-mc-grid {", ".bsb-psc-track { --n"]) {
      const lines = css.split("\n").filter((l) => l.includes(sel) && l.includes("min-width"));
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(l.trimStart().startsWith("@container")).toBe(true);
    }
  });
});
