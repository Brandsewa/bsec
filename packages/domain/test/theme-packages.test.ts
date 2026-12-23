import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkThemePackage } from "../src/themes/package.ts";

const folder = fileURLToPath(new URL("../../../themes/", import.meta.url));

describe("theme files", () => {
  it.each(readdirSync(folder).filter((f) => f.endsWith(".json")))("%s can be imported", (file) => {
    const { problems } = checkThemePackage(JSON.parse(readFileSync(folder + file, "utf8")));
    expect(problems).toEqual([]);
  });

  it("names a misspelt setting instead of dropping it", () => {
    const { problems } = checkThemePackage({ format: "bs-theme@1", code: "x-y", name: "X", tokens: {}, pages: { home: [{ id: "a", type: "Heading", version: 1, props: { text: "Hi", colour: "red" } }] } });
    expect(problems.join()).toContain("colour");
  });
});
