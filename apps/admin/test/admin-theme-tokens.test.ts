import { describe, expect, it } from "vitest";
import { adminColorRule, contrast, resolveAdminColors } from "../src/lib/admin-theme-tokens.ts";

describe("admin sidebar colours", () => {
  it("defaults to the theme sidebar of each colour mode, with readable text", () => {
    expect(resolveAdminColors()).toMatchObject({ sidebar: "#f5f5f5", text: "#2d2d2d", hover: "#ffffff", light: true });
    expect(resolveAdminColors(undefined, "dark")).toMatchObject({ sidebar: "#0a0a0a", text: "#d6d6d6", hover: "#18181b", light: false });
  });

  it("leaves the theme to colour the sidebar until a colour is chosen", () => {
    expect(adminColorRule("html:root")).not.toContain("--sidebar:");
    expect(adminColorRule("html:root")).toContain("--sidebar-logo-on-light:block");
    expect(adminColorRule("html:root", { sidebar: "#112233" })).toContain("--sidebar:#112233");
  });

  it("colours the top bar from the sidebar only when a colour is chosen", () => {
    expect(adminColorRule("html:root")).not.toContain("[data-chrome]");
    expect(adminColorRule("html:root", { sidebar: "#112233" })).toContain("html:root [data-chrome]{--foreground:var(--sidebar-foreground)");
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
