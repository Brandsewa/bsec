import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, isPointer, parseRegister } from "./docs-map.mjs";

test("takes the title, headings and first plain paragraph, not code or tables", () => {
  const d = describe("# The `Title`\n\n```\n# not a heading\n```\n| a |\n|---|\n\nReal [summary](x.md) here.\n\n## Part one\n");
  assert.equal(d.title, "The Title");
  assert.equal(d.summary, "Real summary here.");
  assert.deepEqual(d.headings, ["Part one"]);
});

test("reads register rows and refuses an unknown state", () => {
  const rows = parseRegister("path\tstate\tgoes_to\tsummary\r\na.md\tread\t04-operations\tAbout a\r\n");
  assert.deepEqual(rows.get("a.md"), { state: "read", goesTo: "04-operations", summary: "About a" });
  assert.throws(() => parseRegister("h\na.md\tdone\n"), /unknown state/);
});

test("recognises a pointer left by a moved file", () => {
  assert.equal(isPointer("<!-- moved -->\n# Moved\n"), true);
  assert.equal(isPointer("# A real document\n"), false);
});
