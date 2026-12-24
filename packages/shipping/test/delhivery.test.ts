import { describe, expect, it } from "vitest";
import { DelhiveryClient, DelhiveryError, mapDelhiveryStatus, cleanDelhiveryText, delhiveryChargeableGrams, type DelhiveryShipmentRequest } from "../src/index.ts";

const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

function client(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const c = new DelhiveryClient("tok-123", "test", async (url, init) => {
    calls.push({ url, ...(init ? { init } : {}) });
    return reply(body, status);
  });
  return { c, calls };
}

const parcel: DelhiveryShipmentRequest = {
  waybill: "1234567890",
  reference: "ORD-1-P1",
  pickupName: "Main",
  consignee: { name: "A & B", phone: "9999999999", address: "12; Road #4", city: "Pune", state: "Maharashtra", pin: "411001" },
  paymentMode: "COD",
  codAmount: 499,
  totalAmount: 499,
  weightGrams: 500,
  lengthCm: 10,
  breadthCm: 10,
  heightCm: 5,
  shippingMode: "Surface",
  productsDescription: "Tea 100%",
  quantity: 1,
  hsnCode: "0902",
  sellerName: "Shop",
  sellerGstin: "",
  orderDate: "2026-12-22",
};

describe("DelhiveryClient", () => {
  it("calls the host of its own environment, with the token in the header and not the URL", async () => {
    const urls: string[] = [];
    await new DelhiveryClient("live-tok", "live", async (url) => {
      urls.push(url);
      return reply({ delivery_codes: [] });
    }).checkPincode("411001");
    expect(urls[0]!.startsWith("https://track.delhivery.com/")).toBe(true);

    const { c, calls } = client({ delivery_codes: [] });
    await c.checkPincode("411001");
    expect(calls[0]!.url.startsWith("https://staging-express.delhivery.com/")).toBe(true);
    expect(calls[0]!.url).not.toContain("tok-123");
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe("Token tok-123");
  });

  it("reads serviceability, and an empty list means not served", async () => {
    expect((await client({ delivery_codes: [] }).c.checkPincode("110001")).serviceable).toBe(false);
    const ok = await client({ delivery_codes: [{ postal_code: { cod: "Y", pre_paid: "N", pickup: "Y", district: "Pune" } }] }).c.checkPincode("411001");
    expect(ok).toMatchObject({ serviceable: true, cod: true, prepaid: false, district: "Pune" });
  });

  it("removes the characters Delhivery rejects and keeps the body in its format", async () => {
    const { c, calls } = client({ success: true, packages: [{ status: "Success", waybill: "1234567890", sort_code: "PNQ/A" }] });
    await expect(c.createShipment(parcel)).resolves.toEqual({ waybill: "1234567890", sortCode: "PNQ/A" });
    const body = String(calls[0]!.init!.body);
    expect(body.startsWith("format=json&data={")).toBe(true);
    expect(body.slice("format=json&data=".length)).not.toMatch(/[&#%;\\]/);
    expect(cleanDelhiveryText("a&b#c")).toBe("a b c");
  });

  it("tells a refusal apart from an unclear answer", async () => {
    await expect(client({ success: false, rmk: "Insufficient balance" }).c.createShipment(parcel)).rejects.toMatchObject({ kind: "rejected" });
    await expect(client({}).c.createShipment(parcel)).rejects.toMatchObject({ kind: "unclear" });
    await expect(client("oops", 502).c.createShipment(parcel)).rejects.toMatchObject({ kind: "unclear" });
    await expect(client("no", 401).c.createShipment(parcel)).rejects.toMatchObject({ kind: "auth" });
    const down = new DelhiveryClient("t", "test", async () => {
      throw new Error("socket");
    });
    await expect(down.createShipment(parcel)).rejects.toBeInstanceOf(DelhiveryError);
  });

  it("treats 'may have been saved' as unclear, not refused", async () => {
    const body = { success: false, packages: [{ status: "Fail", remarks: ["non serviceable pincode. Package might have been partially saved."] }] };
    await expect(client(body).c.createShipment(parcel)).rejects.toMatchObject({ kind: "unclear" });
  });

  it("bills the heavier of scale and volume weight", () => {
    expect(delhiveryChargeableGrams(300, 13, 13, 13)).toBe(440);
    expect(delhiveryChargeableGrams(900, 13, 13, 13)).toBe(900);
  });

  it("sends several boxes as one multi-package shipment, asking for the cash once", async () => {
    const two = { ...parcel, extraBoxes: [{ waybill: "2222222222", weightGrams: 800, lengthCm: 20, breadthCm: 15, heightCm: 5 }] };
    const ok = (waybill: string) => ({ status: "Success", waybill, sort_code: "PNQ/A" });
    const { c, calls } = client({ success: true, packages: [ok("1234567890"), ok("2222222222")] });
    await expect(c.createShipment(two)).resolves.toEqual({ waybill: "1234567890", sortCode: "PNQ/A" });
    const sent = JSON.parse(String(calls[0]!.init!.body).replace("format=json&data=", "")) as { shipments: Array<Record<string, unknown>> };
    expect(sent.shipments).toHaveLength(2);
    expect(sent.shipments[0]).toMatchObject({ waybill: "1234567890", shipment_type: "MPS", master_id: "1234567890", mps_children: "2", mps_amount: 499, cod_amount: 499, weight: 500 });
    expect(sent.shipments[1]).toMatchObject({ waybill: "2222222222", master_id: "1234567890", cod_amount: 0, weight: 800 });

    // Only one box saved: never "booked", and never safe to send again without looking.
    await expect(client({ packages: [ok("1234567890")] }).c.createShipment(two)).rejects.toMatchObject({ kind: "unclear" });
  });

  it("says what to do when Delhivery refuses a pickup for a low wallet", async () => {
    const { c } = client({ prepaid: "Client wallet balance is 160.95 which is less than 500.0" }, 400);
    await expect(c.requestPickup({ warehouseName: "Main", date: "2026-12-24", time: "14:00:00", packageCount: 1 })).rejects.toMatchObject({
      kind: "rejected",
      message: expect.stringMatching(/at least ₹500 .* It has ₹160.95\. Recharge/),
    });
  });

  it("keeps only scan fields from tracking, never the shopper's details", async () => {
    const { c } = client({
      ShipmentData: [
        {
          Shipment: {
            AWB: "1234567890",
            Consignee: { Name: "Secret Person" },
            Status: { Status: "Delivered", StatusType: "DL" },
            Scans: [{ ScanDetail: { Scan: "In Transit", ScanType: "UD", ScanDateTime: "2026-12-22T10:00:00", ScannedLocation: "Pune" } }],
          },
        },
      ],
    });
    const [t] = await c.track(["1234567890"]);
    expect(t!.scans[0]!.at.toISOString()).toBe("2026-12-22T04:30:00.000Z");
    expect(JSON.stringify(t)).not.toContain("Secret Person");
  });

  it("maps status pairs, never treating a returned parcel as delivered", () => {
    expect(mapDelhiveryStatus("DL", "Delivered")).toBe("delivered");
    expect(mapDelhiveryStatus("DL", "RTO")).toBe("rto_delivered");
    expect(mapDelhiveryStatus("RT", "In Transit")).toBe("rto");
    expect(mapDelhiveryStatus("UD", "Dispatched")).toBe("out_for_delivery");
    expect(mapDelhiveryStatus("UD", "Manifested")).toBe("label_created");
    expect(mapDelhiveryStatus("XX", "Delivered")).toBeNull();
  });
});
