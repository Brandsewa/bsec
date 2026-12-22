import { describe, expect, it } from "vitest";
import { CLIENT_IP_HEADER, withClientIp } from "../src/client-ip.ts";

const post = (headers: Record<string, string>) => new Request("https://example.test/api/auth/sign-in/email", { method: "POST", headers, body: "{}" });

describe("withClientIp", () => {
  it("replaces a visitor's own header", () => {
    const req = withClientIp(post({ [CLIENT_IP_HEADER]: "6.6.6.6" }), "203.0.113.9");
    expect(req.headers.get(CLIENT_IP_HEADER)).toBe("203.0.113.9");
  });

  it("keeps the method and body", async () => {
    const req = withClientIp(post({}), "203.0.113.9");
    expect(req.method).toBe("POST");
    expect(await req.text()).toBe("{}");
  });
});
