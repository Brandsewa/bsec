import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

/** Runs the real storefront script against a minimal fake page and reports what it sent to Google and Meta. */
const source = readFileSync(fileURLToPath(new URL("../public/bsc.js", import.meta.url)), "utf8");

function page(cookie: string, events: object[], fetchOk = false) {
  const injected: string[] = [];
  const cfg = { v: 1, rev: "abc12345", position: "bottom", title: "t", message: "m", acceptLabel: "a", rejectLabel: "r", customizeLabel: "c", policyPath: "", ga4: "G-ABC123XYZ", pixel: "1234567890" };
  const scripts = events.map((e) => ({ textContent: JSON.stringify(e) }));
  const element = () => ({ setAttribute() {}, addEventListener() {}, appendChild() {}, insertBefore() {}, querySelector: () => null, remove() {}, style: {} });
  const anchor = { parentNode: { insertBefore: (s: { src: string }) => injected.push(s.src) } };
  const document = {
    cookie,
    readyState: "complete",
    documentElement: {},
    head: { appendChild: (s: { src?: string }) => (s.src ? injected.push(s.src) : undefined) },
    body: element(),
    createElement: element,
    getElementById: (id: string) => (id === "bs-consent-cfg" ? { textContent: JSON.stringify(cfg) } : null),
    getElementsByTagName: () => [anchor],
    querySelectorAll: () => scripts,
    addEventListener() {},
    dispatchEvent() {},
  };
  const reply = { ok: fetchOk, clone: () => ({ json: () => Promise.resolve({}) }) };
  const window: Record<string, unknown> = { fetch: () => Promise.resolve(reply), addEventListener() {} };
  Object.assign(window, { self: window, top: window });
  runInNewContext(source, { window, document, navigator: {}, location: { protocol: "https:", pathname: "/" }, history: { pushState() {}, replaceState() {} }, localStorage: { getItem: () => null, setItem() {} }, Intl, JSON, setTimeout, Object });
  const ga = ((window["dataLayer"] as IArguments[] | undefined) ?? []).map((a) => Array.from(a as unknown as ArrayLike<unknown>));
  const pixel = (((window["fbq"] as { queue?: IArguments[] } | undefined)?.queue ?? []) as IArguments[]).map((a) => Array.from(a as unknown as ArrayLike<unknown>));
  return { injected, ga, pixel, window };
}

const events = [
  { t: "view_cart", currency: "INR", value: 10, items: [{ id: "A", name: "A", price: 10, quantity: 1, line: "l1" }] },
  { t: "search", term: "shirt" },
];

describe("bsc.js consent", () => {
  it("loads and sends nothing before the visitor has chosen, or after they refuse", () => {
    for (const cookie of ["", "bs_consent=abc12345.00"]) {
      const res = page(cookie, events);
      expect(res).toMatchObject({ injected: [], ga: [], pixel: [] });
    }
  });

  it("sends only to the tools that were accepted", () => {
    const analytics = page("bs_consent=abc12345.10", events);
    expect(analytics.injected).toEqual(["https://www.googletagmanager.com/gtag/js?id=G-ABC123XYZ"]);
    expect(analytics.ga.filter((a) => a[0] === "event").map((a) => a[1])).toEqual(["view_cart", "search"]);
    expect(analytics.pixel).toEqual([]);
    expect(JSON.stringify(analytics.ga)).not.toContain('"line"');

    const marketing = page("bs_consent=abc12345.01", events);
    expect(marketing.ga).toEqual([]);
    expect(marketing.pixel.filter((a) => a[0] === "track").map((a) => a[1])).toEqual(["PageView", "Search"]);
  });

  it("reports the delivery and payment choice once, when the order is accepted", async () => {
    const res = page("bs_consent=abc12345.10", [{ t: "begin_checkout", currency: "INR", value: 10, items: [{ id: "A", name: "A", price: 10, quantity: 1 }] }], true);
    const fetch = res.window["fetch"] as (url: string, init: object) => Promise<unknown>;
    const order = { method: "POST", body: JSON.stringify({ shippingMethod: "standard", paymentMethod: "cod" }) };
    await fetch("/api/storefront/checkout/place-order", order);
    await fetch("/api/storefront/checkout/place-order", order);
    await new Promise((done) => setTimeout(done, 0));
    const events = ((res.window["dataLayer"] as ArrayLike<unknown>[]) ?? []).map((a) => Array.from(a)).filter((a) => a[0] === "event");
    expect(events.map((a) => a[1])).toEqual(["begin_checkout", "add_shipping_info", "add_payment_info"]);
    expect(events[1]?.[2]).toMatchObject({ shipping_tier: "standard" });
    expect(events[2]?.[2]).toMatchObject({ payment_type: "cod" });
  });
});
