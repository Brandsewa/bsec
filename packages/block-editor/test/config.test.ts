import { describe, expect, it } from "vitest";
import { BLOCK_TYPES, SLOT_BLOCK_TYPES, SLOT_PROP, getBlockDefinition, validateBlockDocument, type BlockInstance } from "@bs/blocks";
import { BLOCK_SPECS, RETIRED_FROM_PICKER, blockAllowed, buildPuckConfig, dataSignature, hiddenFromPicker, type EditorPageKind } from "../src/index.ts";

describe("editor config", () => {
  it("has an editor panel for every registered block (none can be added without one)", () => {
    expect(Object.keys(BLOCK_SPECS).sort()).toEqual([...BLOCK_TYPES].sort());
  });

  it("only offers fields that exist in the block's schema", () => {
    for (const type of BLOCK_TYPES) {
      const def = getBlockDefinition(type);
      const shape = (def.schema as unknown as { shape: Record<string, unknown> }).shape;
      for (const field of Object.keys(BLOCK_SPECS[type].fields)) {
        if (field.startsWith("__section_") || field.startsWith("__bricks_")) continue; // accordion/tab headers: display only, no data
        expect(Object.keys(shape), `${type}.${field}`).toContain(field);
      }
    }
  });

  it("layout blocks expose exactly one slot and content blocks none", () => {
    for (const type of BLOCK_TYPES) {
      const hasSlot = BLOCK_SPECS[type].fields[SLOT_PROP]?.type === "slot";
      expect(hasSlot, type).toBe(SLOT_BLOCK_TYPES.has(type));
    }
  });

  it("every default props object produces a valid document block", () => {
    for (const type of BLOCK_TYPES) {
      const def = getBlockDefinition(type);
      const props = SLOT_BLOCK_TYPES.has(type) ? { ...def.defaultProps, [SLOT_PROP]: [] } : (def.defaultProps as Record<string, unknown>);
      const r = validateBlockDocument({ version: 1, blocks: [{ id: "x", type, version: def.version, props }] });
      expect(r.success, `${type}: ${JSON.stringify(r)}`).toBe(true);
    }
  });

  it("builds a Puck config whose categories list each component exactly once, for every page kind", () => {
    const union = new Set<string>();
    for (const pageKind of ["home", "collection", "product", "cart", "blogArchive", "blogPost", "header", "footer", "custom", "marketing", "marketingHeader", "marketingFooter"] as const) {
      const config = buildPuckConfig({ themeVars: {}, pageKind, apps: new Set(["lookbook"]) }) as unknown as {
        components: Record<string, unknown>;
        categories: Record<string, { components?: string[] }>;
      };
      const listed = Object.values(config.categories).flatMap((c) => c.components ?? []);
      expect([...listed].sort(), pageKind).toEqual(Object.keys(config.components).filter((t) => !hiddenFromPicker(t as never, pageKind)).sort());
      Object.keys(config.components).forEach((t) => union.add(t));
    }
    expect([...union].sort()).toEqual([...BLOCK_TYPES].sort());
  });
});

describe("blocks an app brings", () => {
  it("are in the picker only while the app is on, and stay editable either way", () => {
    for (const [apps, listed] of [[undefined, false], [new Set(["lookbook"]), true]] as const) {
      const config = buildPuckConfig({ themeVars: {}, pageKind: "home", ...(apps ? { apps } : {}) }) as unknown as {
        components: Record<string, unknown>;
        categories: Record<string, { components?: string[] }>;
      };
      expect(Object.values(config.categories).flatMap((c) => c.components ?? []).includes("RailSlider")).toBe(listed);
      expect(Object.keys(config.components)).toContain("RailSlider");
    }
  });
});

describe("product reviews block", () => {
  it("is offered in the picker on the product page only, and stays editable elsewhere", () => {
    expect(hiddenFromPicker("Reviews", "product")).toBe(false);
    expect(hiddenFromPicker("Reviews", "home")).toBe(true);
    expect(blockAllowed("Reviews", "home")).toBe(true);
  });
});

