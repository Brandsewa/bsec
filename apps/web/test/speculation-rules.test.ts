import { describe, expect, it } from "vitest";
import { STOREFRONT_SPECULATION_RULES, storefrontSpeculationRulesJson } from "../src/lib/speculation-rules.ts";

describe("storefront speculation rules", () => {
  const rule = STOREFRONT_SPECULATION_RULES.prefetch[0];
  const text = storefrontSpeculationRulesJson();

  it("prefetches only (never prerenders) with moderate eagerness", () => {
    expect(Object.keys(STOREFRONT_SPECULATION_RULES)).toEqual(["prefetch"]);
    expect(rule.eagerness).toBe("moderate");
  });

  it("targets catalog pages, with and without a market prefix", () => {
    for (const p of ["/products/*", "/*/products/*", "/collections/*", "/categories/*"]) expect(text).toContain(`"${p}"`);
  });

  it("never matches pages that change state, and only links in block markup", () => {
    for (const p of ["/cart", "/checkout", "/account"]) expect(text).not.toContain(`"${p}`);
    expect(text).toContain('"/api/*"');
    expect(text).toContain('".bsb a"');
  });

  it("is valid JSON", () => {
    expect(() => JSON.parse(text)).not.toThrow();
  });
});

describe("query strings", () => {
  it("excludes any URL with a query string, with the ? escaped for URL patterns", () => {
    expect(STOREFRONT_SPECULATION_RULES.prefetch[0].where.and).toContainEqual({ not: { href_matches: String.raw`/*\?*` } });
  });
});
