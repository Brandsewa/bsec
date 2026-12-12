import { describe, expect, it } from "vitest";
import { buildBuyingTerms, contentSignalLine, generateRobotsTxt, renderProductFeedXml, withoutLinksTo, type FeedItem } from "../src/index.ts";

describe("content signal", () => {
  it("restates the merchant's crawler switches and never grants more", () => {
    expect(contentSignalLine({})).toBe("Content-Signal: search=yes, ai-input=yes, ai-train=yes");
    expect(contentSignalLine({ GPTBot: "block" })).toBe("Content-Signal: search=yes, ai-input=yes, ai-train=no");
    expect(contentSignalLine({ "Claude-User": "block" })).toBe("Content-Signal: search=yes, ai-input=no, ai-train=yes");
  });

  it("sits in the * group of a live store and is absent from a hidden one", () => {
    const live = generateRobotsTxt(null, "live", "shop.example");
    expect(live.split("\n\n")[0]).toContain("User-agent: *\nContent-Signal:");
    expect(generateRobotsTxt(null, "password", "shop.example")).toBe("User-agent: *\nDisallow: /\n");
  });
});

describe("links to unpublished policies", () => {
  const doc = { blocks: [{ props: { links: [{ label: "Privacy", href: "/policies/privacy" }, { label: "Shipping", href: "/policies/shipping/" }], menu: [{ title: "Ship", url: "/policies/shipping?x=1" }, { title: "Tea", url: "/products/tea" }] } }] };

  it("drops them wherever they sit and keeps everything else", () => {
    expect(withoutLinksTo(doc, ["/policies/shipping"])).toEqual({ blocks: [{ props: { links: [{ label: "Privacy", href: "/policies/privacy" }], menu: [{ title: "Tea", url: "/products/tea" }] } }] });
  });

  it("leaves the document untouched when nothing is unpublished", () => {
    expect(withoutLinksTo(doc, [])).toBe(doc);
  });
});

describe("product feed XML", () => {
  const item: FeedItem = {
    id: "v1", groupId: null, title: 'Tea & "Honey" <1>\u0001', description: "Good", link: "https://shop.example/products/tea?variant=v1&a=b",
    imageLink: "https://cdn.example/t.png", additionalImageLinks: [], availability: "in_stock", availabilityDate: null,
    price: "637.00 INR", salePrice: null, brand: "Shop", gtin: null, productType: null, options: {}, weightGrams: 100,
  };

  it("escapes text, drops control characters and says when there is no barcode", () => {
    const out = renderProductFeedXml({ title: "Shop", link: "https://shop.example" }, [item]);
    expect(out).toContain("<g:title>Tea &amp; &quot;Honey&quot; &lt;1&gt;</g:title>");
    expect(out).toContain("?variant=v1&amp;a=b");
    expect(out).toContain("<g:identifier_exists>no</g:identifier_exists>");
    expect(out).not.toContain("<g:gtin>");
    expect(out).toContain("<g:shipping_weight>100 g</g:shipping_weight>");
    expect(out).not.toContain("\u0001");
  });
});

describe("buying terms in llms.txt", () => {
  const rate = { name: "Standard", method: "standard", rateType: "free_above_threshold", pricePaise: 9900, thresholdPaise: 99900, minSubtotalPaise: null, maxSubtotalPaise: null, minWeightGrams: null, maxWeightGrams: null, minDays: 3, maxDays: 7 };

  it("states payment, delivery and returns from the settings", () => {
    const lines = buildBuyingTerms({ currency: "INR", payment: { cod: true, codFeePaise: 4900, online: true }, shipping: { countries: ["IN"], rates: [rate] }, returns: { acceptReturns: true, returnWindowDays: 7, country: "IN" } });
    expect(lines).toEqual([
      "Payment options: online payment and cash on delivery (fee ₹49)",
      "Delivers to: IN",
      "Delivery (Standard): ₹99, free on orders of ₹999 or more, 3 to 7 business days",
      "Returns: accepted within 7 days",
    ]);
  });

  it("says nothing about what is not configured", () => {
    expect(buildBuyingTerms({ currency: "INR", payment: { cod: false, codFeePaise: 0, online: false } })).toEqual([]);
  });

  it("does not promise delivery below the threshold of a free-only rate", () => {
    const lines = buildBuyingTerms({ currency: "INR", shipping: { countries: ["IN"], rates: [{ ...rate, pricePaise: 0, minDays: null, maxDays: null }] } });
    expect(lines[1]).toBe("Delivery (Standard): free on orders of ₹999 or more");
  });
});