describe("dataSignature", () => {
  const block = (id: string, type: BlockInstance["type"], props: Record<string, unknown>): BlockInstance => ({ id, type, version: 1, props });

  it("ignores text edits but changes when products or images change", () => {
    const base = [block("a", "ProductShowcase", { title: "One", tabs: [{ label: "A", source: "newest" }], limit: 8 }), block("h", "Heading", { text: "Hi" })];
    const textEdit = [block("a", "ProductShowcase", { title: "Renamed", tabs: [{ label: "A", source: "newest" }], limit: 8 }), block("h", "Heading", { text: "Changed" })];
    expect(dataSignature(textEdit)).toBe(dataSignature(base));
    expect(dataSignature([block("a", "ProductShowcase", { title: "One", tabs: [{ label: "A", source: "featured" }], limit: 8 })])).not.toBe(dataSignature(base));
    expect(dataSignature([...base, block("i", "Image", { mediaId: "m1" })])).not.toBe(dataSignature(base));
  });

  it("sees blocks nested inside layout blocks", () => {
    const nested = [block("s", "Section", { content: [block("a", "ProductShowcase", { title: "x", tabs: [{ label: "A", source: "collection", collectionSlug: "a" }] })] })];
    expect(dataSignature(nested)).toContain('"a"');
  });
});

describe("block picker by page kind", () => {
  const offered = (kind: EditorPageKind) =>
    Object.keys(buildPuckConfig({ themeVars: {}, pageKind: kind }).components);

  it("header and footer pages only offer chrome-appropriate blocks", () => {
    expect([...offered("header")].sort()).toEqual(["Banner", "SiteHeader"]);
    expect(offered("footer")).toContain("SiteFooter");
    expect(offered("footer")).not.toContain("ProductShowcase");
  });

  it("the product core is only offered on the product page, the collection core on the collection page", () => {
    expect(offered("product")).toContain("ProductDetail");
    expect(offered("product")).not.toContain("CollectionListing");
    expect(offered("collection")).toContain("CollectionProducts");
    expect(offered("collection")).not.toContain("ProductDetail");
    for (const kind of ["home", "custom"] as const) {
      expect(offered(kind)).not.toContain("ProductDetail");
      expect(offered(kind)).not.toContain("SiteHeader");
    }
  });

  it("the blog cores are offered only on their own page, the Blog slider everywhere but header and footer", () => {
    expect(blockAllowed("BlogListing", "blogArchive")).toBe(true);
    expect(blockAllowed("BlogListing", "blogPost")).toBe(false);
    expect(blockAllowed("BlogPostContent", "blogPost")).toBe(true);
    expect(blockAllowed("BlogPostContent", "home")).toBe(false);
    expect(blockAllowed("BlogShowcase", "home")).toBe(true);
    expect(blockAllowed("BlogShowcase", "product")).toBe(true);
    expect(blockAllowed("BlogShowcase", "header")).toBe(false);
  });

  it("every block is offered somewhere", () => {
    for (const type of BLOCK_TYPES) {
      const kinds = ["home", "collection", "product", "cart", "blogArchive", "blogPost", "header", "footer", "marketing", "marketingHeader", "marketingFooter"] as const;
      expect(kinds.some((k) => blockAllowed(type, k)), type).toBe(true);
    }
  });

  it("keeps website sections and store blocks apart", () => {
    expect(blockAllowed("MkHero", "marketing")).toBe(true);
    expect(blockAllowed("MkHero", "custom")).toBe(false);
    expect(blockAllowed("MkHero", "home")).toBe(false);
    expect(blockAllowed("Heading", "marketing")).toBe(true);
    expect(blockAllowed("MkHeader", "marketing")).toBe(false);
    expect(blockAllowed("MkHeader", "marketingHeader")).toBe(true);
    expect(blockAllowed("MkHero", "marketingFooter")).toBe(false);
    expect(blockAllowed("ProductShowcase", "marketing")).toBe(false);
  });

  it("offers the Trust strip in the BCOM widgets group on a custom page", () => {
    const config = buildPuckConfig({ themeVars: {}, pageKind: "custom" }) as unknown as { categories: Record<string, { components?: string[] }> };
    expect(config.categories.bcom?.components).toContain("TrustStrip");
    expect(RETIRED_FROM_PICKER).not.toContain("TrustStrip");
  });

  it("offers Button in the picker and hides retired RichText in favor of Text with markdown", () => {
    const config = buildPuckConfig({ themeVars: {}, pageKind: "custom" }) as unknown as {
      categories: Record<string, { components?: string[] }>;
    };
    const contentBlocks = config.categories.content?.components ?? [];

    expect(contentBlocks).toContain("Button");
    expect(contentBlocks).toContain("Text");
    expect(contentBlocks).not.toContain("RichText");

    // Heading has no predefined size dropdown
    expect(BLOCK_SPECS.Heading.fields.size).toBeUndefined();

    // Button has essential styleType, icon, color, and typography fields
    expect(BLOCK_SPECS.Button.fields.styleType).toBeDefined();
    expect(BLOCK_SPECS.Button.fields.icon).toBeDefined();
    expect(BLOCK_SPECS.Button.fields.buttonColor).toBeDefined();
    expect(BLOCK_SPECS.Button.fields.typography).toBeDefined();
  });
});
