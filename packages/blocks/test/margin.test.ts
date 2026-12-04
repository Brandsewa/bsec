import { describe, expect, it } from "vitest";
import { baseStyleSchema } from "../src/bricks-layout.ts";

describe("builder element margins", () => {
  it("accepts negative margins on every side, and still refuses negative padding", () => {
    const parsed = baseStyleSchema.parse({ margin: { top: "-100px", right: -50, bottom: "-30", left: "auto" } });
    expect(parsed.margin).toEqual({ top: "-100px", right: "-50px", bottom: "-30px", left: "auto" });
    expect(baseStyleSchema.safeParse({ padding: { top: "-10px" } }).success).toBe(false);
  });
});
