import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");

function isRealAdminRoute(tryPath: string): boolean {
  const clean = tryPath.replace(/^\/+/, "").replace(/\/+$/, "");
  const base = resolve(root, "apps/admin/src/routes/_store");
  if (!clean) return existsSync(resolve(base, "index.tsx"));
  return existsSync(resolve(base, `${clean}.tsx`)) || existsSync(resolve(base, clean, "index.tsx"));
}

describe("changelog draft try_path routes (7-F2)", () => {
  it("points every try_path after 0177 to a real admin route", () => {
    const seed = readFileSync(resolve(root, "packages/db/migrations/0173_changelog.sql"), "utf8");
    const fix = readFileSync(resolve(root, "packages/db/migrations/0177_changelog_draft_fixes.sql"), "utf8");

    const map = new Map<string, string | null>();
    for (const m of seed.matchAll(/\('([^']+)',\s*'(?:''|[^'])*',\s*'(?:''|[^'])*',\s*'(?:''|[^'])*',\s*'(?:''|[^'])*',\s*(NULL|'[^']*')\)/g)) {
      map.set(m[1]!, m[2] === "NULL" ? null : m[2]!.slice(1, -1));
    }
    for (const m of fix.matchAll(/"try_path"\s*=\s*'([^']+)'[\s\S]*?WHERE\s+"slug"\s*=\s*'([^']+)'/g)) {
      map.set(m[2]!, m[1]!);
    }

    expect(map.size).toBe(13);
    for (const [slug, path] of map) {
      if (path === null) continue;
      expect(isRealAdminRoute(path), `${slug} -> ${path}`).toBe(true);
    }
  });
});
