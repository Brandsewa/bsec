import { describe, expect, it } from "vitest";
import { isBlockedAddress, parseImageUrl, uploadMediaForAgent, type Runtime, type TenantContext } from "../src/index.ts";

describe("AI image upload: address guard (ADR-065)", () => {
  it("blocks every non-public address", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "ff02::1", "not-an-ip"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "104.18.0.1", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it("accepts only plain https addresses on a public host", () => {
    expect(parseImageUrl("https://cdn.example.com/a.jpg?x=1").hostname).toBe("cdn.example.com");
    for (const bad of ["http://cdn.example.com/a.jpg", "ftp://x.com/a", "file:///etc/passwd", "https://user:pw@cdn.example.com/a", "https://cdn.example.com:8443/a", "https://localhost/a", "https://app.localhost/a", "https://db.internal/a", "https://printer.local/a", "https://127.0.0.1/a", "https://[::1]/a", "https://169.254.169.254/latest/meta-data", "https://10.0.0.5/a", "not a url", "javascript:alert(1)"]) {
      expect(() => parseImageUrl(bad), bad).toThrow();
    }
  });

  it("refuses a missing, double or unsafe source before touching storage", async () => {
    const rt = {} as Runtime;
    const ctx = {} as TenantContext;
    await expect(uploadMediaForAgent(rt, ctx, { alt: "x" })).rejects.toThrow(/exactly one/);
    await expect(uploadMediaForAgent(rt, ctx, { alt: "x", url: "https://a.example/x.png", base64: "AAAA" })).rejects.toThrow(/exactly one/);
    await expect(uploadMediaForAgent(rt, ctx, { alt: "x", url: "https://127.0.0.1/x.png" })).rejects.toThrow(/not public/);
    await expect(uploadMediaForAgent(rt, ctx, { alt: "x", file: { download_url: "http://files.example/x.png" } })).rejects.toThrow(/https/);
    await expect(uploadMediaForAgent(rt, ctx, { alt: "x", base64: "***" })).rejects.toThrow(/base64/);
    // Valid base64 that is not an image (a text file) is refused by the real type check, not by the extension or a claim.
    await expect(uploadMediaForAgent(rt, ctx, { alt: "x", base64: Buffer.from("<html><script>alert(1)</script></html>").toString("base64") })).rejects.toThrow(/Only JPEG, PNG/);
  });
});
