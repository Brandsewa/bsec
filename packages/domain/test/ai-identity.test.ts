import { describe, expect, it } from "vitest";
import { mcpServerName, mcpServerTitle } from "../src/ai/identity.ts";

describe("AI app store identity", () => {
  it("makes a safe per-store server name from the slug", () => {
    expect(mcpServerName("brand-sewa")).toBe("brand-sewa-store");
    expect(mcpServerName("Acme Co.!")).toBe("acme-co-store");
    expect(mcpServerName("  ")).toBe("store-store");
    expect(mcpServerName("x".repeat(80)).length).toBeLessThanOrEqual(46);
  });
  it("labels with the domain when there is one", () => {
    expect(mcpServerTitle("Brand Sewa", "bcom.si")).toBe("Brand Sewa (bcom.si)");
    expect(mcpServerTitle("Brand Sewa", null)).toBe("Brand Sewa");
  });
});
