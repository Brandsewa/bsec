import { describe, expect, it } from "vitest";
import { adminColorRule, contrast, resolveAdminColors } from "../src/lib/admin-theme-tokens.ts";

describe("admin sidebar colours", () => {
  it("defaults to the theme sidebar of each colour mode, with readable text", () => {
    expect(resolveAdminColors()).toMatchObject({ sidebar: "#ffffff", text: "#2d2d2d", hover: "#f4f4f5", light: true });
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

  it("paints a chosen page colour, and keeps text readable when it goes against the mode", () => {
    const same = adminColorRule("html:root", { page: "#fafaf5" }, "light");
    expect(same).toContain("--background:#fafaf5");
    expect(same).not.toContain("--foreground:#");
    expect(same).not.toContain("--sidebar:");
    expect(adminColorRule("html:root", { page: "#101820" }, "light")).toContain("--foreground:#fafafa");
    const lightInDark = adminColorRule('html:root[data-theme="dark"]', { page: "#f5f5f5" }, "dark");
    expect(lightInDark).toContain("--canvas:");
    expect(lightInDark).toContain("--card-foreground:#18181b");
    expect(lightInDark).toContain("--popover:var(--sidebar)");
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
