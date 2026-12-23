import { describe, expect, it } from "vitest";
import { validateBlockDocument } from "../src/index.ts";

describe("the old Content block", () => {
  it("is read as a heading and a text block, so starter pages open again", () => {
    const result = validateBlockDocument({ version: 1, blocks: [{ id: "a", type: "Content", version: 1, props: { heading: "About Shop", body: "Welcome." } }] });
    expect(result.success).toBe(true);
    expect(JSON.stringify(result.success ? result.data.blocks : [])).toContain('"About Shop"');
    expect(JSON.stringify(result.success ? result.data.blocks : [])).toContain('"Welcome."');
  });
});
