import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StorefrontAccessResult } from "@bs/domain";

vi.mock("server-only", () => ({}));
vi.mock("@/server/runtime.ts", () => ({ server: () => ({ rt: {} }) }));
vi.mock("@/server/site-settings.ts", () => ({ siteStatus: async () => ({ mode: "live", hideFromSearchEngines: false }) }));
vi.mock("@/server/cached-storefront.ts", () => ({
  getCachedProductFeedItems: vi.fn(async () => [
    {
      id: "p1",
      groupId: null,
      title: "Live Shirt",
      description: "Cotton shirt",
      link: "https://live.example.com/products/live-shirt",
      imageLink: "https://live.example.com/img.png",
      additionalImageLinks: [],
      availability: "in_stock" as const,
      availabilityDate: null,
      price: "499.00 INR",
      salePrice: null,
      brand: "Live Store",
      gtin: null,
      productType: null,
      options: {},
      weightGrams: null,
    },
  ]),
}));

const evaluateStorefrontAccess = vi.fn<() => Promise<StorefrontAccessResult>>();
const getStorefrontSitemapUrls = vi.fn(async () => [
  { loc: "https://live.example.com/products/live-shirt", changefreq: "weekly" as const, priority: 0.8 },
]);
const getStorefrontLlmsTxt = vi.fn(async () => "# Live Store\n\n- [Live Shirt](https://live.example.com/products/live-shirt)\n");

vi.mock("@bs/domain", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  evaluateStorefrontAccess: (..._args: unknown[]) => evaluateStorefrontAccess(),
  getStoreSettings: async () => ({ storeName: "Live Store" }),
  getStorefrontSeoSettings: async () => ({ defaultMetaDescription: "Test store" }),
  getStorefrontSitemapUrls: (..._args: unknown[]) => getStorefrontSitemapUrls(),
  getStorefrontLlmsTxt: (..._args: unknown[]) => getStorefrontLlmsTxt(),
}));

import { GET as sitemap } from "../src/app/sitemap.xml/route.ts";
import { GET as feed } from "../src/app/feeds/google.xml/route.ts";
import { GET as llms } from "../src/app/llms.txt/route.ts";

const endpoints = [
  ["/sitemap.xml", sitemap],
  ["/feeds/google.xml", feed],
  ["/llms.txt", llms],
] as const;

describe("storefront feed access (ADR-075, X2)", () => {
  beforeEach(() => {
    evaluateStorefrontAccess.mockReset();
    getStorefrontSitemapUrls.mockClear();
    getStorefrontLlmsTxt.mockClear();
  });

  it.each(endpoints)("serves no %s for a closed store", async (path, get) => {
    evaluateStorefrontAccess.mockResolvedValue({
      allowed: false,
      httpStatus: 503,
      reason: "closed",
      noindex: true,
      tenantId: "t-closed",
    });
    const res = await get(new Request(`https://closed.example.com${path}`, { headers: { host: "closed.example.com" } }));
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    ["suspended", { allowed: false, httpStatus: 503, reason: "suspended", status: "suspended", tenantId: "t-susp" }],
    ["being set up", { allowed: false, httpStatus: 503, reason: "provisioning", status: "provisioning", tenantId: "t-prov" }],
    ["coming soon", { allowed: false, httpStatus: 200, reason: "coming_soon", mode: "coming_soon", noindex: true, tenantId: "t-soon" }],
    ["password", { allowed: false, httpStatus: 200, reason: "password_required", mode: "password", noindex: true, tenantId: "t-pw" }],
    ["maintenance", { allowed: false, httpStatus: 503, reason: "maintenance", mode: "maintenance", tenantId: "t-maint" }],
    ["noindex live", { allowed: true, httpStatus: 200, mode: "live", noindex: true, tenantId: "t-noindex" }],
  ] satisfies Array<[string, StorefrontAccessResult]>)("returns nothing for a %s store", async (_label, access) => {
    evaluateStorefrontAccess.mockResolvedValue(access);

    const smRes = await sitemap(new Request("https://hidden.example.com/sitemap.xml", { headers: { host: "hidden.example.com" } }));
    expect(smRes.status).toBe(200);
    expect(await smRes.text()).not.toContain("<loc>");
    expect(getStorefrontSitemapUrls).not.toHaveBeenCalled();

    const feedRes = await feed(new Request("https://hidden.example.com/feeds/google.xml", { headers: { host: "hidden.example.com" } }));
    expect(feedRes.status).toBe(404);

    const llmsRes = await llms(new Request("https://hidden.example.com/llms.txt", { headers: { host: "hidden.example.com" } }));
    expect(llmsRes.status).toBe(404);
    expect(getStorefrontLlmsTxt).not.toHaveBeenCalled();
  });

  it("still serves all three for a live, indexable store", async () => {
    evaluateStorefrontAccess.mockResolvedValue({
      allowed: true,
      httpStatus: 200,
      mode: "live",
      noindex: false,
      tenantId: "t-live",
    });

    const smRes = await sitemap(new Request("https://live.example.com/sitemap.xml", { headers: { host: "live.example.com" } }));
    expect(smRes.status).toBe(200);
    expect(await smRes.text()).toContain("<loc>https://live.example.com/products/live-shirt</loc>");

    const feedRes = await feed(new Request("https://live.example.com/feeds/google.xml", { headers: { host: "live.example.com" } }));
    expect(feedRes.status).toBe(200);
    expect(await feedRes.text()).toContain("Live Shirt");

    const llmsRes = await llms(new Request("https://live.example.com/llms.txt", { headers: { host: "live.example.com" } }));
    expect(llmsRes.status).toBe(200);
    expect(await llmsRes.text()).toContain("# Live Store");
  });
});
