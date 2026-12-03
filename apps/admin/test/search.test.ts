import { describe, expect, it } from "vitest";
import { buildCommands } from "../src/lib/commands.ts";
import { searchBatches, searchScopes } from "../src/lib/search-routes.ts";
import { STORE_PERMISSIONS } from "@bs/auth/permissions";

const ids = (permissions: readonly string[]) => buildCommands(permissions).map((c) => c.id);

describe("dashboard commands", () => {
  it("offers a member only what they may open or create", () => {
    const viewer = ids(["orders.read", "products.read"]);
    expect(viewer).toContain("go:/orders");
    expect(viewer).toContain("go:/products");
    expect(viewer).not.toContain("go:/customers");
    expect(viewer.filter((id) => id.startsWith("create:"))).toEqual([]);
    expect(ids(["customers.write"]).filter((id) => id.startsWith("create:"))).toEqual(["create:customer", "create:segment"]);
  });

  it("gives every shortcut and id to one command only", () => {
    const all = buildCommands(STORE_PERMISSIONS);
    const keys = all.flatMap((c) => (c.shortcut ? [c.shortcut.join("")] : []));
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(keys).toEqual(expect.arrayContaining(["go", "gc", "gp", "gs", "co", "cc", "cp"]));
  });
});

describe("search scopes", () => {
  it("never asks for a type the member may not read", () => {
    expect(searchBatches("all", ["products.read"], false).flat()).toEqual(["product", "collection", "category", "brand", "location", "review"]);
    expect(searchScopes(["products.read"]).map((s) => s.id)).toEqual(["all", "product", "more"]);
    expect(searchBatches("order", ["products.read"], false)).toEqual([]);
  });

  it("sends common types first, and one request in a support session", () => {
    expect(searchBatches("all", STORE_PERMISSIONS, false)).toHaveLength(2);
    expect(searchBatches("all", STORE_PERMISSIONS, true)).toHaveLength(1);
    expect(searchBatches("order", STORE_PERMISSIONS, false)).toEqual([["order"]]);
  });
});
