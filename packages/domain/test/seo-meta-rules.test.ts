import { describe, expect, it } from "vitest";
import { documentHasH1, emailsIn, metaProblems } from "../src/admin/seo-meta-rules.ts";
import { buildSeoHealthChecks } from "../src/admin/seo-health.ts";

const base = {
  storeLive: true, indexingEnabled: true, blockedAgents: [] as string[], listedProducts: 1, productsWithoutDescription: 0, productsWithoutImage: 0, imagesWithoutAlt: 0,
  categoriesWithoutDescription: 0, collectionsWithoutDescription: 0, publishedPolicies: 4, hasShareImage: true, hasFavicon: true, hasContact: true, hasShippingRates: true,
};
const long = "x".repeat(65);
const fine = "A description that is long enough to be useful in a search result, about eighty characters.";

describe("metaProblems", () => {
  it("counts titles that are too long or too short, and ignores empty ones (those fall back to the storefront's own text)", () => {
    const r = metaProblems([{ path: "/a", title: long }, { path: "/b", title: "Short" }, { path: "/c", title: "A title of a sensible length for search" }, { path: "/d" }]);
    expect(r).toMatchObject({ titlesTooLong: 1, titlesTooShort: 1 });
  });
  it("counts descriptions by length and pages that share one (case and spacing ignored)", () => {
    const r = metaProblems([
      { path: "/a", description: "Too short" },
      { path: "/b", description: fine },
      { path: "/c", description: `  ${fine.toUpperCase()}  ` },
      { path: "/d", description: "y".repeat(170) },
    ]);
    expect(r).toMatchObject({ descriptionsTooShort: 1, descriptionsTooLong: 1, duplicateDescriptions: 2 });
  });
});

describe("documentHasH1 and emailsIn", () => {
  it("finds an h1 Heading block or slider, and nothing in a document without one", () => {
    expect(documentHasH1([{ type: "Heading", props: { level: "h1", text: "x" } }])).toBe(true);
    expect(documentHasH1([{ type: "HeroSlider", props: { slides: [{ titleTag: "h1" }] } }])).toBe(true);
    expect(documentHasH1([{ type: "Heading", props: { level: "h2" } }])).toBe(false);
  });
  it("lists distinct lower-case emails and skips image names", () => {
    expect(emailsIn("Write to Info@Ricwell.com or info@ricwell.com, or ricwellofficial@gmail.com. logo@2x.png")).toEqual(["info@ricwell.com", "ricwellofficial@gmail.com"]);
  });
});

describe("buildSeoHealthChecks: slice 3 checks", () => {
  const byId = (c: ReturnType<typeof buildSeoHealthChecks>) => Object.fromEntries(c.map((x) => [x.id, x]));
  it("adds nothing when the new inputs are absent, so older callers are unchanged", () => {
    expect(buildSeoHealthChecks(base).map((c) => c.id)).not.toContain("page-h1");
  });
  it("warns about long titles, short descriptions, duplicates, pages without an H1 and several emails", () => {
    const c = byId(buildSeoHealthChecks({
      ...base,
      meta: { titlesTooLong: 2, titlesTooShort: 1, descriptionsTooShort: 3, descriptionsTooLong: 0, duplicateDescriptions: 2 },
      pagesWithoutH1: 4,
      emails: ["info@ricwell.com", "ricwellofficial@gmail.com"],
    }));
    expect(c["meta-title-length"]).toMatchObject({ status: "warn", count: 3 });
    expect(c["meta-description-length"]).toMatchObject({ status: "warn", count: 3 });
    expect(c["meta-description-duplicate"]).toMatchObject({ status: "warn", count: 2 });
    expect(c["page-h1"]).toMatchObject({ status: "warn", count: 4 });
    expect(c["contact-consistency"]?.detail).toContain("ricwellofficial@gmail.com");
  });
  it("is ok when everything is clean", () => {
    const c = buildSeoHealthChecks({ ...base, meta: { titlesTooLong: 0, titlesTooShort: 0, descriptionsTooShort: 0, descriptionsTooLong: 0, duplicateDescriptions: 0 }, pagesWithoutH1: 0, emails: ["a@b.com"] });
    expect(c.every((x) => x.status === "ok")).toBe(true);
  });
});
