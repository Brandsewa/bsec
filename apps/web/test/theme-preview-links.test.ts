import { describe, expect, it } from "vitest";
import { previewTarget } from "../src/lib/theme-preview-links.ts";

describe("links inside a theme preview", () => {
  it("leads to the theme page that draws the address", () => {
    expect(["/", "/products/all", "/collections", "/collections/new-in", "/products/kurta", "/cart", "/blog", "/blog/hello"].map((p) => previewTarget(p).page)).toEqual(["home", "collection", "collections", "collection", "product", "cart", "blog", "blog-post"]);
  });
  it("keeps the path of content and policy pages, and says when there is no page", () => {
    expect(previewTarget("/about")).toEqual({ page: "content", path: "/pages/about" });
    expect(previewTarget("/policies/refund/")).toEqual({ page: "content", path: "/policies/refund" });
    expect(previewTarget("/account")).toEqual({ page: "none", path: "/account" });
  });
});
