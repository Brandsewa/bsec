import { describe, expect, it } from "vitest";
import { taxRegime } from "../src/markets/rules.ts";
import { canDeliverTo, isGstExempt, toGstStatus } from "../src/orders/gst-status.ts";

const indian = { taxCollect: false, isBase: true, merchantCountry: "IN" };

describe("GST status rules (ADR-057)", () => {
  it("keeps today's behaviour with no answer or a registered store", () => {
    expect(taxRegime(indian)).toBe("gst");
    expect(taxRegime({ ...indian, gstStatus: "registered" })).toBe("gst");
    expect(isGstExempt(toGstStatus(undefined))).toBe(false);
  });

  it("charges nothing in any market for an exempt Indian seller, and ignores the status elsewhere", () => {
    expect(taxRegime({ ...indian, gstStatus: "unregistered" })).toBe("none");
    expect(taxRegime({ ...indian, taxCollect: true, isBase: false, gstStatus: "composition" })).toBe("none");
    expect(taxRegime({ taxCollect: true, isBase: true, merchantCountry: "US", gstStatus: "unregistered" })).toBe("market");
  });

  it("allows delivery only within the seller's own state", () => {
    expect(canDeliverTo("Karnataka", "in", " karnataka ")).toBe(true);
    expect(canDeliverTo("Karnataka", "IN", "Goa")).toBe(false);
    expect(canDeliverTo("Karnataka", "US", "Karnataka")).toBe(false);
    expect(canDeliverTo("", "IN", "")).toBe(false);
  });
});
