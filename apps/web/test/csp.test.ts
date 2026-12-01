import { describe, expect, it, vi } from "vitest";
import { STOREFRONT_CSP_DIRECTIVES, storefrontCspReportOnly } from "../src/lib/csp.ts";

describe("storefront Content-Security-Policy (report-only, decision D2)", () => {
  const headersFor = async (nodeEnv: string) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.resetModules();
    const { default: config } = await import("../next.config.ts");
    const rules = await config.headers!();
    vi.unstubAllEnvs();
    return rules;
  };

  it("is not sent by the dev server (eval and inline dev scripts would flood the console)", async () => {
    const rules = await headersFor("development");
    expect(rules.some((r) => r.headers.some((h) => h.key.startsWith("Content-Security-Policy")))).toBe(false);
  });

  it("is sent as Report-Only on pages in production, never on API or media routes", async () => {
    const rules = await headersFor("production");
    const csp = rules.find((r) => r.headers.some((h) => h.key.startsWith("Content-Security-Policy")));
    expect(csp?.headers.map((h) => h.key)).toEqual(["Content-Security-Policy-Report-Only"]);
    expect(csp?.source).toContain("(?!api/|media/");
  });

  it("locks down plugins, base URLs and framing", () => {
    expect(STOREFRONT_CSP_DIRECTIVES["object-src"]).toEqual(["'none'"]);
    expect(STOREFRONT_CSP_DIRECTIVES["base-uri"]).toEqual(["'self'"]);
    expect(STOREFRONT_CSP_DIRECTIVES["frame-ancestors"]).toContain("https://admin.bcom.si");
  });

  it("allows the payment, bot-check and consent-gated analytics scripts the checkout needs", () => {
    for (const host of ["https://js.stripe.com", "https://checkout.razorpay.com", "https://challenges.cloudflare.com", "https://www.googletagmanager.com"]) {
      expect(STOREFRONT_CSP_DIRECTIVES["script-src"]).toContain(host);
    }
  });

  it("reports Trusted Types sinks and serialises as one header value", () => {
    const value = storefrontCspReportOnly();
    expect(value).toContain("require-trusted-types-for 'script'");
    expect(value).not.toMatch(/[\r\n]/);
    expect(value.split("; ")).toHaveLength(Object.keys(STOREFRONT_CSP_DIRECTIVES).length);
  });
});
