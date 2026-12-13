import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TRUSTED_TYPES_REPORT_ONLY, adminFrameAncestors, createNonce, mediaOriginsFrom, storefrontCsp, storefrontCspDirectives } from "../src/lib/csp.ts";

vi.mock("server-only", () => ({}));

const prod = { nonce: "abc123", dev: false, frameAncestors: ["https://admin.bcom.si"] };

describe("storefront Content-Security-Policy (strict, nonce-based; decision D2)", () => {
  it("allows scripts only by this request's nonce, with strict-dynamic for the scripts they load", () => {
    const d = storefrontCspDirectives(prod);
    expect(d["script-src"]?.slice(0, 2)).toEqual(["'nonce-abc123'", "'strict-dynamic'"]);
    // Fallbacks for browsers without nonce/strict-dynamic support only; never eval in production.
    expect(d["script-src"]).not.toContain("'unsafe-eval'");
    expect(storefrontCspDirectives({ ...prod, dev: true })["script-src"]).toContain("'unsafe-eval'");
  });

  it("locks down plugins, base URLs, form targets and framing", () => {
    const d = storefrontCspDirectives(prod);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'none'"]);
    expect(d["frame-ancestors"]).toEqual(["'self'", "https://admin.bcom.si"]);
    expect(d["form-action"]?.[0]).toBe("'self'");
    expect(storefrontCsp(prod)).toContain("upgrade-insecure-requests");
    expect(storefrontCsp({ ...prod, https: false })).not.toContain("upgrade-insecure-requests");
  });

  it("lets the checkout's payment and bot-check frames and API calls through", () => {
    const d = storefrontCspDirectives({ ...prod, extraFrameSources: ["https://bcom.si"] });
    for (const host of ["https://js.stripe.com", "https://api.razorpay.com", "https://challenges.cloudflare.com", "https://bcom.si"]) expect(d["frame-src"]).toContain(host);
    for (const host of ["https://api.stripe.com", "https://*.razorpay.com", "https://*.google-analytics.com"]) expect(d["connect-src"]).toContain(host);
  });

  it("allows the configured media origin even when it is plain http on another host (local and staging stacks)", () => {
    const origins = mediaOriginsFrom("https://media.bcom.si", "http://127.0.0.1:3000/media", undefined, "not a url");
    expect(origins).toEqual(["https://media.bcom.si", "http://127.0.0.1:3000"]);
    const d = storefrontCspDirectives({ ...prod, mediaOrigins: origins });
    for (const dir of ["img-src", "media-src", "connect-src"]) expect(d[dir]).toContain("http://127.0.0.1:3000");
  });

  it("is one header line, and Trusted Types stays report-only", () => {
    expect(storefrontCsp(prod)).not.toMatch(/[\r\n]/);
    expect(TRUSTED_TYPES_REPORT_ONLY).toBe("require-trusted-types-for 'script'");
  });

  it("makes a fresh, unguessable nonce each time", () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).not.toBe(b);
    expect(atob(a)).toHaveLength(16);
  });

  it("takes framing origins only from well-formed ADMIN_ORIGINS entries", () => {
    expect(adminFrameAncestors("https://admin.bcom.si, http://localhost:5173 ,javascript:alert(1),*")).toEqual(["https://admin.bcom.si", "http://localhost:5173"]);
    expect(adminFrameAncestors(undefined)).toEqual([]);
  });
});

describe("middleware sends the policy with a per-request nonce", () => {
  const load = async () => (await import("../src/middleware.ts")).middleware;

  it("puts the same fresh nonce on the response policy and on the request for rendering, ignoring a visitor's x-nonce", async () => {
    const middleware = await load();
    const req = new NextRequest("http://localhost/signup", { headers: { host: "localhost", "x-nonce": "attacker" } });
    const res = await middleware(req);
    const csp = res.headers.get("content-security-policy") ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(nonce).not.toBe("attacker");
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(res.headers.get("content-security-policy-report-only")).toBe(TRUSTED_TYPES_REPORT_ONLY);
    const again = await middleware(new NextRequest("http://localhost/signup", { headers: { host: "localhost" } }));
    expect(again.headers.get("content-security-policy")).not.toBe(csp);
  });

  it("lets the browser upload private photos to the storage the server signs links for", async () => {
    const middleware = await load();
    vi.stubEnv("R2_ENDPOINT", "");
    vi.stubEnv("R2_ACCOUNT_ID", "abc123");
    const res = await middleware(new NextRequest("http://localhost/account", { headers: { host: "localhost" } }));
    vi.unstubAllEnvs();
    const connect = (res.headers.get("content-security-policy") ?? "").split("; ").find((d) => d.startsWith("connect-src"));
    expect(connect).toContain("https://abc123.r2.cloudflarestorage.com");
  });

  it("sends no page policy on API routes and strips a visitor's nonce header there too", async () => {
    const middleware = await load();
    const res = await middleware(new NextRequest("http://localhost/api/auth/session", { headers: { host: "localhost", "x-nonce": "attacker" } }));
    expect(res.headers.get("content-security-policy")).toBeNull();
    expect(res.headers.get("x-middleware-request-x-nonce")).toBeNull();
  });
});
