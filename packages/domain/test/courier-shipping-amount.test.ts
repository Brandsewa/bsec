import { describe, expect, it } from "vitest";
import { courierShippingAmount } from "../src/shipping/quotes.ts";

describe("courierShippingAmount", () => {
  it("leaves the quote alone when prices include tax, or shipping is untaxed", () => {
    expect(courierShippingAmount(8066, 1800, true)).toBe(8066);
    expect(courierShippingAmount(8066, 0, false)).toBe(8066);
  });

  it("stores the amount before tax so the customer pays the quote, within a paisa", () => {
    for (const rate of [500, 1200, 1800, 2800]) {
      for (let quote = 4000; quote < 4600; quote += 1) {
        const base = courierShippingAmount(quote, rate, false);
        expect(Math.abs(base + Math.round((base * rate) / 10000) - quote)).toBeLessThanOrEqual(1);
      }
    }
  });
});
