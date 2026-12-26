/** Supplier adapters against the documented shapes (ADR-078): no key and no network. */
import { describe, expect, it } from "vitest";
import { RoastifyClient, SuplifulClient, stateFor, supplierAddress, SupplierError } from "../src/index.ts";
import { parcelLines, sendingRule } from "../src/suppliers/orders.ts";

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const kindOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof SupplierError ? e.kind : "other"));

const address = { name: "Ana Diaz", firstName: "Ana", lastName: "Diaz", company: "", phone: "", line1: "1 Main St", line2: "", city: "Austin", state: "TX", postalCode: "78701", country: "US" };
const lines = [{ externalProductId: "p1", sku: "COF-1", quantity: 2, artworkUrl: "https://img.example/art.png" }];

describe("Supliful", () => {
  it("sends the key as a bearer token, the reference as external id and idempotency key, and marks test orders", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const client = new SuplifulClient("key-1234567890", true, async (url, init) => {
      seen.push({ url, init });
      return reply({ id: "test_1" }, 201);
    });
    const body = client.buildOrder({ reference: "ref-1", test: true, email: "a@b.example", address, lines });
    expect(body).toMatchObject({ testMode: true, externalOrderId: "ref-1", customerEmail: "a@b.example", shippingAddress: { stateCode: "TX", countryCode: "US", zip: "78701" }, lines: [{ productId: "p1", quantity: 2 }] });
    await client.createOrder(body, "ref-1");
    expect(seen[0]!.url).toBe("https://public-api.supliful.com/v1/orders");
    expect(seen[0]!.init.headers).toMatchObject({ authorization: "Bearer key-1234567890", "idempotency-key": "ref-1" });
    expect(seen[0]!.init.redirect).toBe("error");
  });

  it("never treats the suggested retail price as a cost, and reports shipped parcels only", async () => {
    const client = new SuplifulClient("key-1234567890", false, async (url) =>
      url.includes("/products")
        ? reply({ data: [{ id: "0f8fad5b-d9cb-469f-a165-70867728950e", name: "Balm", description: "<p>Soft &amp; good</p>", sku: null, retailPrice: 19, imageUrl: "https://img.example/a.png", mockupUrls: ["https://img.example/a.png", "http://insecure.example/b.png"], available: true, status: "discontinued" }], nextCursor: null })
        : reply({ id: "o1", status: "IN_PROGRESS", onHold: true, onHoldReasons: ["out_of_stock"], lines: [{ id: "l1", productId: "p1", quantity: 2, shipmentId: "s1" }], shipments: [{ id: "s1", status: "shipped", trackingNumber: "T1", trackingUrl: "https://track.example/T1", lineIds: ["l1"] }, { id: "s2", status: "pending", trackingNumber: null, trackingUrl: null, lineIds: [] }] }),
    );
    const [product] = (await client.listProducts()).products;
    expect(product).toMatchObject({ description: "Soft & good", images: ["https://img.example/a.png"], available: false });
    expect(product!.variants[0]).toMatchObject({ costMinor: null, sku: "SUP-867728950E" });
    const report = await client.getOrder("o1");
    expect(report).toMatchObject({ state: "open", holds: ["out_of_stock"] });
    expect(report.shipments).toEqual([{ externalId: "s1", carrier: null, trackingNumber: "T1", trackingUrl: "https://track.example/T1", lines: [{ externalProductId: "p1", quantity: 2 }] }]);
  });

  it("sorts errors by what a retry may do", async () => {
    const at = (status: number, body: unknown, headers?: Record<string, string>) => new SuplifulClient("key-1234567890", true, async () => reply(body, status, headers)).createOrder({}, "k");
    expect(await kindOf(at(401, "nope"))).toBe("auth");
    expect(await kindOf(at(422, { type: "x", title: "validation-failed", status: 422 }))).toBe("rejected");
    expect(await kindOf(at(503, "down"))).toBe("unavailable");
    // Already exists: we do not know the order's id, and must not try again under a new reference.
    expect(await kindOf(at(409, { title: "order-already-exists", status: 409 }))).toBe("unavailable");
    expect(await kindOf(at(429, {}, { "retry-after": "12" }))).toBe("rate_limit");
    expect(await kindOf(new SuplifulClient("key-1234567890", true, async () => { throw new Error("socket closed"); }).createOrder({}, "k"))).toBe("unavailable");
  });
});

