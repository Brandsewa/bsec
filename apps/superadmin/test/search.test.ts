import { describe, expect, it } from "vitest";
import { buildCommands, navFor } from "../src/lib/commands.ts";
import { searchBatches } from "../src/lib/search-routes.ts";

const ids = (role: Parameters<typeof buildCommands>[0]) => buildCommands(role).map((c) => c.id);
const creates = (role: Parameters<typeof buildCommands>[0]) => ids(role).filter((id) => id.startsWith("create:"));

describe("Super Admin commands", () => {
  it("hides from each role what the server would refuse", () => {
    expect(creates("platform_support")).toEqual([]);
    expect(creates("platform_admin")).toEqual(["create:store", "create:theme", "create:staff", "create:post", "create:page"]);
    expect(creates("platform_owner")).toContain("create:promotion");
    expect(ids("platform_support").filter((id) => id === "go:/staff" || id.startsWith("go:/storefront"))).toEqual([]);
    expect(ids("platform_admin")).toContain("go:/staff");
    expect(navFor("platform_support").map((s) => s.label)).not.toContain("BCOM website");
  });

  it("gives every shortcut and id to one command only", () => {
    const all = buildCommands("platform_owner");
    const keys = all.flatMap((c) => (c.shortcut ? [c.shortcut.join("")] : []));
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(keys).toEqual(expect.arrayContaining(["gh", "gt", "gd", "gp", "gl", "gq", "gs", "gy", "gb", "ga", "gi", "gf", "cs", "ct", "cr", "cu", "cb", "cw"]));
  });

  it("never asks for staff on behalf of support", () => {
    expect(searchBatches("all", "platform_support").flat()).not.toContain("staff");
    expect(searchBatches("all", "platform_admin").flat()).toContain("staff");
    expect(searchBatches("stores", "platform_support")).toEqual([["tenant"]]);
  });
});
