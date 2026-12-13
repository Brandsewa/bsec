import { describe, expect, it } from "vitest";
import { contrast, resolveAdminColors } from "../src/lib/admin-theme-tokens.ts";

describe("admin sidebar colours", () => {
  it("defaults to a dark sidebar with readable text and a neutral divider", () => {
    const c = resolveAdminColors();
    expect(c).toMatchObject({ sidebar: "#18181b", text: "#fafafa", hover: "#38383a", hoverText: "#fafafa", border: "#38383a", light: false });
  });

  it("keeps the other half readable when only one of sidebar and text is chosen", () => {
    for (const chosen of [{ sidebar: "#ffffff" }, { sidebar: "#000000" }, { sidebarText: "#0f172a" }, { sidebarText: "#ffffff" }]) {
      const c = resolveAdminColors(chosen);
      expect(contrast(c.sidebar, c.text)).toBeGreaterThan(4.5);
      expect(contrast(c.hover, c.hoverText)).toBeGreaterThan(3);
    }
    expect(resolveAdminColors({ sidebar: "#ffffff" }).light).toBe(true);
  });

  it("uses the chosen colours and ignores values that are not hex colours", () => {
    const c = resolveAdminColors({ sidebar: "#112233", sidebarText: "#EEEEEE", hover: "#445566", hoverText: "red" });
    expect(c).toMatchObject({ sidebar: "#112233", text: "#eeeeee", hover: "#445566", hoverText: "#eeeeee" });
  });
});