describe("Roastify", () => {
  it("knows a test key from a live one and sends x-api-key", async () => {
    let headers: unknown;
    const client = new RoastifyClient("rty_test_abcdefgh", async (_url, init) => {
      headers = init.headers;
      return reply([]);
    });
    await client.check();
    expect(client.test).toBe(true);
    expect(new RoastifyClient("rty_live_abcdefgh").test).toBe(false);
    expect(headers).toMatchObject({ "x-api-key": "rty_test_abcdefgh" });
  });

  it("maps variants with the supplier's cost in US cents and reads 999 as unlimited", async () => {
    const client = new RoastifyClient("rty_test_abcdefgh", async () =>
      reply({ products: [{ id: "p1", title: "Blend", imageUrl: "https://img.example/art.png", images: [], variants: [{ id: "v1", title: "Whole bean", size: "12oz", retailPrice: 950, sku: "COF-1", inStock: true, stockQty: 999 }] }], pageInfo: { hasNextPage: true, endCursor: "c1" } }),
    );
    const page = await client.listProducts();
    expect(page.nextCursor).toBe("c1");
    expect(page.products[0]).toMatchObject({ artworkUrl: "https://img.example/art.png", available: true });
    expect(page.products[0]!.variants[0]).toMatchObject({ title: "Whole bean / 12oz", costMinor: 950, costCurrency: "USD", stockQty: null });
  });

  it("builds an order with sku and artwork, refuses one without, and finds it again by reference", async () => {
    const client = new RoastifyClient("rty_test_abcdefgh", async () => reply({ orders: [{ orderId: "ord_9", externalSourceId: "ref-1" }], pageInfo: { hasNextPage: false } }));
    expect(client.buildOrder({ reference: "ref-1", test: true, email: "a@b.example", address, lines })).toMatchObject({
      externalSourceId: "ref-1",
      toAddress: { name: "Ana Diaz", street1: "1 Main St", state: "TX", country: "US", zip: "78701", email: "a@b.example" },
      items: [{ sku: "COF-1", artworkUrl: "https://img.example/art.png", quantity: 2 }],
    });
    expect(() => client.buildOrder({ reference: "r", test: true, email: "a@b.example", address, lines: [{ ...lines[0]!, artworkUrl: null }] })).toThrow(/artwork/);
    expect(await client.findOrder("ref-1")).toEqual({ externalId: "ord_9" });
    expect(await client.findOrder("ref-2")).toBeNull();
    expect(await new RoastifyClient("rty_test_abcdefgh", async () => reply({ code: 404, message: "none" }, 404)).findOrder("x")).toBeNull();
  });
});

describe("rules", () => {
  it("only paid orders go by themselves", () => {
    expect(sendingRule("paid", "auto")).toEqual({ status: "queued", problem: null });
    expect(sendingRule("paid", "manual")?.status).toBe("pending_approval");
    for (const s of ["cod_pending", "pending", "authorized", "partially_refunded"]) expect(sendingRule(s, "auto")?.status).toBe("pending_approval");
    for (const s of ["refunded", "failed", "cancelled"]) expect(sendingRule(s, "auto")).toBeNull();
  });

  it("splits a parcel over our lines and never ships a unit twice", () => {
    const items = [
      { orderItemId: "a", externalProductId: "p1", sku: "1", title: "A", quantity: 2, artworkUrl: null },
      { orderItemId: "b", externalProductId: "p1", sku: "1", title: "A", quantity: 2, artworkUrl: null },
    ];
    const open = new Map([["a", 1], ["b", 2]]);
    expect(parcelLines(items, [{ externalProductId: "p1", quantity: 3 }], open)).toEqual([{ orderItemId: "a", quantity: 1 }, { orderItemId: "b", quantity: 2 }]);
    expect(parcelLines(items, null, new Map([["a", 0], ["b", 0]]))).toEqual([]);
    expect(parcelLines(items, [{ externalProductId: "other", quantity: 1 }], open)).toEqual([]);
  });

  it("reads the addresses checkout and staff write, and says what is missing", () => {
    expect(supplierAddress({ fullName: "Ana Maria Diaz", addressLine1: "1 Main St", city: "Austin", state: "Texas", pincode: "78701", country: "US" }, null)).toMatchObject({ firstName: "Ana", lastName: "Maria Diaz", state: "TX", country: "US" });
    expect(supplierAddress({ name: "Cher", line1: "2 St", city: "Pune", state: "Maharashtra", pin: "411001", country: "India" }, null)).toMatchObject({ lastName: "Cher", state: "MH", country: "IN" });
    expect(supplierAddress({ fullName: "A B", city: "x", pincode: "1", country: "US" }, null)).toMatch(/street/);
    expect(stateFor("US", "us-ca")).toBe("CA");
  });
});
