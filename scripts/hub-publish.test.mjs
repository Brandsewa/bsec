import assert from "node:assert/strict";
import { test } from "node:test";
import { absoluteLinks, leaks, redact, target } from "./hub-publish.mjs";

test("removes server names, ids, addresses and local paths, and leaves ordinary text", () => {
  const dirty = "ssh root@server.brandsewa.com uuid abcdefgh0123456789abcdef at 160.79.104.0/21 in C:\\Users\\someone\\x and me@gmail.com";
  const clean = redact(dirty);
  assert.deepEqual(leaks(clean), []);
  for (const gone of ["brandsewa.com", "jpukpasr", "160.79", "someone", "gmail"]) assert.ok(!clean.includes(gone), gone);
  assert.equal(redact("http://127.0.0.1:3000 for bsec-web, internationalization"), "http://127.0.0.1:3000 for bsec-web, internationalization");
});

test("refuses a copy that holds a secret", () => {
  assert.deepEqual(leaks(`key ${"sk_live"}_abcdefgh12345678`), ["a secret"]);
});

test("points relative links at GitHub and maps files to spaces", () => {
  assert.equal(absoluteLinks("[a](../adr/README.md) [b](#x)", "docs/04-operations/deploy.md"), "[a](https://github.com/Brandsewa/bsec/blob/main/docs/adr/README.md) [b](#x)");
  assert.deepEqual(target("docs/04-operations/deploy.md"), ["BOPS", "deploy"]);
  assert.deepEqual(target("docs/02-architecture/modules/b2b.md"), ["BUILD", "module-b2b"]);
  assert.equal(target("docs/changes/2027-01-01-claude-x.md"), null);
  assert.equal(target("docs/archive/plans/BLOG-PLAN.md"), null);
});
