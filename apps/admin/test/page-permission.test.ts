import { describe, expect, it } from "vitest";
import { pagePermission } from "../src/lib/commands.ts";

describe("pagePermission (pasted links, ADR-058)", () => {
  it("takes a sub-page's permission from its section, the longest entry winning", () => {
    expect(pagePermission("/orders")).toBe("orders.read");
    expect(pagePermission("/orders/abc")).toBe("orders.read");
    expect(pagePermission("/finance/expenses")).toBe("finance.read");
    expect(pagePermission("/online-store/blog")).toBe("content.write");
  });

  it("leaves home, settings, the account page and individual apps to their own checks", () => {
    for (const path of ["/", "/settings/users", "/account", "/apps/reviews"]) expect(pagePermission(path)).toBeUndefined();
  });
});
