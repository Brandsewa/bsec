import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
// The changelog never asks the store gate: any call here would be a bug.
const gate = vi.fn(async () => ({ ok: true, json: async () => ({ allowed: false, httpStatus: 404 }) }) as unknown as Response);
globalThis.fetch = gate as unknown as typeof fetch;

import { middleware } from "../src/middleware.ts";

const get = (url: string, host: string, headers: Record<string, string> = {}) => middleware(new NextRequest(url, { headers: { host, ...headers } }));
const rewrittenTo = (res: Response) => res.headers.get("x-middleware-rewrite");

describe("changelog routing (ADR-076)", () => {
  it("serves the changelog host from /changelog, never indexed", async () => {
    gate.mockClear();
    const home = await get("https://changelog.bcom.si/", "changelog.bcom.si");
    expect(new URL(rewrittenTo(home)!).pathname).toBe("/changelog");
    expect(home.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

    const entry = await get("https://changelog.bcom.si/a-new-thing", "changelog.bcom.si");
    expect(new URL(rewrittenTo(entry)!).pathname).toBe("/changelog/a-new-thing");

    const direct = await get("https://changelog.bcom.si/changelog/a-new-thing", "changelog.bcom.si");
    expect(rewrittenTo(direct)).toBeNull();
    expect(direct.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    // Entry existence check may call changelog_slug=, never the store gate (bs_path=).
    for (const [url] of gate.mock.calls as unknown as Array<[string]>) {
      expect(url).toContain("changelog_slug=");
      expect(url).not.toContain("bs_path=");
    }
  });

  it("rewrites missing changelog entries to a real HTTP 404 (7-F3)", async () => {
    gate.mockResolvedValueOnce({ ok: true, json: async () => ({ missing: true }) } as unknown as Response);
    const res = await get("https://changelog.bcom.si/changelog/missing-slug", "changelog.bcom.si");
    expect(res.status).toBe(404);
    expect(new URL(rewrittenTo(res)!).pathname).toBe("/changelog/_missing/404");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });

  it("serves the /changelog path on the platform's own site", async () => {
    gate.mockClear();
    const res = await get("https://bcom.si/changelog", "bcom.si");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(gate).not.toHaveBeenCalled();
  });

  it("does not let a store host claim to be the changelog", async () => {
    gate.mockClear();
    const res = await get("https://mystore.example.com/changelog", "mystore.example.com", { "x-bs-changelog": "1" });
    expect(gate).toHaveBeenCalled();
    expect(res.headers.get("x-middleware-request-x-bs-changelog")).toBeNull();
  });
});
