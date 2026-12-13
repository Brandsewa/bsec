import { describe, expect, it } from "vitest";
import { canonicalHostFor, type DomainRow } from "../src/domains/canonical.ts";

const d = (hostname: string, over: Partial<DomainRow> = {}): DomainRow => ({ hostname, type: "custom", status: "active", isPrimary: false, ...over });

describe("canonicalHostFor", () => {
  const www = d("www.shop.com", { isPrimary: true });
  const apex = d("shop.com");

  it("sends the bare domain to the primary www domain, and the other way round", () => {
    expect(canonicalHostFor("shop.com", [www, apex])).toBe("www.shop.com");
    expect(canonicalHostFor("SHOP.com:443", [www, apex])).toBe("www.shop.com");
    expect(canonicalHostFor("www.shop.com", [d("www.shop.com"), d("shop.com", { isPrimary: true })])).toBe("shop.com");
  });

  it("does nothing for the primary itself or a store with one domain", () => {
    expect(canonicalHostFor("www.shop.com", [www, apex])).toBeNull();
    expect(canonicalHostFor("shop.com", [d("shop.com", { isPrimary: true })])).toBeNull();
  });

  it("sends the platform address to a live primary custom domain, never the other way round", () => {
    const platform = d("shop.bcom.si", { type: "platform_subdomain" });
    expect(canonicalHostFor("shop.bcom.si", [www, platform])).toBe("www.shop.com");
    expect(canonicalHostFor("shop.com", [d("shop.com"), d("shop.bcom.si", { type: "platform_subdomain", isPrimary: true })])).toBeNull();
  });

  it("treats the provisioned type \"subdomain\" as the platform address too", () => {
    const platform = d("shop.bcom.si", { type: "subdomain" });
    expect(canonicalHostFor("shop.bcom.si", [www, platform])).toBe("www.shop.com");
    expect(canonicalHostFor("shop.bcom.si", [platform, d("www.shop.com", { status: "awaiting_dns" })])).toBeNull();
  });

  it("keeps the platform address working until the custom domain is primary and live", () => {
    const platform = d("shop.bcom.si", { type: "platform_subdomain", isPrimary: true });
    expect(canonicalHostFor("shop.bcom.si", [platform])).toBeNull();
    expect(canonicalHostFor("shop.bcom.si", [platform, d("www.shop.com", { status: "awaiting_dns" })])).toBeNull();
    expect(canonicalHostFor("shop.bcom.si", [d("shop.bcom.si", { type: "platform_subdomain" }), d("www.shop.com", { isPrimary: true, status: "awaiting_dns" })])).toBeNull();
  });

  it("only moves visitors between live domains", () => {
    expect(canonicalHostFor("shop.com", [d("www.shop.com", { isPrimary: true, status: "awaiting_dns" }), apex])).toBeNull();
    expect(canonicalHostFor("shop.com", [www, d("shop.com", { status: "failed" })])).toBeNull();
    expect(canonicalHostFor("other.com", [www, apex])).toBeNull();
  });
});
