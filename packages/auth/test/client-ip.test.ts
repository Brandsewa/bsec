import { describe, expect, it } from "vitest";
import { CLIENT_IP_HEADER, withClientIp } from "../src/client-ip.ts";

const post = (headers: Record<string, string>) => new Request("https://example.test/api/auth/sign-in/email", { method: "POST", headers, body: "{}" });

/** Behaves like a Request but is not one to the runtime, as a framework's request object is in a production build. */
const frameworkRequest = (real: Request) =>
  new Proxy(real, {
    get: (target, prop) => {
      const value: unknown = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

describe("withClientIp", () => {
  it("replaces a visitor's own header", async () => {
    const req = await withClientIp(post({ [CLIENT_IP_HEADER]: "6.6.6.6" }), "203.0.113.9");
    expect(req.headers.get(CLIENT_IP_HEADER)).toBe("203.0.113.9");
  });

  it("keeps the address, method and body", async () => {
    const req = await withClientIp(post({}), "203.0.113.9");
    expect(req.url).toBe("https://example.test/api/auth/sign-in/email");
    expect(req.method).toBe("POST");
    expect(await req.text()).toBe("{}");
  });

  it("works with a framework's request object", async () => {
    const req = await withClientIp(frameworkRequest(post({})), "203.0.113.9");
    expect(await req.text()).toBe("{}");
    const get = await withClientIp(frameworkRequest(new Request("https://example.test/api/auth/get-session")), "203.0.113.9");
    expect(get.method).toBe("GET");
  });
});
