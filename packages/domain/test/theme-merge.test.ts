import { describe, expect, it } from "vitest";
import type { BlockInstance } from "@bs/blocks";
import { mergeBlocks, mergeSettings } from "../src/themes/merge.ts";
import { stripDemoMedia } from "../src/themes/demo-media.ts";

const block = (id: string, props: Record<string, unknown>): BlockInstance => ({ id, type: "Heading", version: 1, props });
const UUID = "01890000-0000-7000-8000-000000000001";

describe("theme update merge", () => {
  it("keeps removals and additions of both sides and follows the theme where the store changed nothing", () => {
    const base = [block("a", { text: "A" }), block("b", { text: "B" }), block("c", { text: "C" })];
    const mine = [block("c", { text: "C" }), block("mine", { text: "M" })]; // removed a and b, added one
    const theirs = [block("a", { text: "A2" }), block("b", { text: "B2" }), block("c", { text: "C2" }), block("new", { text: "N" })];
    expect(mergeBlocks(base, mine, theirs).map((b) => [b.id, b.props["text"]])).toEqual([["c", "C2"], ["new", "N"], ["mine", "M"]]);
  });

  it("lets the store's settings win when the installed theme is unknown", () => {
    expect(mergeSettings(null, { primary: "#000" }, { primary: "#fff", accent: "#f00" })).toEqual({ primary: "#000", accent: "#f00" });
  });

  it("takes demonstration pictures out, keeping list items valid", () => {
    expect(stripDemoMedia({ mediaId: UUID, items: [{ mediaId: UUID }], mediaIds: [UUID], title: "x" })).toEqual({ items: [{ mediaId: "placeholder" }], mediaIds: [], title: "x" });
  });
});
