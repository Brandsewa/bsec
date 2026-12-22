import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, code128Widths } from "./code128.ts";

const sum = (p: string) => [...p].reduce((n, d) => n + Number(d), 0);

describe("code128", () => {
  it("has a well formed symbol table", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    for (const p of CODE128_PATTERNS.slice(0, 106)) {
      expect(sum(p)).toBe(11);
      // the standard's self check: the three bars of a symbol always add up to an even number
      expect((Number(p[0]) + Number(p[2]) + Number(p[4])) % 2).toBe(0);
    }
    expect(sum(CODE128_PATTERNS[106]!)).toBe(13);
  });

  it("frames the data with start, check and stop", () => {
    const widths = code128Widths("AB");
    const symbols = [104, 33, 34, (104 + 33 + 2 * 34) % 103, 106].map((v) => CODE128_PATTERNS[v]).join("");
    expect(widths.join("")).toBe(symbols);
  });
});
